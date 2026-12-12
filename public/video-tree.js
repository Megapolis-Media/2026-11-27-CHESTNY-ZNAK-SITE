import { drawSpaceScan } from './tree-scene.js';
import { createVoxelAudio } from './voxel-audio.js';

const sectorPositions = [.28, .375, .48, .59, .70];

function addVideo(stage, clip) {
  const video = document.createElement('video');
  video.className = 'tree-video';
  video.dataset.clip = clip;
  video.setAttribute('aria-hidden', 'true');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.loop = clip === 'calm';
  if (video.loop) video.poster = '/tree-video-poster.png';
  video.src = `/tree-video-${clip}.mp4`;
  stage.prepend(video);
  return video;
}

export function createVideoTree(stage, canvas) {
  const context = canvas.getContext('2d');
  const voice = createVoxelAudio();
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const clips = { calm: addVideo(stage, 'calm'), dance: addVideo(stage, 'dance') };
  const openedAt = Date.now();
  stage.dataset.videoPhase = 'calm';
  let playing = null;
  let width = 0;
  let height = 0;
  let lastTime;
  let scan = 0;
  let focus = 0;
  let focusedSector;
  let scanStartedAt;
  let phaseCheck = 0;

  function resize() {
    width = Math.max(1, canvas.clientWidth);
    height = Math.max(1, canvas.clientHeight);
    const density = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * density);
    canvas.height = Math.round(height * density);
    context.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
  }

  function showClip(state, time) {
    const now = Date.now();
    const inDance = state.mode === 'dance' && now >= state.danceStartedAt && now < state.danceEndsAt;
    const next = inDance && !motion.matches ? 'dance' : 'calm';
    const video = clips[next];
    if (video.readyState < 2) return;
    const finishedDance = state.mode === 'dance' && now >= state.danceEndsAt;
    const idleStart = finishedDance ? state.danceEndsAt : state.videoIdleStartedAt;
    const start = inDance ? state.danceStartedAt : idleStart;
    const age = Math.max(0, now - (Number.isFinite(start) ? start : openedAt)) / 1000;
    const position = motion.matches ? 0 : next === 'calm' ? age % video.duration : Math.min(age, video.duration);
    const changed = playing !== next;
    const drift = Math.abs(position - video.currentTime);
    if (!video.seeking && drift > (changed ? .04 : .16) && (changed || time >= phaseCheck)) {
      video.currentTime = position;
      phaseCheck = time + 1;
    }
    if (changed) {
      if (playing) clips[playing].pause();
      playing = next;
      if (!motion.matches) void video.play().catch(() => { playing = null; });
    }
    if (!video.seeking) stage.dataset.videoPhase = next;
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
    if (playing) clips[playing].pause();
    playing = null;
  });
  document.addEventListener('visibilitychange', () => { phaseCheck = 0; });

  return { resize, draw };
}
