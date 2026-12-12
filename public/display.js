import { createTreeScene } from './tree-scene.js';
import { createVideoTree } from './video-tree.js';
import { SELECTION_MS } from './tree-timing.js';

const byId = (id) => document.getElementById(id);
const stage = byId('stage');
const options = new URLSearchParams(location.search);
const videoDisplay = options.get('renderer') === 'video';
const scene = videoDisplay
  ? createVideoTree(stage, byId('tree'))
  : createTreeScene(byId('tree'));
const sectorLabel = byId('sector');
const sectorName = document.createElement('span');
const sectorRange = document.createElement('span');
sectorRange.className = 'sector-range';
sectorLabel.append(sectorName, sectorRange);
const reels = Array.from(stage.querySelectorAll('.reel'), (viewport) => {
  const track = viewport.firstElementChild;
  const [current, next] = track.children;
  return { viewport, track, current: createDigitFace(current), next: createDigitFace(next) };
});
const resultCopy = byId('result-copy');
const resultText = byId('result-text');
const resultPage = byId('result-page');
const announcement = byId('announcement');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const preview = options.get('preview') === '1';

const MODES = new Set(['calm', 'scan', 'dance', 'drawing', 'result']);
const SECTOR_COUNT = 5;
const NUMBERS_PER_SECTOR = 180;
const MAX_NUMBER = NUMBERS_PER_SECTOR * SECTOR_COUNT;
const DEFAULT_BACKGROUND_BRIGHTNESS = 54;
const REEL_INTERVALS = [214, 172, 137];
const REEL_PHASES = [.15, .44, .77];
const EARLY_STOP_ROLL_MS = 200;
const BRAKE_TIMES = [760, 1120, 1490];
const BRAKE_SETTLE_MS = 130;
const ORNAMENT_SCAN_MS = 980;
const MIN_TEXT_SIZE = 2.2;
const MAX_TEXT_SIZE = 2.85;
const ACTIVE_AUDIO_MS = 220;
const AUDIO_RELEASE_MS = 350;
const DIGITS = [
  [0b01110, 0b11011, 0b10001, 0b10001, 0b10001, 0b11011, 0b01110],
  [0b00100, 0b01100, 0b00100, 0b00100, 0b00100, 0b00100, 0b01110],
  [0b01110, 0b11011, 0b00001, 0b00010, 0b00100, 0b01000, 0b11111],
  [0b11110, 0b00011, 0b00001, 0b01110, 0b00001, 0b00011, 0b11110],
  [0b00010, 0b00110, 0b01010, 0b10010, 0b11111, 0b00010, 0b00010],
  [0b11111, 0b10000, 0b10000, 0b11110, 0b00001, 0b00011, 0b11110],
  [0b01110, 0b11000, 0b10000, 0b11110, 0b10001, 0b11011, 0b01110],
  [0b11111, 0b00001, 0b00010, 0b00100, 0b01000, 0b01000, 0b01000],
  [0b01110, 0b11011, 0b10001, 0b01110, 0b10001, 0b11011, 0b01110],
  [0b01110, 0b11011, 0b10001, 0b01111, 0b00001, 0b00011, 0b01110],
];

const quiet = {
  active: false, level: 0, frequency: new Uint8Array(),
  sampleRate: 48000,
};
const released = { ...quiet };
let state = {
  mode: 'calm', voice: false, visualizer: 'spectrum', orientation: 0, aspect: '9:16',
  backgroundBrightness: DEFAULT_BACKGROUND_BRIGHTNESS,
  sector: null, number: null, text: '', drawId: null, drawStartedAt: null,
};
let latestAudio = quiet;
let audioAt = -Infinity;
let lottery = null;
let displayedText = '';
let resultPages = [];
let currentPage = 0;
let pageDeadline = Infinity;

function resize() {
  const quarterTurn = state.orientation !== 0;
  const availableWidth = quarterTurn ? window.innerHeight : window.innerWidth;
  const availableHeight = quarterTurn ? window.innerWidth : window.innerHeight;
  const ratio = state.aspect === '3:5' ? 3 / 5 : 9 / 16;
  const width = Math.min(availableWidth, availableHeight * ratio);
  stage.style.setProperty('--stage-width', `${width}px`);
  stage.style.setProperty('--stage-height', `${width / ratio}px`);
  stage.style.setProperty('--stage-turn', `${state.orientation}deg`);
  scene.resize();
  if (stage.dataset.result === 'true' && displayedText) fitResult();
}

