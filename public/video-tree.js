import { createVoxelAudio } from './voxel-audio.js';
import { createTierMotion } from './tree-tier-motion.js';
import { VIDEO_LOOP_MS } from './tree-timing.js';

const standbyLeadMs = 25;
const videoAspect = 9 / 16;

function addVideo(stage, clip) {
  const video = document.createElement('video');
  video.className = 'tree-video';
  video.dataset.clip = clip;
  video.setAttribute('aria-hidden', 'true');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  if (clip === 'calm') video.poster = '/tree-video-poster.png';
  video.src = `/tree-video-${clip}.mp4`;
  stage.prepend(video);
  return video;
}

export function createVideoTree(stage, canvas) {
  const context = canvas.getContext('2d');
  const voice = createVoxelAudio();
  const tiers = createTierMotion(context);
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const idle = [addVideo(stage, 'calm'), addVideo(stage, 'calm')];
  const dance = addVideo(stage, 'dance');
  const plate = document.createElement('img');
  plate.className = 'tree-video';
  plate.alt = '';
  plate.src = '/tree-video-poster.png';
  stage.prepend(plate);
  const openedAt = Date.now();
  idle[0].dataset.visible = 'true';
  stage.dataset.videoPhase = 'calm';
  let visible = idle[0];
  let playing = null;
  let primed = null;
  let activeStart = NaN;
  let width = 0;
  let height = 0;
  let lastTime;
  let phaseCheck = 0;
  let resync = false;

  function resize() {
    width = Math.max(1, canvas.clientWidth);
    height = Math.max(1, canvas.clientHeight);
    const density = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * density);
    canvas.height = Math.round(height * density);
    context.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
  }

  function resetVideo(video) {
    video.pause();
    video.playbackRate = 1;
    if (video.currentTime > .005) video.currentTime = 0;
  }

  function prime(video) {
    if (video === primed || video.readyState < 2 || video.seeking) return;
    if (primed) resetVideo(primed);
    primed = video;
    void video.play().catch(() => { if (primed === video) primed = null; });
  }

  function showClip(state, time) {
    const now = Date.now();
    const holdCue = Number.isFinite(state.videoIdleStartedAt)
      ? state.videoHoldStartedAt
      : state.mode === 'scan' ? state.scanStartedAt : state.drawStartedAt;
    const held = Number.isFinite(holdCue) && now >= holdCue;
    if (held && plate.complete && plate.naturalWidth) {
      if (visible !== plate) {
        resetVideo(visible);
        if (primed) resetVideo(primed);
        playing = primed = null;
        visible.dataset.visible = 'false';
        plate.dataset.visible = 'true';
        visible = plate;
      }
      const phase = state.mode === 'scan' ? 'scan' : 'sector';
      if (stage.dataset.videoPhase !== phase) stage.dataset.videoPhase = phase;
      return;
    }
    const motionEnabled = !motion.matches;
    const danceQueued = motionEnabled && state.mode === 'dance';
    const inDance = danceQueued && now >= state.danceStartedAt && now < state.danceEndsAt;
    const finishedDance = state.mode === 'dance' && now >= state.danceEndsAt;
    const epoch = finishedDance ? state.danceEndsAt : state.videoIdleStartedAt;
    const idleStart = Number.isFinite(epoch) ? epoch : openedAt;
    const loopMs = Number.isFinite(idle[0].duration) ? idle[0].duration * 1000 : VIDEO_LOOP_MS;
    const cycle = motionEnabled ? Math.floor(Math.max(0, now - idleStart) / loopMs) : 0;
    const video = inDance ? dance : idle[cycle % idle.length];
    if (video.readyState < 2 || !Number.isFinite(video.duration)) return;
    const start = inDance ? state.danceStartedAt : idleStart + cycle * loopMs;
    const position = motionEnabled ? Math.max(0, now - start) / 1000 : 0;
    const changed = playing !== video;
    const drift = position - video.currentTime;
    if ((changed || start !== activeStart || resync) && !video.seeking) {
      if (Math.abs(drift) > (playing && motionEnabled ? .12 : .005)) video.currentTime = position;
      activeStart = start;
      resync = false;
      phaseCheck = 0;
    }
    if (changed) {
      if (primed && primed !== video) resetVideo(primed);
      primed = null;
      playing = video;
      if (motionEnabled && video.paused) void video.play().catch(() => { if (playing === video) playing = null; });
    }
    if (!video.seeking) {
      if (time >= phaseCheck) {
        video.playbackRate = motionEnabled ? 1 + Math.max(-.12, Math.min(.12, drift * 1.1)) : 1;
        phaseCheck = time + .18;
      }
      if (visible !== video) {
        video.dataset.visible = 'true';
        visible.dataset.visible = 'false';
        if (visible !== plate) resetVideo(visible);
        visible = video;
      }
      stage.dataset.videoPhase = inDance ? 'dance' : 'calm';
    }

    if (!motionEnabled) return;
    const idleBoundary = start + loopMs;
    const danceAtBoundary = danceQueued && !finishedDance && state.danceStartedAt <= idleBoundary;
    const nextStart = inDance ? state.danceEndsAt : danceAtBoundary ? state.danceStartedAt : idleBoundary;
    const next = inDance ? idle[0] : danceAtBoundary ? dance : idle[(cycle + 1) % idle.length];
    // Let the next player start decoding before the active player reaches its final frame.
    if (next !== visible && nextStart > now && nextStart - now <= standbyLeadMs) prime(next);
  }

  function draw(state, audio, time) {
    showClip(state, time);
    const elapsed = lastTime === undefined ? 1 / 60 : Math.min(time - lastTime, .1);
    lastTime = time;
    context.clearRect(0, 0, width, height);

    const imageWidth = Math.min(width, height * videoAspect);
    const imageHeight = imageWidth / videoAspect;
    const now = Date.now();
    const reduced = motion.matches;
    context.save();
    context.translate((width - imageWidth) / 2, (height - imageHeight) / 2);
    if (visible === plate) {
      if (state.mode === 'scan') {
        tiers.drawScan(Math.max(0, now - state.scanStartedAt) / 1000, imageWidth, imageHeight, reduced);
      } else if (Number.isInteger(state.sector) && now >= state.drawStartedAt) {
        tiers.drawSelection(state.sector, now - state.drawStartedAt, imageWidth, imageHeight, reduced);
      }
    }
    if (!reduced) {
      const phase = (now % VIDEO_LOOP_MS) / VIDEO_LOOP_MS;
      tiers.drawGlints(phase, imageWidth, imageHeight);
    }
    context.restore();
    voice.draw(context, width, height, state, audio, time, elapsed, reduced);
  }

  motion.addEventListener('change', () => {
    if (playing) playing.pause();
    if (primed) resetVideo(primed);
    primed = null;
    playing = null;
  });
  document.addEventListener('visibilitychange', () => { resync = !document.hidden; });

  return { resize, draw };
}
