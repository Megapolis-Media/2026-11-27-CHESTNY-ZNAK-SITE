import { randomInt, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { VIDEO_LOOP_MS } from './public/tree-timing.js';

const eventPaths = new Map([
  ['/api/event', 'GET'],
  ['/api/event/stream', 'GET'],
  ['/api/event/action', 'POST'],
  ['/api/event/audio', 'POST'],
]);
const presentationModes = new Set(['calm', 'scan', 'dance']);
const visualizers = new Set(['orb', 'spectrum']);
const orientations = new Set([0, -90, 90]);
const aspects = new Set(['9:16', '3:5']);

const tableFile = process.env.EVENT_DATA_FILE
  ? pathToFileURL(resolve(process.env.EVENT_DATA_FILE))
  : new URL('./data/wishes.json', import.meta.url);
const tableDirectory = new URL('./', tableFile);
const sectorCount = 5;
const sectorSize = 180;
const wishCount = sectorCount * sectorSize;
const maximumTableBytes = 8 * 1024 * 1024;
const maximumAudioBytes = 128 * 1024;
const maximumStreams = 48;
const heartbeatMs = 15000;
const danceDurationMs = 5000;
export const videoDisplayEnabled = (process.env.WISH_TREE_VIDEO ?? '1') === '1';
const testAudioIntervalMs = 45;
const testFrame = {
  level: 0,
  frequency: new Array(256).fill(0),
  waveform: new Array(384).fill(0),
  sampleRate: 16000,
};

const clearDraw = { sector: null, number: null, text: '', drawStartedAt: null };
const clearDance = { danceStartedAt: null, danceEndsAt: null };
let state = {
  mode: 'calm',
  scanStartedAt: null,
  voice: false,
  testAudio: false,
  visualizer: 'spectrum',
  orientation: 0,
  aspect: '9:16',
  backgroundBrightness: 54,
  ...clearDraw,
  ...clearDance,
  ...(videoDisplayEnabled ? { videoIdleStartedAt: Date.now(), videoHoldStartedAt: null } : {}),
  drawId: 0,
  tableCount: 0,
  tableName: '',
  revision: 0,
};
let wishes = new Map();
let initialization;
let actionQueue = Promise.resolve();
let heartbeat;
let danceTimer;
let testAudioTimer;
const clients = new Set();

class EventError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function sendJson(response, status, value) {
  if (response.destroyed || response.writableEnded) return;
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  response.end(JSON.stringify(value));
}

function readBody(request, limit) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers['content-type'] ?? '')) {
    request.resume();
    throw new EventError(415, 'Тело запроса должно содержать JSON.');
  }
  if (Number(request.headers['content-length']) > limit) {
    request.resume();
    throw new EventError(413, 'Превышен допустимый размер данных.');
  }

  return new Promise((resolve, reject) => {
    const chunks = [];
    let length = 0;
    const timer = setTimeout(() => fail(new EventError(408, 'Истекло время приёма данных.')), 8000);

    function cleanup() {
      clearTimeout(timer);
      request.off('data', collect);
      request.off('end', complete);
      request.off('close', interrupted);
      request.off('error', interrupted);
    }

    function fail(error) {
      cleanup();
      request.resume();
      reject(error);
    }

    function collect(chunk) {
      length += chunk.length;
      if (length > limit) {
        fail(new EventError(413, 'Превышен допустимый размер данных.'));
        return;
      }
      chunks.push(chunk);
    }

    function complete() {
      cleanup();
      try {
        const text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, length));
        const body = JSON.parse(text);
        if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Invalid payload');
        resolve(body);
      } catch {
        reject(new EventError(400, 'Не удалось прочитать объект JSON.'));
      }
    }

    function interrupted() {
      fail(new EventError(400, 'Передача данных прервана.'));
    }

    request.on('data', collect);
    request.once('end', complete);
    request.once('close', interrupted);
    request.once('error', interrupted);
  });
}