function createDigitFace(element) {
  const label = document.createElement('span');
  label.className = 'screen-reader';
  const grid = document.createElement('span');
  grid.className = 'digit-grid';
  grid.setAttribute('aria-hidden', 'true');
  const cells = Array.from({ length: 35 }, (_, index) => {
    const cell = document.createElement('span');
    cell.className = 'digit-cell';
    cell.style.setProperty('--drift-x', `${((index * 17) % 13 - 6) * .22}cqw`);
    cell.style.setProperty('--drift-y', `${((index * 21) % 17 - 8) * .19}cqw`);
    grid.append(cell);
    return cell;
  });
  element.append(label, grid);
  return { label, cells };
}

function showDigit(face, value) {
  if (face.label.textContent === value) return;
  face.label.textContent = value;
  const rows = value === '' ? undefined : DIGITS[Number(value)];
  face.cells.forEach((cell, index) => {
    const row = rows?.[Math.floor(index / 5)] ?? 0;
    cell.classList.toggle('is-lit', Boolean(row & (0b10000 >> (index % 5))));
  });
}

function setFaces(reel, value, next = '', progress = 0, stopped = true) {
  showDigit(reel.current, value);
  showDigit(reel.next, next);
  const transform = `translateY(${-50 * progress}%)`;
  if (reel.track.style.transform !== transform) reel.track.style.transform = transform;
  const fragmentation = stopped ? '0' : Math.sin(progress * Math.PI).toFixed(3);
  if (reel.track.style.getPropertyValue('--fragmentation') !== fragmentation) {
    reel.track.style.setProperty('--fragmentation', fragmentation);
  }
  if (reel.viewport.dataset.stopped !== String(stopped)) reel.viewport.dataset.stopped = String(stopped);
}

function showMovement(reel, position, digitAt) {
  const step = Math.floor(position);
  setFaces(reel, digitAt(step), digitAt(step + 1), position - step, false);
}

function numbered(value) {
  return String(value).padStart(3, '0');
}

function seed(value) {
  let hash = 2166136261;
  for (const character of String(value)) hash = Math.imul(hash ^ character.codePointAt(0), 16777619);
  return hash >>> 0;
}

function previewDigits() {
  const first = state.sector === null ? 1 : (state.sector - 1) * NUMBERS_PER_SECTOR + 1;
  const last = state.sector === null ? MAX_NUMBER : first + NUMBERS_PER_SECTOR - 1;

  // Use two adjacent hundreds with the widest common band of complete tens.
  // Independently moving faces can then combine in any order inside the sector.
  let choice;
  for (let hundreds = Math.floor(first / 100); hundreds < Math.floor(last / 100); hundreds += 1) {
    const minTens = Math.max(0, Math.ceil((first - hundreds * 100) / 10));
    const maxTens = Math.min(9, Math.floor((last - (hundreds + 1) * 100 - 9) / 10));
    const count = maxTens - minTens + 1;
    if (count > (choice?.count ?? 0)) choice = { hundreds, minTens, count };
  }
  const { hundreds, minTens, count } = choice;
  return [
    [hundreds, hundreds + 1].map(String),
    Array.from({ length: count }, (_, index) => String(minTens + index)),
    Array.from({ length: 10 }, (_, index) => String(index)),
  ];
}

function startDraw(time) {
  const now = Date.now();
  const startedAt = Number.isFinite(state.drawStartedAt) ? state.drawStartedAt : now;
  const start = time + startedAt - now;
  const drawSeed = seed(state.drawId ?? state.drawStartedAt);
  const wheels = previewDigits().map((digits, index) => {
    const offset = (drawSeed >>> (index * 7)) % digits.length;
    const stride = index === 2 ? 7 : digits.length - 1;
    return {
      reel: reels[index],
      interval: REEL_INTERVALS[index],
      phase: REEL_PHASES[index],
      digitAt: (step) => digits[(offset + stride * step) % digits.length],
    };
  });
  lottery = {
    drawId: state.drawId, sector: state.sector, startedAt: state.drawStartedAt,
    rollAt: start + (reducedMotion.matches ? 0 : SELECTION_MS), wheels,
  };
  displayedText = '';
  resultText.textContent = '';
  resultPage.hidden = true;
  announcement.textContent = '';
  stage.dataset.result = 'false';
  updateDraw(time);
}

