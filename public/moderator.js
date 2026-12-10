import { createAudioInput, listAudioInputs } from './audio.js';
import { csvTemplate, readWishes } from './wishes.js';
import { createSoundtrack } from './soundtrack.js';

const byId = (id) => document.getElementById(id);
const audioInput = byId('audio-input');
const voiceVisualizer = byId('voice-visualizer');
const micToggle = byId('mic-toggle');
const testAudioToggle = byId('test-audio-toggle');
const voiceMeter = byId('voice-meter');
const tableFile = byId('table-file');
const backgroundBrightness = byId('background-brightness');
const backgroundBrightnessValue = byId('background-brightness-value');
const soundToggle = byId('sound-toggle');
const soundTest = byId('sound-test');
const soundVolume = byId('sound-volume');
let soundStatus = { enabled: false, loading: false };
const defaultBackgroundBrightness = 54;
const backgroundUpdateMs = 75;
const modeButtons = [...document.querySelectorAll('[data-mode].mode-option')];
const orientationButtons = [...document.querySelectorAll('[data-orientation]')];
const aspectButtons = [...document.querySelectorAll('[data-aspect]')];
const modeNames = {
  calm: 'Спокойствие', scan: 'Сканирование', dance: 'Танец идёт', drawing: 'Прокрутка', result: 'Результат',
};
const aspectRatios = {
  '9:16': [9, 16],
  '3:5': [3, 5],
};
const sectorButtons = Array.from({ length: 5 }, (_, index) => {
  const sector = index + 1;
  const button = document.createElement('button');
  const title = document.createElement('strong');
  const range = document.createElement('small');
  button.type = 'button';
  button.className = 'sector-option';
  button.disabled = true;
  title.textContent = `Сектор ${sector}`;
  range.textContent = `${index * 180 + 1}–${sector * 180}`;
  button.append(title, range);
  button.addEventListener('click', async () => {
    const updated = await runAction({ type: 'draw', sector }, 'scene');
    if (updated?.mode === 'drawing') byId('draw-stop').focus({ preventScroll: true });
  });
  byId('sector-options').append(button);
  return button;
});

let state;
let revision = -1;
let connected = false;
let busy = false;
let requestedBrightness = null;
let backgroundUpdatePending = false;
let loadingTable = false;
let micPending = false;
let micRequest = 0;
let deviceRequest = 0;
let lastAudioTickAt = -Infinity;
let lastSampleAt = -Infinity;
let lastMeterAt = -Infinity;
let sendingAudio = false;
let audioOffline = false;
let voiceCommands = Promise.resolve();

const audio = createAudioInput({
  onFrame() {
    lastAudioTickAt = performance.now();
    publishAudio();
  },
  onEnded() {
    stopCapture();
    showFeedback('mic', 'Аудиовход отключился. Выберите устройство и подключите его снова.');
    renderControls();
    void refreshDevices();
    void disableVoice();
  },
});

const soundtrack = createSoundtrack({
  reducedMotion: () => matchMedia('(prefers-reduced-motion: reduce)').matches,
  onStatus(status) {
    soundStatus = status;
    showFeedback('sound', status.error);
    renderSound();
  },
});

function renderSound() {
  const { enabled, loading } = soundStatus;
  soundToggle.setAttribute('aria-pressed', String(enabled));
  soundToggle.disabled = !connected && !enabled && !loading;
  soundToggle.querySelector('span').textContent = loading ? 'Отменить загрузку' : enabled ? 'Выключить звук' : 'Включить звук';
  soundTest.disabled = !connected || !enabled;
  const label = byId('sound-status');
  label.dataset.active = String(enabled);
  label.textContent = loading ? 'Загрузка…' : enabled ? connected ? 'Включён' : 'Нет связи' : 'Выключен';
}

