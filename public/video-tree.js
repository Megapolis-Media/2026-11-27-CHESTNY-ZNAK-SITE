import { drawSpaceScan } from './tree-scene.js';
import { createVoxelAudio } from './voxel-audio.js';

const sectorPositions = [.28, .375, .48, .59, .70];
const standbyLeadMs = 34;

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
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const idle = [addVideo(stage, 'calm'), addVideo(stage, 'calm')];
  const dance = addVideo(stage, 'dance');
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
  let scan = 0;
  let focus = 0;
  let focusedSector;
  let scanStartedAt;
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
    const motionEnabled = !motion.matches;
    const danceQueued = motionEnabled && state.mode === 'dance';
    const inDance = danceQueued && now >= state.danceStartedAt && now < state.danceEndsAt;
    const finishedDance = state.mode === 'dance' && now >= state.danceEndsAt;
    const epoch = finishedDance ? state.danceEndsAt : state.videoIdleStartedAt;
    const idleStart = Number.isFinite(epoch) ? epoch : openedAt;
    const loopMs = (idle[0].duration || 3) * 1000;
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
        video.playbackRate = motionEnabled ? 1 + Math.max(-.06, Math.min(.06, drift * .52)) : 1;
        phaseCheck = time + .45;
      }
      if (visible !== video) {
        video.dataset.visible = 'true';
        visible.dataset.visible = 'false';
        resetVideo(visible);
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
    const follow = motion.matches ? 1 : 1 - Math.exp(-elapsed * 10);
    context.clearRect(0, 0, width, height);

    const hasFocus = Number.isInteger(state.sector) && ['drawing', 'result'].includes(state.mode);
    if (hasFocus) focusedSector = state.sector;
    focus += (Number(hasFocus) - focus) * follow;
    if (focus > .003) {
      const center = sectorPositions[focusedSector - 1];
      const shade = context.createLinearGradient(0, 0, 0, height);
      const dim = `rgba(18, 12, 4, ${.33 * focus})`;
      shade.addColorStop(0, dim);
      shade.addColorStop(center - .066, dim);
      shade.addColorStop(center - .046, 'transparent');
      shade.addColorStop(center + .048, 'transparent');
      shade.addColorStop(center + .068, dim);
      shade.addColorStop(1, dim);
      context.fillStyle = shade;
      context.fillRect(0, 0, width, height);
    }

    if (state.mode === 'scan') scanStartedAt = state.scanStartedAt;
    scan += (Number(state.mode === 'scan') - scan) * follow;
    voice.draw(context, width, height, state, audio, time, elapsed, motion.matches);
    if (scan > .003) {
      const scanAge = Number.isFinite(scanStartedAt) ? Math.max(0, Date.now() - scanStartedAt) / 1000 : 0;
      drawSpaceScan(context, width, height, scanAge, scan, motion.matches);
    }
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