function updateSectorLabel(now) {
  const focused = state.sector !== null && (state.mode === 'drawing' || state.mode === 'result');
  const delay = reducedMotion.matches ? 0 : 650;
  const nameVisible = !videoDisplay || now >= state.drawStartedAt + delay;
  const visible = String(focused && nameVisible);
  if (stage.dataset.focused !== visible) stage.dataset.focused = visible;
}

function rollPosition(wheel, time) {
  return wheel.phase + Math.max(0, time - lottery.rollAt) / wheel.interval;
}

function updateRoll(time) {
  lottery.lastRollTime = time;
  for (const wheel of lottery.wheels) {
    if (reducedMotion.matches) setFaces(wheel.reel, wheel.digitAt(0));
    else showMovement(wheel.reel, rollPosition(wheel, time), wheel.digitAt);
  }
}

function updateDraw(time) {
  if (!lottery) return;
  if (lottery.resultQueued && (reducedMotion.matches || document.hidden)) {
    revealResult();
    return;
  }
  if (lottery.brakes) {
    if (lottery.scanVisibleAt !== undefined) {
      if (time - lottery.scanVisibleAt >= ORNAMENT_SCAN_MS) revealResult();
    } else {
      updateBrakes(time);
      if (time >= lottery.scanAt) {
        // Give the scan its full duration even when the braking frame ran late.
        lottery.scanVisibleAt = time;
        stage.dataset.reels = 'scanning';
      }
    }
    return;
  }

  if (lottery.rollVisibleAt === undefined) {
    if (time < lottery.rollAt) {
      if (stage.dataset.reels !== 'selecting') stage.dataset.reels = 'selecting';
      return;
    }
    lottery.rollVisibleAt = time;
    lottery.rollAt = Math.min(lottery.rollAt, time);
    stage.dataset.reels = 'rolling';
  }

  if (lottery.resultQueued && time - lottery.rollVisibleAt >= EARLY_STOP_ROLL_MS) startBraking(time);
  else updateRoll(time);
}

function startBraking(time) {
  const target = numbered(state.number);
  lottery.brakeStart = time;
  lottery.brakes = lottery.wheels.map((wheel, index) => {
    const position = rollPosition(wheel, lottery.lastRollTime);
    const startStep = Math.floor(position);
    const startPhase = position - startStep;
    const duration = BRAKE_TIMES[index];
    const initialDistance = duration / wheel.interval;
    // Choose a whole landing step near half-speed average. This allows a
    // monotonic easing curve with the incoming speed at the exact handoff.
    const endStep = Math.round(startPhase + initialDistance * .5);
    const digit = target[index];
    const digitAt = (step) => step >= endStep ? digit : wheel.digitAt(startStep + step);
    return { ...wheel, startPhase, duration, initialDistance, endStep, digit, digitAt };
  });
  lottery.scanAt = time + BRAKE_TIMES.at(-1) + BRAKE_SETTLE_MS;
  stage.dataset.reels = 'braking';
  updateBrakes(time);
}

function updateBrakes(time) {
  for (const brake of lottery.brakes) {
    const progress = Math.max(0, (time - lottery.brakeStart) / brake.duration);
    if (progress >= 1) {
      setFaces(brake.reel, brake.digit);
      continue;
    }

    const distance = brake.endStep - brake.startPhase;
    const speed = brake.initialDistance;
    // Cubic Hermite interpolation: stay moving upwards, arrive with velocity zero.
    const moved = progress * (speed + progress * (3 * distance - 2 * speed + progress * (speed - 2 * distance)));
    showMovement(brake.reel, brake.startPhase + moved, brake.digitAt);
  }
}

function textFits(text, size) {
  resultText.style.fontSize = `${size}cqw`;
  resultText.textContent = text;
  return resultText.offsetHeight <= resultCopy.clientHeight;
}