function setSoundVolume(value) {
  const percent = Math.min(100, Math.max(0, Number(value)));
  if (!Number.isFinite(percent)) return;
  soundVolume.value = String(percent);
  soundVolume.setAttribute('aria-valuetext', `${percent}%`);
  byId('sound-volume-value').textContent = `${percent}%`;
  soundtrack.setVolume(percent / 100);
}

try { setSoundVolume(Number(localStorage.getItem('wish-tree-sound-volume') ?? 70)); } catch { setSoundVolume(70); }
soundVolume.addEventListener('input', () => {
  setSoundVolume(soundVolume.valueAsNumber);
  try { localStorage.setItem('wish-tree-sound-volume', soundVolume.value); } catch { /* Optional local preference. */ }
});
soundToggle.addEventListener('click', () => {
  if (soundtrack.enabled || soundtrack.loading) soundtrack.disable();
  else void soundtrack.enable();
});
soundTest.addEventListener('click', () => soundtrack.test());

function showFeedback(area, message = '', ok = false) {
  const feedback = byId(`${area}-feedback`);
  feedback.textContent = message;
  feedback.dataset.ok = String(ok);
  feedback.hidden = !message;
}

function showConnection(value, label) {
  if (connected !== value) {
    connected = value;
    soundtrack.setConnected(value);
    byId('connection').dataset.connected = String(value);
    if (!value && state?.testAudio) clearVoiceMeter();
    renderControls();
  }
  byId('connection-label').textContent = label;
}

function setPressed(button, value, disabled) {
  button.setAttribute('aria-pressed', String(value));
  button.disabled = disabled;
}

function renderControls() {
  const mode = state?.mode;
  const ready = connected && !busy && Boolean(state);
  modeButtons.forEach((button) => {
    const target = button.dataset.mode;
    const available = mode === 'calm' || (mode === 'scan' && (target === 'scan' || target === 'calm'));
    setPressed(button, mode === target, !ready || !available);
  });
  const canDraw = mode === 'calm' || mode === 'scan';
  sectorButtons.forEach((button, index) => setPressed(button, state?.sector === index + 1, !ready || !canDraw));
  byId('draw-stop').disabled = !ready || mode !== 'drawing';
  byId('draw-reset').disabled = !ready || mode !== 'result';
  byId('table-upload').disabled = !ready || mode === 'drawing' || loadingTable;
  voiceVisualizer.disabled = !ready;
  orientationButtons.forEach((button) => setPressed(button, state?.orientation === Number(button.dataset.orientation), !ready));
  aspectButtons.forEach((button) => setPressed(button, state?.aspect === button.dataset.aspect, !ready));
  backgroundBrightness.disabled = !connected || !state;
  renderSound();

  const active = audio.active;
  const testing = Boolean(state?.testAudio);
  setPressed(testAudioToggle, testing, !ready);
  micToggle.disabled = !connected && !active && !micPending;
  micToggle.dataset.active = String(active);
  micToggle.querySelector('span').textContent = micPending
    ? 'Отменить подключение'
    : active ? 'Выключить микрофон' : state?.voice ? 'Подключить микрофон' : 'Включить микрофон';
  const micStatus = byId('mic-status');
  micStatus.dataset.active = String(testing || active && state?.voice);
  micStatus.textContent = testing ? 'Тестовый сигнал'
    : micPending ? 'Подключение…'
    : active && state?.voice ? 'Подключён' : 'Выключен';
}