function readTable({ name, entries }) {
  if (typeof name !== 'string' || !name.trim() || Array.from(name).length > 160 || /[\u0000-\u001f]/u.test(name)) {
    throw new EventError(400, 'Укажите название таблицы длиной до 160 символов.');
  }
  if (!Array.isArray(entries) || entries.length === 0 || entries.length > wishCount) {
    throw new EventError(400, 'Таблица должна содержать от 1 до 900 пожеланий.');
  }

  const rows = new Map();
  for (const pair of entries) {
    if (!Array.isArray(pair) || pair.length !== 2) throw new EventError(400, 'В каждой строке нужны номер и пожелание.');
    const [number, rawText] = pair;
    if (!Number.isInteger(number) || number < 1 || number > wishCount) {
      throw new EventError(400, 'Номер каждого пожелания должен быть целым числом от 1 до 900.');
    }
    if (rows.has(number)) throw new EventError(400, `Номер ${number} встречается несколько раз.`);
    const text = typeof rawText === 'string' ? rawText.trim() : '';
    if (!text || Array.from(text).length > 2000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(text)) {
      throw new EventError(400, `Пожелание №${number} должно содержать от 1 до 2000 символов.`);
    }
    rows.set(number, text);
  }
  return { name: name.trim(), rows };
}

async function loadTable() {
  try {
    if ((await stat(tableFile)).size > maximumTableBytes) throw new Error('Файл таблицы превышает допустимый размер.');
    const data = await readFile(tableFile, 'utf8');
    const loaded = readTable(JSON.parse(data));
    wishes = loaded.rows;
    state = { ...state, tableName: loaded.name, tableCount: wishes.size };
  } catch (error) {
    if (error.code !== 'ENOENT') console.error('Не удалось загрузить сохранённую таблицу пожеланий.', error.message);
  }
}

async function saveTable(table) {
  await mkdir(tableDirectory, { recursive: true });
  const temporary = new URL(`wishes.${randomUUID()}.tmp`, tableDirectory);
  try {
    const content = JSON.stringify({ name: table.name, entries: Array.from(table.rows) });
    await writeFile(temporary, content, { encoding: 'utf8', flag: 'wx', flush: true });
    await rename(temporary, tableFile);
  } finally {
    await rm(temporary, { force: true }).catch(() => {});
  }
}

function removeClient(client) {
  clients.delete(client);
  if (!clients.size) {
    clearInterval(heartbeat);
    heartbeat = undefined;
  }
}

function writeEvent(client, message, isState = false) {
  if (client.response.destroyed || client.response.writableEnded) {
    removeClient(client);
    return;
  }
  if (client.blocked) {
    if (isState) client.pendingState = message;
    return;
  }
  client.blocked = !client.response.write(message);
}

function broadcast(event, value) {
  const stateEvent = event === 'state';
  const id = stateEvent ? `id: ${value.revision}\n` : '';
  const message = `${id}event: ${event}\ndata: ${JSON.stringify(value)}\n\n`;
  for (const client of clients) writeEvent(client, message, stateEvent);
}

function streamEvents(request, response) {
  if (response.destroyed || response.writableEnded) return;
  if (clients.size >= maximumStreams) {
    sendJson(response, 503, { error: 'Достигнут предел подключений к трансляции.' });
    return;
  }
  response.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-store',
    'Connection': 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  request.socket.setNoDelay(true);
  const client = { response, blocked: false, pendingState: null };
  clients.add(client);
  response.once('close', () => removeClient(client));
  response.once('error', () => removeClient(client));
  response.on('drain', () => {
    client.blocked = false;
    const pending = client.pendingState;
    client.pendingState = null;
    if (pending) writeEvent(client, pending, true);
  });
  writeEvent(client, `retry: 1000\nid: ${state.revision}\nevent: state\ndata: ${JSON.stringify(state)}\n\n`, true);

  if (!heartbeat) {
    heartbeat = setInterval(() => {
      for (const listener of clients) writeEvent(listener, ': heartbeat\n\n');
    }, heartbeatMs);
    heartbeat.unref();
  }
}

function updateState(changes) {
  state = { ...state, ...changes, revision: state.revision + 1 };
  broadcast('state', state);
  return state;
}

function requireChoice(value, choices, message) {
  if (!choices.has(value)) throw new EventError(400, message);
  return value;
}

function nextVideoBoundary(now) {
  const start = state.videoIdleStartedAt;
  return start + (Math.floor((now - start) / VIDEO_LOOP_MS) + 1) * VIDEO_LOOP_MS;
}

function calmVideo(now) {
  if (!videoDisplayEnabled) return {};
  const held = state.videoHoldStartedAt !== null && now >= state.videoHoldStartedAt;
  return { videoHoldStartedAt: null, ...(held ? { videoIdleStartedAt: now } : {}) };
}