function splitResult(text) {
  const pages = [];
  let remaining = Array.from(text);
  while (remaining.length) {
    let low = 1;
    let high = remaining.length;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (textFits(remaining.slice(0, middle).join(''), MIN_TEXT_SIZE)) low = middle;
      else high = middle - 1;
    }
    let end = low;
    if (end < remaining.length && remaining[end] !== ' ') {
      // Prefer a whole word near the fitted boundary and allow a genuinely long word to wrap.
      const wordLimit = remaining.lastIndexOf(' ', end - 1);
      if (wordLimit >= end * .72) end = wordLimit;
    }
    pages.push(remaining.slice(0, end).join('').trim());
    remaining = remaining.slice(end);
    while (remaining[0] === ' ') remaining.shift();
  }
  return pages;
}

function showResultPage(page, time) {
  currentPage = page;
  const content = resultPages[page];
  resultText.textContent = content;
  resultPage.hidden = resultPages.length <= 1;
  resultPage.textContent = `${page + 1} / ${resultPages.length}`;
  pageDeadline = resultPage.hidden ? Infinity : time + Math.max(6000, 2500 + content.length * 38);
}

function fitResult() {
  const preferredPage = currentPage;
  if (resultCopy.clientHeight < 1) return;
  if (!textFits(displayedText, MIN_TEXT_SIZE)) {
    resultPages = splitResult(displayedText);
    resultText.style.fontSize = `${MIN_TEXT_SIZE}cqw`;
  } else {
    let low = MIN_TEXT_SIZE;
    let high = MAX_TEXT_SIZE;
    for (let measurement = 0; measurement < 7; measurement += 1) {
      const middle = (low + high) / 2;
      if (textFits(displayedText, middle)) low = middle;
      else high = middle;
    }
    resultText.style.fontSize = `${low}cqw`;
    resultPages = [displayedText];
  }
  showResultPage(Math.min(preferredPage, resultPages.length - 1), performance.now());
}

function resultMessage() {
  return typeof state.text === 'string' ? state.text.trim().replace(/\s+/gu, ' ') : '';
}

function revealResult() {
  lottery = null;
  stage.dataset.reels = 'settled';
  stage.dataset.result = 'true';
  const digits = numbered(state.number);
  reels.forEach((reel, index) => setFaces(reel, digits[index]));

  displayedText = resultMessage();
  currentPage = 0;
  if (displayedText) fitResult();
  else {
    resultText.textContent = '';
    resultPage.hidden = true;
    resultPages = [];
    pageDeadline = Infinity;
  }
  const sector = state.sector === null ? '' : `Сектор ${state.sector}. `;
  announcement.textContent = `${sector}Номер ${state.number}. ${displayedText}`;
}

function consumeState(packet) {
  if (!packet || typeof packet !== 'object' || !MODES.has(packet.mode)) return;
  const previous = state;
  const validSector = Number.isInteger(packet.sector) && packet.sector >= 1 && packet.sector <= SECTOR_COUNT;
  state = {
    ...packet,
    voice: Boolean(packet.voice || packet.testAudio),
    visualizer: packet.visualizer === 'orb' ? 'orb' : 'spectrum',
    sector: validSector ? packet.sector : null,
    orientation: packet.orientation === -90 || packet.orientation === 90 ? packet.orientation : 0,
    aspect: packet.aspect === '3:5' ? '3:5' : '9:16',
    backgroundBrightness: Number.isInteger(packet.backgroundBrightness)
      && packet.backgroundBrightness >= 0 && packet.backgroundBrightness <= 100
      ? packet.backgroundBrightness : DEFAULT_BACKGROUND_BRIGHTNESS,
  };
  if (!state.voice) {
    latestAudio = quiet;
    audioAt = -Infinity;
  }
  const focused = state.sector !== null && (state.mode === 'drawing' || state.mode === 'result');
  if (focused) {
    const first = (state.sector - 1) * NUMBERS_PER_SECTOR + 1;
    sectorName.textContent = `Сектор ${state.sector} `;
    sectorRange.textContent = `${first}–${first + NUMBERS_PER_SECTOR - 1}`;
  }
  updateSectorLabel(Date.now());
  stage.dataset.mode = state.mode;
  const hasResult = state.mode === 'result'
    && Number.isInteger(state.number) && state.number >= 1 && state.number <= MAX_NUMBER;
  const sameDraw = lottery !== null && lottery.drawId === state.drawId && lottery.sector === state.sector
    && lottery.startedAt === state.drawStartedAt;
  if (state.mode === 'drawing') {
    if (!sameDraw || lottery.brakes) startDraw(performance.now());
  } else if (hasResult) {
    const selectionInProgress = videoDisplay && Number.isFinite(state.drawStartedAt)
      && Date.now() < state.drawStartedAt + SELECTION_MS;
    if ((sameDraw || selectionInProgress) && !reducedMotion.matches && !document.hidden) {
      if (!sameDraw) startDraw(performance.now());
      if (!lottery.brakes) {
        lottery.resultQueued = true;
        updateDraw(performance.now());
      }
    } else if (stage.dataset.result !== 'true' || previous.drawId !== state.drawId
      || previous.number !== state.number || previous.sector !== state.sector || displayedText !== resultMessage()) {
      revealResult();
    }
  } else {
    lottery = null;
    stage.dataset.reels = 'idle';
    stage.dataset.result = 'false';
    announcement.textContent = '';
    pageDeadline = Infinity;
  }

  if (previous.orientation !== state.orientation || previous.aspect !== state.aspect) resize();
}