function applyState(next) {
  if (!(next.revision > revision)) return;
  const previous = state;
  revision = next.revision;
  state = next;
  soundtrack.updateState(next);
  if (!next.voice && previous?.voice && !micPending) stopCapture();
  if (previous?.testAudio !== next.testAudio) {
    clearVoiceMeter();
    voiceMeter.setAttribute('aria-label', next.testAudio ? 'Уровень тестового сигнала' : 'Уровень микрофона');
  }
  const modeStatus = byId('mode-status');
  modeStatus.textContent = modeNames[next.mode];
  modeStatus.dataset.mode = next.mode;
  voiceVisualizer.value = next.visualizer === 'orb' ? 'orb' : 'spectrum';
  if (requestedBrightness === null) renderBackgroundBrightness(next.backgroundBrightness ?? defaultBackgroundBrightness);

  const ratio = aspectRatios[next.aspect];
  const rotated = next.orientation !== 0;
  const frame = byId('preview-frame');
  frame.dataset.rotated = String(rotated);
  frame.style.setProperty('--preview-aspect', rotated ? `${ratio[1]} / ${ratio[0]}` : `${ratio[0]} / ${ratio[1]}`);
  byId('preview-aspect').textContent = rotated ? `${ratio[1]}:${ratio[0]}` : next.aspect;

  const result = next.mode === 'result';
  byId('result').hidden = !result;
  byId('result-number').textContent = result ? `№ ${String(next.number).padStart(3, '0')}` : '';
  byId('result-text').textContent = result ? next.text : '';
  byId('table-count').textContent = `${next.tableCount} / 900`;
  const tableName = byId('table-name');
  tableName.textContent = next.tableName || 'Таблица не загружена';
  tableName.title = next.tableName;
  renderControls();
}

async function postAction(action) {
  const response = await fetch('/api/event/action', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(action),
    signal: AbortSignal.timeout(10000),
  });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || 'Команда не выполнена.');
  applyState(payload);
  return payload;
}

function actionError(error) {
  if (error instanceof TypeError || error.name === 'TimeoutError') return 'Сервер не ответил. Проверьте подключение.';
  return error.message || 'Не удалось выполнить команду.';
}

function renderBackgroundBrightness(value) {
  backgroundBrightness.value = value;
  backgroundBrightnessValue.value = `${value}%`;
  backgroundBrightness.setAttribute('aria-valuetext', `${value}%`);
}

function scheduleBackgroundUpdate() {
  if (backgroundUpdatePending) return;
  backgroundUpdatePending = true;
  setTimeout(async () => {
    const brightness = requestedBrightness;
    try {
      if (connected && brightness !== state.backgroundBrightness) {
        await postAction({ type: 'backgroundBrightness', backgroundBrightness: brightness });
      }
    } catch (error) {
      showFeedback('display', actionError(error));
    } finally {
      backgroundUpdatePending = false;
      if (!connected || requestedBrightness === brightness) {
        requestedBrightness = null;
        renderBackgroundBrightness(state?.backgroundBrightness ?? defaultBackgroundBrightness);
      } else {
        scheduleBackgroundUpdate();
      }
    }
  }, backgroundUpdateMs);
}

async function runAction(action, area) {
  if (!connected || busy) return null;
  busy = true;
  showFeedback(area);
  renderControls();
  try {
    return await postAction(action);
  } catch (error) {
    showFeedback(area, actionError(error));
    if (action.type === 'visualizer') voiceVisualizer.value = state.visualizer === 'orb' ? 'orb' : 'spectrum';
    return null;
  } finally {
    busy = false;
    renderControls();
  }
}

const stream = new EventSource('/api/event/stream');
stream.addEventListener('open', () => { revision = -1; });
stream.addEventListener('state', ({ data }) => {
  applyState(JSON.parse(data));
  showConnection(true, 'Связь с сервером есть');
});
stream.addEventListener('audio', ({ data }) => {
  if (state?.testAudio) showVoiceLevel(JSON.parse(data).level, performance.now());
});
stream.addEventListener('error', () => showConnection(false, 'Связь восстанавливается…'));

