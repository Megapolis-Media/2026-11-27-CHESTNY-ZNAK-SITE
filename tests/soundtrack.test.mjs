import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSoundtrack } from '../public/soundtrack.js';

const durations = {
  'sound-scan.ogg': 5.414, 'sound-dance.ogg': 5.003,
  'sound-roll-start.wav': 0.3125, 'sound-roll-loop.wav': 0.21875,
  'sound-roll-stop.ogg': 2.102, 'sound-reveal.ogg': 2.256,
  'sound-wish.ogg': 4.359, 'sound-return.wav': 0.5,
};
const calm = { mode: 'calm', drawId: 0, drawStartedAt: null, sector: null };
const drawing = { mode: 'drawing', drawId: 1, drawStartedAt: 100000, sector: 3 };
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 0.00001, `${actual} != ${expected}`);

function harness(t, options = {}) {
  const starts = [];
  const stops = [];
  const statuses = [];
  const requests = [];
  let wall = 100000;
  let audio;
  class Param {
    value = 0;
    cancelScheduledValues() {}
    setTargetAtTime(value) { this.value = value; }
  }
  class Node {
    gain = new Param();
    connect(node) { return node; }
    disconnect() {}
  }
  class Context {
    currentTime = 100;
    state = 'suspended';
    destination = {};
    constructor() { audio = this; }
    async resume() { this.state = 'running'; }
    async close() { this.state = 'closed'; }
    async decodeAudioData(data) { return { name: data.name, duration: durations[data.name] }; }
    createGain() { return new Node(); }
    createDynamicsCompressor() {
      return Object.assign(new Node(), Object.fromEntries(['threshold', 'knee', 'ratio', 'attack', 'release'].map(key => [key, new Param()])));
    }
    createBufferSource() {
      const source = new Node();
      source.start = (when, offset) => starts.push({ name: source.buffer.name, when, offset, source });
      source.stop = (when) => stops.push({ name: source.buffer.name, when, source });
      return source;
    }
  }
  const originalContext = globalThis.AudioContext;
  globalThis.AudioContext = Context;
  t.after(() => {
    if (originalContext) globalThis.AudioContext = originalContext;
    else delete globalThis.AudioContext;
  });
  t.mock.method(globalThis, 'fetch', async url => {
    const name = url.slice(1);
    requests.push(name);
    assert.ok(Object.hasOwn(durations, name));
    return { ok: true, arrayBuffer: async () => ({ name }) };
  });
  const sound = createSoundtrack({ now: () => wall, onStatus: status => statuses.push(status), ...options });
  t.after(() => sound.dispose());
  return { sound, starts, stops, statuses, requests, advance(seconds) { wall += seconds * 1000; audio.currentTime += seconds; } };
}

test('sound needs an explicit enable and calm has no background or voice track', async t => {
  const h = harness(t);
  h.sound.updateState(calm);
  assert.equal(h.requests.length, 0);
  assert.equal(await h.sound.enable(), true);
  assert.equal(h.requests.length, 8);
  assert.equal(h.starts.length, 0);
});

test('scan resumes at the visual phase with a fixed 5.4 second loop', async t => {
  const h = harness(t);
  h.sound.updateState({ ...calm, mode: 'scan', scanStartedAt: 91900 });
  await h.sound.enable();
  const scan = h.starts[0];
  assert.equal(scan.name, 'sound-scan.ogg');
  assert.equal(scan.source.loop, true);
  close(scan.source.loopEnd, 5.4);
  close(scan.offset, 2.7);
  h.sound.updateState({ ...calm, mode: 'scan', scanStartedAt: 91900, backgroundBrightness: 70 });
  assert.equal(h.starts.length, 1);
});

test('early stop preserves selection and the minimum visible roll, then times the reveal', async t => {
  const h = harness(t);
  h.sound.updateState(calm);
  await h.sound.enable();
  h.sound.updateState(drawing);
  close(h.starts[0].when, 101.25);
  close(h.starts[1].when, 101.5625);
  h.advance(0.1);
  h.sound.updateState({ ...drawing, mode: 'result', number: 365 });
  close(h.starts.find(event => event.name === 'sound-roll-stop.ogg').when, 101.45);
  close(h.starts.find(event => event.name === 'sound-reveal.ogg').when, 103.07);
  // The text waits another 640 ms while the number moves upwards inside the ball.
  close(h.starts.find(event => event.name === 'sound-wish.ogg').when, 104.69);
  const loopStop = h.stops.find(event => event.name === 'sound-roll-loop.wav');
  close(loopStop.when, 101.45); // Cancel the future loop before its scheduled start.
});

test('result is announced once and returning to the tree cancels pending cues', async t => {
  const h = harness(t);
  h.sound.updateState(drawing);
  await h.sound.enable();
  h.advance(3);
  const result = { ...drawing, mode: 'result', number: 365 };
  h.sound.updateState(result);
  const count = h.starts.length;
  h.sound.updateState({ ...result, orientation: 90 });
  assert.equal(h.starts.length, count);
  h.sound.updateState({ ...calm, drawId: 1 });
  assert.equal(h.starts.at(-1).name, 'sound-return.wav');
  assert.ok(h.stops.some(event => event.name === 'sound-wish.ogg' && event.when < 105.6));
});

test('mute cancels every queued source and enabling on a result never replays it', async t => {
  const h = harness(t);
  h.sound.updateState(drawing);
  await h.sound.enable();
  h.sound.updateState({ ...drawing, mode: 'result', number: 365 });
  h.sound.disable();
  for (const event of h.starts) assert.ok(h.stops.some(stop => stop.source === event.source));
  const count = h.starts.length;
  await h.sound.enable();
  assert.equal(h.starts.length, count);
  assert.equal(h.requests.length, 8);
});

test('reconnection seeks into the dance rather than starting five seconds again', async t => {
  const h = harness(t);
  h.sound.updateState({ ...calm, mode: 'dance', danceStartedAt: 100000 });
  await h.sound.enable();
  h.sound.setConnected(false);
  h.advance(2);
  h.sound.setConnected(true);
  assert.equal(h.starts.at(-1).name, 'sound-dance.ogg');
  close(h.starts.at(-1).offset, 2);
  h.sound.setConnected(false);
  h.advance(5);
  const count = h.starts.length;
  h.sound.setConnected(true);
  assert.equal(h.starts.length, count);
});

test('cancel during loading leaves sound off even after decoding completes', async t => {
  const h = harness(t);
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  t.mock.method(globalThis, 'fetch', async url => {
    await gate;
    return { ok: true, arrayBuffer: async () => ({ name: url.slice(1) }) };
  });
  h.sound.updateState({ ...calm, mode: 'scan', scanStartedAt: 100000 });
  const pending = h.sound.enable();
  h.sound.disable();
  release();
  assert.equal(await pending, false);
  assert.equal(h.sound.enabled, false);
  assert.equal(h.starts.length, 0);
});

test('reduced motion does not wait through the disabled visual transitions', async t => {
  const h = harness(t, { reducedMotion: () => true });
  h.sound.updateState(drawing);
  await h.sound.enable();
  h.sound.updateState({ ...drawing, mode: 'result', number: 365 });
  for (const event of h.starts.filter(event => event.name.endsWith('.ogg'))) close(event.when, 100);
});