function consumeAudio(packet) {
  if (!state.voice || !Array.isArray(packet?.frequency)) return;
  latestAudio = {
    active: true,
    frequency: Uint8Array.from(packet.frequency),
    sampleRate: packet.sampleRate || quiet.sampleRate,
    level: Math.min(1, Math.max(0, packet.level || 0)),
  };
  audioAt = performance.now();
}

function audioFor(time) {
  const age = time - audioAt;
  if (!state.voice || age >= ACTIVE_AUDIO_MS + AUDIO_RELEASE_MS) return quiet;
  if (age <= ACTIVE_AUDIO_MS) return latestAudio;

  const scale = 1 - (age - ACTIVE_AUDIO_MS) / AUDIO_RELEASE_MS;
  released.active = true;
  released.level = latestAudio.level * scale;
  released.sampleRate = latestAudio.sampleRate;
  if (released.frequency.length !== latestAudio.frequency.length) {
    released.frequency = new Uint8Array(latestAudio.frequency.length);
  }
  for (let index = 0; index < released.frequency.length; index += 1) {
    released.frequency[index] = latestAudio.frequency[index] * scale;
  }
  return released;
}

function render(time) {
  updateDraw(time);
  updateSectorLabel(Date.now());
  if (stage.dataset.result === 'true' && time >= pageDeadline && resultPages.length) {
    showResultPage((currentPage + 1) % resultPages.length, time);
  }
  scene.draw(state, audioFor(time), time / 1000);
  requestAnimationFrame(render);
}

function subscribe(stream, type, consume) {
  stream.addEventListener(type, (event) => {
    try { consume(JSON.parse(event.data)); } catch (error) {
      console.warn('Некорректное обновление сцены.', error);
    }
  });
}

const stream = new EventSource('/api/event/stream');
subscribe(stream, 'state', consumeState);
subscribe(stream, 'audio', consumeAudio);

if (!preview) {
  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      // The stage still fills the viewport when the browser restricts fullscreen.
    }
  }

  window.addEventListener('keydown', (event) => {
    if (event.code === 'KeyF' && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      void toggleFullscreen();
    }
  });
  window.addEventListener('dblclick', () => void toggleFullscreen());

  let pointerTimer;
  function showPointer() {
    document.body.classList.remove('hide-pointer');
    clearTimeout(pointerTimer);
    pointerTimer = setTimeout(() => document.body.classList.add('hide-pointer'), 1700);
  }
  window.addEventListener('pointermove', showPointer);
  showPointer();
}

window.addEventListener('resize', resize);
document.addEventListener('visibilitychange', () => {
  if (document.hidden && lottery?.resultQueued) revealResult();
});
stage.style.setProperty('--ornament-scan-duration', `${ORNAMENT_SCAN_MS}ms`);
resize();
requestAnimationFrame(render);
