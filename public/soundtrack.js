import {
  SELECTION_MS, EARLY_STOP_ROLL_MS, BRAKE_TIMES, BRAKE_SETTLE_MS, ORNAMENT_SCAN_MS,
  SPACE_SCAN_PERIOD, RESULT_TEXT_DELAY_MS,
} from './scene-timing.js';

const assets = {
  scan: 'sound-scan.ogg', dance: 'sound-dance.ogg',
  rollStart: 'sound-roll-start.wav', rollLoop: 'sound-roll-loop.wav',
  rollStop: 'sound-roll-stop.ogg', reveal: 'sound-reveal.ogg',
  wish: 'sound-wish.ogg', return: 'sound-return.wav',
};
const clamp = (value) => Math.min(1, Math.max(0, value));
const sameDraw = (a, b) => a?.drawId === b?.drawId
  && a?.drawStartedAt === b?.drawStartedAt && a?.sector === b?.sector;

// Only the moderator creates an audio output. Display windows and previews stay silent.
export function createSoundtrack({ onStatus = () => {}, reducedMotion = () => false, now = Date.now } = {}) {
  let context;
  let master;
  let state;
  let connected = true;
  let enabled = false;
  let loading = false;
  let generation = 0;
  let volume = 0.7;
  let loadPromise;
  const buffers = new Map();
  const voices = new Set();
  const notify = (error = '') => onStatus({ enabled, loading, error });

  function stopVoice(voice, when, fade = 0.04) {
    const time = Math.max(context.currentTime, when);
    voice.gain.gain.cancelScheduledValues(time);
    voice.gain.gain.setTargetAtTime(0, time, 0.008);
    try { voice.source.stop(time < voice.start ? time : time + fade); } catch { /* Already ended. */ }
  }

  function stop(group, when = context?.currentTime ?? 0) {
    for (const voice of voices) {
      if (!group || voice.group === group) stopVoice(voice, when);
    }
  }

  function play(name, when = context.currentTime, { offset = 0, loop = false, loopEnd, group = 'scene', gain = 1 } = {}) {
    const buffer = buffers.get(name);
    if (!enabled || !connected || !buffer || offset >= buffer.duration) return;
    const source = context.createBufferSource();
    const level = context.createGain();
    source.buffer = buffer;
    source.loop = loop;
    if (loopEnd !== undefined) source.loopEnd = loopEnd;
    level.gain.value = gain;
    source.connect(level).connect(master);
    const voice = { source, gain: level, start: when, group };
    voices.add(voice);
    source.onended = () => {
      voices.delete(voice);
      source.disconnect();
      level.disconnect();
    };
    source.start(when, Math.max(0, offset));
  }

  function elapsed(stamp) {
    return Number.isFinite(stamp) ? Math.max(0, (now() - stamp) / 1000) : 0;
  }

  function startRoll() {
    const relative = elapsed(state.drawStartedAt) - (reducedMotion() ? 0 : SELECTION_MS / 1000);
    const start = context.currentTime + Math.max(0, -relative);
    const intro = buffers.get('rollStart').duration;
    if (relative < intro) {
      const offset = Math.max(0, relative);
      play('rollStart', start, { offset, group: 'roll' });
      play('rollLoop', start + intro - offset, { loop: true, group: 'roll' });
    } else {
      play('rollLoop', start, {
        loop: true, group: 'roll', offset: (relative - intro) % buffers.get('rollLoop').duration,
      });
    }
  }

  function finishRoll() {
    const minimum = reducedMotion() ? 0 : (SELECTION_MS + EARLY_STOP_ROLL_MS) / 1000;
    const brakeAt = context.currentTime + Math.max(0, minimum - elapsed(state.drawStartedAt));
    stop('roll', brakeAt);
    play('rollStop', brakeAt, { group: 'result' });
    const revealAt = brakeAt + (reducedMotion() ? 0 : (BRAKE_TIMES.at(-1) + BRAKE_SETTLE_MS) / 1000);
    play('reveal', revealAt, { group: 'result', gain: 0.85 });
    const wishAt = revealAt + (reducedMotion() ? 0 : (ORNAMENT_SCAN_MS + RESULT_TEXT_DELAY_MS) / 1000);
    play('wish', wishAt, { group: 'result' });
  }

  function resumeScene() {
    if (!enabled || !connected || !state) return;
    if (state.mode === 'scan') {
      play('scan', context.currentTime, { loop: true, loopEnd: SPACE_SCAN_PERIOD, offset: elapsed(state.scanStartedAt) % SPACE_SCAN_PERIOD });
    } else if (state.mode === 'dance') {
      play('dance', context.currentTime, { offset: elapsed(state.danceStartedAt) });
    } else if (state.mode === 'drawing') {
      startRoll();
    }
    // Reconnecting or enabling sound on an existing result must not announce it again.
  }

  function updateState(next) {
    const previous = state;
    state = next;
    if (!enabled || !connected) return;
    const unchanged = previous?.mode === next.mode && sameDraw(previous, next)
      && previous?.scanStartedAt === next.scanStartedAt && previous?.danceStartedAt === next.danceStartedAt;
    if (unchanged) return;
    if (next.mode === 'result' && previous?.mode === 'drawing' && sameDraw(previous, next)) {
      finishRoll();
    } else {
      stop();
      if (next.mode === 'calm' && previous?.mode === 'result') play('return', context.currentTime, { group: 'cue', gain: 0.7 });
      resumeScene();
    }
  }

  async function load() {
    loadPromise ??= Promise.all(Object.entries(assets).map(async ([name, file]) => {
      if (buffers.has(name)) return;
      const response = await fetch(`/${file}`);
      if (!response.ok) throw new Error(`Audio asset unavailable: ${file} (${response.status})`);
      buffers.set(name, await context.decodeAudioData(await response.arrayBuffer()));
    })).catch((error) => { loadPromise = undefined; throw error; });
    await loadPromise;
  }

  async function enable() {
    const request = ++generation;
    loading = true;
    notify();
    try {
      if (!context) {
        context = new AudioContext({ latencyHint: 'interactive' });
        master = context.createGain();
        master.gain.value = volume;
        const limiter = context.createDynamicsCompressor();
        limiter.threshold.value = -3;
        limiter.knee.value = 4;
        limiter.ratio.value = 12;
        limiter.attack.value = 0.003;
        limiter.release.value = 0.18;
        master.connect(limiter).connect(context.destination);
      }
      // Resume directly inside the user's click, before fetching or decoding files.
      await context.resume();
      await load();
      if (request !== generation) return false;
      if (context.state !== 'running') throw new Error('Audio output did not resume.');
      enabled = true;
      loading = false;
      resumeScene();
      notify();
      return true;
    } catch (error) {
      if (request !== generation) return false;
      enabled = loading = false;
      stop();
      notify('Не удалось включить звук. Повторите попытку и проверьте аудиовыход компьютера.');
      console.error('Wish Tree soundtrack:', error);
      return false;
    }
  }

  function disable() {
    generation++;
    enabled = loading = false;
    stop();
    notify();
  }

  function setVolume(value) {
    if (!Number.isFinite(value)) return;
    volume = clamp(value);
    master?.gain.setTargetAtTime(volume, context.currentTime, 0.02);
  }

  function setConnected(value) {
    if (connected === value) return;
    connected = value;
    if (value) resumeScene();
    else stop();
  }

  function test() {
    if (!enabled || !connected) return;
    stop('test');
    play('reveal', context.currentTime, { group: 'test', gain: 0.7 });
  }

  function dispose() {
    disable();
    void context?.close();
  }

  return { enable, disable, updateState, setVolume, setConnected, test, dispose,
    get enabled() { return enabled; }, get loading() { return loading; } };
}