function beginDance() {
  const now = Date.now();
  const danceStartedAt = videoDisplayEnabled ? nextVideoBoundary(now) : now;
  const danceEndsAt = danceStartedAt + danceDurationMs;
  const timer = setTimeout(() => {
    void enqueueChange(() => {
      if (danceTimer !== timer || state.mode !== 'dance' || state.danceEndsAt !== danceEndsAt) return;
      danceTimer = undefined;
      updateState({ mode: 'calm', ...clearDance,
        ...(videoDisplayEnabled ? { videoIdleStartedAt: danceEndsAt } : {}),
      });
    }).catch((error) => console.error('Не удалось завершить танец.', error.message));
  }, danceEndsAt - now);
  danceTimer = timer;
  timer.unref();
  return updateState({ mode: 'dance', danceStartedAt, danceEndsAt });
}

function setMode(mode) {
  requireChoice(mode, presentationModes, 'Неизвестный режим сцены.');
  if (state.mode === 'dance') throw new EventError(409, 'Танец завершится автоматически.');
  if (mode === state.mode) return state;
  if (state.mode !== 'calm' && (mode !== 'calm' || !presentationModes.has(state.mode))) {
    throw new EventError(409, 'Сначала верните сцену в спокойный режим.');
  }
  if (mode === 'dance') return beginDance();
  const now = Date.now();
  if (mode === 'calm') return updateState({ mode, scanStartedAt: null, ...calmVideo(now) });
  const start = videoDisplayEnabled ? nextVideoBoundary(now) : now;
  return updateState({ mode, scanStartedAt: start, ...(videoDisplayEnabled ? { videoHoldStartedAt: start } : {}) });
}

function beginDraw(sector) {
  if (!Number.isInteger(sector) || sector < 1 || sector > sectorCount) {
    throw new EventError(400, 'Выберите сектор от 1 до 5.');
  }
  if (state.mode !== 'calm' && state.mode !== 'scan') {
    throw new EventError(409, 'Розыгрыш доступен в спокойном режиме или после сканирования.');
  }
  const now = Date.now();
  const hold = videoDisplayEnabled ? state.videoHoldStartedAt ?? nextVideoBoundary(now) : null;
  return updateState({
    ...clearDraw, mode: 'drawing', scanStartedAt: null, sector,
    drawId: state.drawId + 1, drawStartedAt: Math.max(now, hold ?? now),
    ...(videoDisplayEnabled ? { videoHoldStartedAt: hold } : {}),
  });
}

function stopDraw(drawId) {
  if (state.mode !== 'drawing' || (drawId !== undefined && drawId !== state.drawId)) {
    throw new EventError(409, 'Этот розыгрыш уже завершён или не начат.');
  }
  const first = (state.sector - 1) * sectorSize + 1;
  const number = randomInt(first, first + sectorSize);
  const text = wishes.get(number) ?? 'Для этого номера пока нет пожелания.';
  return updateState({ mode: 'result', number, text });
}

function spectrumPeak(frequency, center, width) {
  const distance = (frequency - center) / width;
  return Math.exp(-distance * distance);
}

function broadcastTestFrame(time) {
  if (!clients.size) return;
  const pulse = ((1 + Math.cos(time * Math.PI * 4.4)) / 2) ** 4;
  const swell = (1 + Math.sin(time * 1.65)) / 2;
  const energy = 0.14 + 0.52 * pulse + 0.28 * swell;
  const bass = 115 + 48 * Math.sin(time * 2.1);
  const mid = 680 + 420 * Math.sin(time * 1.65);
  const high = 2600 + 1350 * Math.cos(time * 2.5);
  const air = 5250 + 900 * Math.sin(time * 1.3);
  const { frequency, waveform, sampleRate } = testFrame;

  for (let bin = 0; bin < frequency.length; bin++) {
    const hertz = (bin + 0.5) * sampleRate / (2 * frequency.length);
    const magnitude = 0.91 * spectrumPeak(hertz, bass, 56) +
      0.83 * spectrumPeak(hertz, mid, 290) +
      0.66 * spectrumPeak(hertz, high, 600) +
      (0.33 + pulse * 0.18) * spectrumPeak(hertz, air, 990);
    frequency[bin] = Math.min(255, Math.round(255 * magnitude * energy));
  }

  for (let index = 0; index < waveform.length; index++) {
    const phase = 2 * Math.PI * index / sampleRate;
    const sample = 0.56 * Math.sin(phase * bass + time * 5) +
      0.22 * Math.sin(phase * mid + time * 3.2) +
      0.12 * Math.sin(phase * high + time * 7.4) +
      0.07 * Math.sin(phase * air + time * 9.1);
    waveform[index] = Math.round(sample * energy * 1000) / 1000;
  }

  testFrame.level = energy;
  broadcast('audio', testFrame);
}

