import { drawSpaceScan } from './tree-scene.js';
import { SELECTION_MS } from './tree-timing.js';

const SCAN_TIER_SECONDS = .56;
const SCAN_LEAD_SECONDS = .32;
const SCAN_RETURN_SECONDS = .72;
const FALLBACK_STAR = [.5, .12];
const clamp = (value) => Math.min(1, Math.max(0, value));
function ease(value) {
  const progress = clamp(value);
  return progress ** 2 * (3 - 2 * progress);
}

export function createTierMotion(context) {
  let artwork;
  const load = fetch('/tree-tiers.json').then((response) => {
    if (!response.ok) throw new Error('Tier layout unavailable');
    return response.json();
  }).then((layout) => {
    const poses = layout.tiers.map((_, index) => {
      const image = new Image();
      image.src = `/tree-tier-${index + 1}.webp`;
      return image;
    });
    const centers = layout.tiers.map(([, top, , bottom]) => (top + bottom) / (2 * layout.height));
    artwork = { ...layout, poses, centers };
    return Promise.all(poses.map((image) => image.decode()));
  });
  void load.catch((error) => console.error('Не удалось загрузить отрисовку ярусов.', error));

  function drawPose(sector, amount, width, height) {
    if (!artwork || amount < .003) return;
    const image = artwork.poses[sector - 1];
    if (!image?.naturalWidth) return;
    const [left, top, right, bottom] = artwork.tiers[sector - 1];
    const cropWidth = right - left;
    const cropHeight = bottom - top;
    const sx = width / artwork.width;
    const sy = height / artwork.height;
    const frame = clamp(amount) * artwork.steps;
    const first = Math.floor(frame);
    const mix = frame - first;

    function paint(step, opacity) {
      context.globalAlpha = opacity;
      context.drawImage(image, 0, (step - 1) * cropHeight, cropWidth, cropHeight,
        left * sx, top * sy, cropWidth * sx, cropHeight * sy);
    }

    context.save();
    if (first > 0) paint(first, 1);
    if (mix > .002) paint(first + 1, mix);
    context.restore();
  }

  function drawScan(age, width, height, reducedMotion) {
    const centers = artwork?.centers ?? [.285, .385, .49, .60, .701];
    const low = centers.at(-1);
    const high = centers[0];
    const ascent = SCAN_LEAD_SECONDS + centers.length * SCAN_TIER_SECONDS;
    const clock = age % (ascent + SCAN_RETURN_SECONDS);
    const slot = (clock - SCAN_LEAD_SECONDS) / SCAN_TIER_SECONDS;
    let position;
    if (reducedMotion) {
      position = .51;
    } else if (clock < SCAN_LEAD_SECONDS) {
      position = .89 + (low + .055 - .89) * ease(clock / SCAN_LEAD_SECONDS);
    } else if (clock < ascent) {
      const index = Math.floor(slot);
      const tier = centers.length - index;
      const within = slot - index;
      const center = centers[tier - 1];
      const start = tier === centers.length ? low + .055 : (center + centers[tier]) / 2;
      const end = tier === 1 ? high - .055 : (center + centers[tier - 2]) / 2;
      position = start + (end - start) * within;
      drawPose(tier, Math.sin(Math.PI * within) ** 2, width, height);
    } else {
      position = high - .055 + (.89 - high + .055) * ease((clock - ascent) / SCAN_RETURN_SECONDS);
    }
    const direction = reducedMotion ? 0 : clock < ascent ? -1 : 1;
    const star = artwork?.star ?? FALLBACK_STAR;
    const glow = reducedMotion ? .7 : ease(age / .18);
    drawBeam(width, height * position, star[0] * width, star[1] * height, glow);
    drawSpaceScan(context, width, height, age, glow, reducedMotion, { position, direction });
  }

  function drawBeam(width, y, x, from, strength) {
    if (Math.abs(y - from) < 1) return;
    const left = width * .18;
    const right = width * .82;
    context.save();
    context.globalAlpha = strength;
    context.globalCompositeOperation = 'screen';
    const light = context.createLinearGradient(0, from, 0, y);
    light.addColorStop(0, '#fff0a46e');
    light.addColorStop(.24, '#ffe26432');
    light.addColorStop(.82, '#ffd84227');
    light.addColorStop(1, '#ffe45543');
    context.beginPath();
    context.moveTo(x, from);
    context.lineTo(left, y);
    context.lineTo(right, y);
    context.closePath();
    context.fillStyle = light;
    context.fill();
    const edge = context.createLinearGradient(0, from, 0, y);
    edge.addColorStop(0, '#fff3b7b0');
    edge.addColorStop(.45, '#ffe07771');
    edge.addColorStop(1, '#fff0a7a3');
    context.beginPath();
    context.moveTo(left, y);
    context.lineTo(x, from);
    context.lineTo(right, y);
    context.strokeStyle = edge;
    context.lineWidth = Math.max(1, width * .0035);
    context.stroke();
    context.restore();
  }

  function drawSelection(sector, age, width, height, reducedMotion) {
    const progress = clamp(age / SELECTION_MS);
    const amount = reducedMotion ? .72 : .54 * ease(progress / .18)
      + .46 * Math.sin(Math.PI * 2 * progress) ** 2;
    drawPose(sector, amount, width, height);
  }

  function drawGlints(phase, width, height) {
    if (!artwork?.glints?.length) return;
    context.save();
    context.globalCompositeOperation = 'screen';
    for (const [index, [x, y, size]] of artwork.glints.entries()) {
      const crest = (.5 + .5 * Math.cos(2 * Math.PI * phase + index * 2.4)) ** 5;
      if (crest < .015) continue;
      const cx = x * width;
      const cy = y * height;
      const radius = Math.max(2, width * size * (1.1 + crest * .4));
      const light = context.createRadialGradient(cx, cy, 0, cx, cy, radius);
      light.addColorStop(0, '#fff3b7');
      light.addColorStop(.38, '#ffc83d49');
      light.addColorStop(1, '#ffc83d00');
      context.globalAlpha = crest * .42;
      context.fillStyle = light;
      context.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
    }
    context.restore();
  }

  return { drawScan, drawSelection, drawGlints };
}