for (const button of modeButtons) {
  button.addEventListener('click', () => void runAction({ type: 'mode', mode: button.dataset.mode }, 'scene'));
}
for (const button of orientationButtons) {
  button.addEventListener('click', () => void runAction({
    type: 'orientation', orientation: Number(button.dataset.orientation),
  }, 'display'));
}
for (const button of aspectButtons) {
  button.addEventListener('click', () => void runAction({ type: 'aspect', aspect: button.dataset.aspect }, 'display'));
}
backgroundBrightness.addEventListener('input', () => {
  requestedBrightness = backgroundBrightness.valueAsNumber;
  renderBackgroundBrightness(requestedBrightness);
  showFeedback('display');
  scheduleBackgroundUpdate();
});
byId('draw-stop').addEventListener('click', async () => {
  const updated = await runAction({ type: 'stop', drawId: state.drawId }, 'scene');
  if (updated?.mode === 'result') byId('draw-reset').focus({ preventScroll: true });
});
byId('draw-reset').addEventListener('click', async () => {
  const sector = state.sector;
  const updated = await runAction({ type: 'reset' }, 'scene');
  if (updated?.mode === 'calm') sectorButtons[sector - 1]?.focus({ preventScroll: true });
});
voiceVisualizer.addEventListener('change', () => void runAction({ type: 'visualizer', visualizer: voiceVisualizer.value }, 'mic'));
testAudioToggle.addEventListener('click', () => void runAction({ type: 'testAudio', enabled: !state.testAudio }, 'mic'));

async function refreshDevices() {
  const request = ++deviceRequest;
  try {
    const devices = await listAudioInputs();
    if (deviceRequest !== request) return;
    const selected = audioInput.value;
    const options = [new Option('Микрофон по умолчанию', '')];
    for (const [index, device] of devices.filter(({ deviceId }) =>
      deviceId && deviceId !== 'default' && deviceId !== 'communications').entries()) {
      options.push(new Option(device.label || `Микрофон ${index + 1}`, device.deviceId));
    }
    audioInput.replaceChildren(...options);
    if (options.some((option) => option.value === selected)) audioInput.value = selected;
  } catch {
    // Some browsers expose labels only after granting microphone access.
  }
}

function clearVoiceMeter() {
  voiceMeter.style.setProperty('--level', '0');
  voiceMeter.setAttribute('aria-valuenow', '0');
}

function stopCapture() {
  micRequest++;
  micPending = false;
  audio.stop();
  clearVoiceMeter();
}

async function disableVoice() {
  if (!connected) return;
  try {
    await sendVoice(false);
  } catch (error) {
    showFeedback('mic', actionError(error));
  }
}

function sendVoice(enabled) {
  const command = voiceCommands.then(() => postAction({ type: 'voice', enabled }));
  voiceCommands = command.catch(() => {});
  return command;
}

function microphoneError(error) {
  return {
    NotAllowedError: 'Разрешите доступ к микрофону в браузере или в настройках системы.',
    NotFoundError: 'Аудиовход не найден. Подключите микрофон или выберите другое устройство.',
    NotReadableError: 'Микрофон недоступен. Проверьте подключение и доступ к устройству.',
    OverconstrainedError: 'Выбранный аудиовход недоступен. Выберите устройство заново.',
    NotSupportedError: 'Аудиовход недоступен в этом браузере. Откройте пульт через localhost.',
  }[error.name] ?? actionError(error);
}

async function connectMicrophone() {
  const request = ++micRequest;
  micPending = true;
  audioOffline = false;
  clearVoiceMeter();
  showFeedback('mic');
  renderControls();
  try {
    if (!await audio.start(audioInput.value) || request !== micRequest) return;
    await sendVoice(true);
    if (request !== micRequest || !audio.active) return;
    void refreshDevices();
  } catch (error) {
    if (request !== micRequest) return;
    stopCapture();
    await disableVoice();
    showFeedback('mic', microphoneError(error));
    void refreshDevices();
  } finally {
    if (request === micRequest) micPending = false;
    renderControls();
  }
}