function setTestAudio(enabled) {
  if (typeof enabled !== 'boolean') throw new EventError(400, 'Укажите, включён ли тестовый сигнал.');
  if (state.testAudio === enabled) return state;
  const updated = updateState({ testAudio: enabled });
  if (enabled) {
    const started = performance.now();
    testAudioTimer = setInterval(() => broadcastTestFrame((performance.now() - started) / 1000), testAudioIntervalMs);
    testAudioTimer.unref();
    broadcastTestFrame(0);
  } else {
    clearInterval(testAudioTimer);
    testAudioTimer = undefined;
  }
  return updated;
}

async function applyAction(action) {
  switch (action.type) {
    case 'mode':
      return setMode(action.mode);
    case 'draw':
      return beginDraw(action.sector);
    case 'stop':
      return stopDraw(action.drawId);
    case 'reset':
      if (state.mode === 'dance') throw new EventError(409, 'Танец завершится автоматически.');
      return updateState({ mode: 'calm', scanStartedAt: null, ...clearDraw, ...calmVideo(Date.now()) });
    case 'voice':
      if (typeof action.enabled !== 'boolean') throw new EventError(400, 'Укажите, включён ли голос.');
      return updateState({ voice: action.enabled });
    case 'testAudio':
      return setTestAudio(action.enabled);
    case 'visualizer':
      return updateState({ visualizer: requireChoice(action.visualizer, visualizers, 'Неизвестная визуализация.') });
    case 'orientation':
      return updateState({ orientation: requireChoice(action.orientation, orientations, 'Недопустимый поворот сцены.') });
    case 'aspect':
      return updateState({ aspect: requireChoice(action.aspect, aspects, 'Недопустимый формат экрана.') });
    case 'backgroundBrightness': {
      const { backgroundBrightness } = action;
      if (!Number.isInteger(backgroundBrightness) || backgroundBrightness < 0 || backgroundBrightness > 100) {
        throw new EventError(400, 'Укажите яркость фона от 0 до 100.');
      }
      return state.backgroundBrightness === backgroundBrightness ? state : updateState({ backgroundBrightness });
    }
    case 'table': {
      if (state.mode === 'drawing') throw new EventError(409, 'Завершите розыгрыш перед заменой таблицы.');
      const table = readTable(action);
      await saveTable(table);
      wishes = table.rows;
      return updateState({ tableName: table.name, tableCount: wishes.size });
    }
    default:
      throw new EventError(400, 'Неизвестная команда сцены.');
  }
}

function enqueueChange(change) {
  const result = actionQueue.then(change);
  actionQueue = result.catch(() => {});
  return result;
}

function validSignal(values, minimumLength, maximumLength, isValid) {
  return Array.isArray(values) && values.length >= minimumLength && values.length <= maximumLength && values.every(isValid);
}

function readFrame({ level, frequency, waveform, sampleRate }) {
  if (!Number.isFinite(level) || level < 0 || level > 1 ||
      !Number.isInteger(sampleRate) || sampleRate < 8000 || sampleRate > 384000 ||
      !validSignal(frequency, 1, 2048, (bin) => Number.isInteger(bin) && bin >= 0 && bin <= 255) ||
      !validSignal(waveform, 2, 4096, (value) => Number.isFinite(value) && value >= -1 && value <= 1)) {
    throw new EventError(400, 'Недопустимый кадр аудиосигнала.');
  }
  return { level, frequency, waveform, sampleRate };
}

export async function handleEvent(request, response, path) {
  const method = eventPaths.get(path);
  if (!method) return false;
  if (request.method !== method) {
    response.setHeader('Allow', method);
    sendJson(response, 405, { error: 'Недопустимый метод запроса.' });
    return true;
  }

  try {
    initialization ??= loadTable();
    await initialization;

    if (path === '/api/event') {
      sendJson(response, 200, state);
    } else if (path === '/api/event/stream') {
      streamEvents(request, response);
    } else if (path === '/api/event/action') {
      const action = await readBody(request, maximumTableBytes);
      const updated = await enqueueChange(() => applyAction(action));
      sendJson(response, 200, updated);
    } else {
      const frame = readFrame(await readBody(request, maximumAudioBytes));
      if (state.voice && !state.testAudio) broadcast('audio', frame);
      response.writeHead(204, { 'Cache-Control': 'no-store' }).end();
    }
  } catch (error) {
    if (error instanceof EventError) sendJson(response, error.status, { error: error.message });
    else {
      console.error('Ошибка управления сценой.', error.message);
      sendJson(response, 500, { error: 'Не удалось выполнить команду сцены.' });
    }
  }
  return true;
}