micToggle.addEventListener('click', () => {
  if (micPending || audio.active) {
    stopCapture();
    showFeedback('mic');
    renderControls();
    void disableVoice();
  } else {
    void connectMicrophone();
  }
});
audioInput.addEventListener('change', () => {
  showFeedback('mic');
  if (micPending || audio.active) void connectMicrophone();
});
navigator.mediaDevices?.addEventListener('devicechange', refreshDevices);
void refreshDevices();

function frequencyBins(frequency) {
  const bins = new Array(256);
  const stride = frequency.length / bins.length;
  for (let bin = 0; bin < bins.length; bin++) {
    let peak = 0;
    for (let index = Math.floor(bin * stride); index < Math.floor((bin + 1) * stride); index++) {
      peak = Math.max(peak, frequency[index]);
    }
    bins[bin] = peak;
  }
  return bins;
}

function waveformPreview(waveform) {
  return Array.from({ length: 256 }, (_, index) => {
    const value = waveform[Math.round(index * (waveform.length - 1) / 255)];
    return Math.max(-1, Math.min(1, Math.round(value * 1000) / 1000));
  });
}

function showVoiceLevel(level, now) {
  voiceMeter.style.setProperty('--level', String(level));
  if (now - lastMeterAt >= 160) {
    voiceMeter.setAttribute('aria-valuenow', String(Math.round(level * 100)));
    lastMeterAt = now;
  }
}

function publishAudio() {
  if (!audio.active || state?.testAudio) return;
  const now = performance.now();
  if (now - lastSampleAt < 32) return;
  lastSampleAt = now;
  const frame = audio.sample();
  showVoiceLevel(frame.level, now);
  if (!connected || !state?.voice || sendingAudio) return;
  const payload = {
    level: frame.level,
    sampleRate: frame.sampleRate,
    frequency: frequencyBins(frame.frequency),
    waveform: waveformPreview(frame.waveform),
  };
  sendingAudio = true;
  void fetch('/api/event/audio', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(1250),
  }).then((response) => {
    if (!response.ok) throw new Error('Аудиокадр не принят.');
    if (audioOffline) {
      audioOffline = false;
      showFeedback('mic');
    }
  }).catch(() => {
    if (audio.active && !audioOffline) {
      audioOffline = true;
      showFeedback('mic', 'Передача визуализации прервалась. Пульт повторяет подключение.');
    }
  }).finally(() => { sendingAudio = false; });
}

const captureTimer = setInterval(() => {
  if (performance.now() - lastAudioTickAt >= 100) publishAudio();
}, 50);
window.addEventListener('pagehide', () => {
  stopCapture();
  soundtrack.dispose();
  stream.close();
  clearInterval(captureTimer);
});
window.addEventListener('pageshow', (event) => {
  if (event.persisted) location.reload();
});

byId('table-upload').addEventListener('click', () => tableFile.click());
tableFile.addEventListener('change', async () => {
  const file = tableFile.files[0];
  tableFile.value = '';
  if (!file) return;
  loadingTable = true;
  showFeedback('table', 'Читаю таблицу…', true);
  renderControls();
  try {
    const entries = await readWishes(file);
    if (!connected) throw new Error('Связь с сервером пропала. Загрузите файл после восстановления связи.');
    if (busy) throw new Error('Дождитесь завершения команды и повторите загрузку.');
    const name = Array.from(file.name).slice(0, 160).join('');
    const updated = await runAction({ type: 'table', name, entries }, 'table');
    if (updated) {
      showFeedback('table', updated.tableCount === 900
        ? 'Таблица сохранена. Заполнены все 900 номеров.'
        : `Таблица сохранена. Номеров без текста: ${900 - updated.tableCount}.`, true);
    }
  } catch (error) {
    showFeedback('table', actionError(error));
  } finally {
    loadingTable = false;
    renderControls();
  }
});
byId('table-template').addEventListener('click', () => {
  const url = URL.createObjectURL(new Blob([csvTemplate()], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'wishes-template.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
