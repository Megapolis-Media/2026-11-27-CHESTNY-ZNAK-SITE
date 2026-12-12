import { createVoxelAudio } from './voxel-audio.js';
import {
  createVoxelProjection, createVoxelTree, VOXEL_ACCENT_COUNT, VOXEL_ACCENTS_PER_SHELF,
  TREE_SCALE_Y, VOXEL_FRAME_RATE, VOXEL_SHELVES,
} from './voxel-tree.js';

const WIDTH = 720;
const HEIGHT = 1280;
const CENTER = WIDTH / 2;
const TREE_OFFSET_Y = 28;
const DEFAULT_BACKGROUND = 54;
const SNOW_TOP = 877;
const TAU = Math.PI * 2;
const fixedProjection = createVoxelProjection();
const FLOOR = fixedProjection(0, 0, 0).y;
const GLOW_TONES = [
  [60, '#ffc60009'], [46, '#ffc80012'], [34, '#ffcc0021'], [26, '#ffd40032'],
  [18, '#ffda004d'], [12, '#ffe10070'], [7.6, '#ffea11ad'], [4.1, '#fff331'], [1.6, '#ffffdc'],
];
const clamp = (value, min = 0, max = 1) => Math.min(max, Math.max(min, value));
const sway = (phase) => Math.sin(TAU * phase);
const cycle = (phase) => .5 - .5 * Math.cos(TAU * phase);
const CROWN_Y = 967;
const SPACE_SCAN_PERIOD = 5.4;
const danceWeights = [
  [0, 0],
  [.09, -.93], [.153, -.31], [.225, -1],
  [.351, .92], [.412, .32], [.479, 1],
  [.614, -.96], [.746, .93], [.872, -.92],
  [1, 0],
];

const cubeMoves = Array.from({ length: VOXEL_ACCENT_COUNT }, (_, index) => {
  const tier = Math.floor(index / VOXEL_ACCENTS_PER_SHELF);
  const row = index % VOXEL_ACCENTS_PER_SHELF;
  const along = row / (VOXEL_ACCENTS_PER_SHELF - 1);
  const side = along < .5 ? -1 : 1;
  const variation = (index * 17 % 23) / 22;
  return {
    side, variation,
    turn: row % 2 ? -side : side,
    height: 34 + variation * 28,
    delay: tier * .127 + along * .154 + (row % 2) * .087,
  };
});

function ease(value) {
  const phase = clamp(value);
  return phase * phase * (3 - 2 * phase);
}

function danceWeight(progress) {
  for (let index = 1; index < danceWeights.length; index++) {
    const [end, target] = danceWeights[index];
    if (progress <= end) {
      const [start, origin] = danceWeights[index - 1];
      return origin + (target - origin) * ease((progress - start) / (end - start));
    }
  }
  return 0;
}

function danceFrame(phase, boost, progress) {
  const weight = danceWeight(progress);
  const accent = weight ** 2;
  const level = boost * (.43 + accent * .57);
  const tint = cycle(phase * 2 + .08);
  const crownSway = 3.2 * (1 - boost) * sway(phase * 2) + 84 * boost * weight;
  const trunkSway = 13 * boost * (danceWeight(progress - .028) - weight);
  const cubeAmplitude = .09 + .91 * boost;
  const star = .08 * cycle(phase * 4 + .07) + boost * (.11 + accent * .81);
  const floorWaves = Array.from({ length: 3 }, (_, index) => {
    const travel = (phase + index / 3) % 1;
    return {
      radius: 61 + 283 * ease(travel),
      strength: cycle(travel) * (.11 + boost * (.63 + accent * .26)),
    };
  });
  const shelves = VOXEL_SHELVES.map((_, index) => {
    const liftPhase = phase * 2 - index * .14;
    const step = danceWeight(progress - (.017 + (VOXEL_SHELVES.length - 1 - index) * .006));
    const lift = boost * step ** 2;
    return {
      y: cycle(liftPhase) * 1.9 + lift * (5.5 + index * 1.8),
      yaw: sway(liftPhase + .09) * .028 + step * boost * .14,
      glow: lift * .81,
    };
  });

  function poseCube(_worldY, _x, _z, index, out) {
    const move = cubeMoves[index];
    const hopPhase = phase * 3 - move.delay;
    const rise = cycle(hopPhase) ** 1.5;
    const reply = sway(phase * 2 - move.delay + .25);
    out.y = cubeAmplitude * rise * (move.height + reply * 9);
    out.x = cubeAmplitude * move.side * (rise * 16 + reply * 7);
    out.z = cubeAmplitude * (rise * (10 + move.variation * 12) + reply * 5);
    out.yaw = cubeAmplitude * move.turn * (sway(hopPhase - .11) * .34 + rise * reply * (1.10 + move.variation * .36));
    out.pitch = cubeAmplitude * move.side * rise * (.42 + reply * .25);
    out.roll = cubeAmplitude * move.turn * rise * (.39 - reply * .36);
    out.glow = boost * rise;
  }

  function shine(worldY) {
    const wave = cycle(phase * 3 - worldY / 1150);
    const crown = star * clamp((worldY - 825) / 140) * .67;
    return clamp(level * (.41 + wave * .43) + crown);
  }

  function poseShelf(index, _worldY, out) {
    const shelf = shelves[index];
    out.y = shelf.y;
    out.yaw = shelf.yaw;
    out.glow = shelf.glow;
  }

  function bendAt(worldY, out) {
    const height = worldY / CROWN_Y;
    const arc = Math.sin(Math.PI * height);
    const slope = (2 * crownSway * height + Math.PI * trunkSway * sway(height)) / CROWN_Y;
    out.x = crownSway * height ** 2 + trunkSway * arc ** 2;
    out.cosine = 1 / Math.hypot(1, slope);
    out.sine = -slope * out.cosine;
  }

  return { poseCube, poseShelf, bendAt, shelves, shine, level, tint, star, floorWaves, weight };
}

const orbitGuides = [...VOXEL_SHELVES, { y: 904, radius: 28 }];
const orbit = Array.from({ length: 391 }, (_, index) => {
  const fraction = index / 390;
  const y = 854 - fraction * 727;
  const upper = orbitGuides.findIndex((guide) => guide.y > y);
  const a = orbitGuides[Math.max(0, upper - 1)];
  const b = orbitGuides[upper];
  const weight = clamp((y - a.y) / (b.y - a.y));
  const radius = a.radius + (b.radius - a.radius) * weight + 31 + fraction * 10;
  const phase = .88 + fraction * TAU * 4.72;
  return { x: Math.cos(phase) * radius, y, z: Math.sin(phase) * radius, radius, phase };
});
const orbitTicks = orbit.filter((_, index) => index % 2 === 0).map(({ y, radius, phase }, index) => {
  const distance = radius + 24 + index * .045;
  const turn = phase + 1.42;
  return { x: Math.cos(turn) * distance, y: y + 8, z: Math.sin(turn) * distance };
});

function randomSequence(seed) {
  let value = seed;
  return () => {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
    return value / 4294967296;
  };
}

function glow(context, x, y, radius, color, alpha) {
  const gradient = context.createRadialGradient(x, y, 0, x, y, radius);
  gradient.addColorStop(0, 'rgba(' + color + ',' + alpha + ')');
  gradient.addColorStop(0.35, 'rgba(' + color + ',' + alpha * 0.28 + ')');
  gradient.addColorStop(1, 'rgba(' + color + ',0)');
  context.fillStyle = gradient;
  context.fillRect(x - radius, y - radius, radius * 2, radius * 2);
}

function layer(width, height, density, paint) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * density));
  canvas.height = Math.max(1, Math.round(height * density));
  const context = canvas.getContext('2d');
  context.scale(canvas.width / width, canvas.height / height);
  paint(context);
  return canvas;
}

function makeHalo(color) {
  return layer(192, 192, 1, (context) => glow(context, 96, 96, 96, color, 1));
}

function paintBackdrop(context, width, height, bright) {
  const base = context.createLinearGradient(0, 0, width * 0.18, height);
  base.addColorStop(0, bright ? '#9d9da0' : '#303033');
  base.addColorStop(.55, bright ? '#97979a' : '#2c2d30');
  base.addColorStop(1, bright ? '#85868a' : '#1f2022');
  context.fillStyle = base;
  context.fillRect(0, 0, width, height);
  glow(context, width * .49, height * .34, Math.max(1, height * .58), '222,221,216', bright ? .13 : .055);

  const vignette = context.createRadialGradient(
    width * .5, height * .47, height * .17, width * .5, height * .47, height * .65,
  );
  vignette.addColorStop(0, '#12121600');
  vignette.addColorStop(.69, '#12121608');
  vignette.addColorStop(1, '#12121634');
  context.fillStyle = vignette;
  context.fillRect(0, 0, width, height);
}

function makeSnow(sparkles) {
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT - SNOW_TOP;
  const surface = canvas.getContext('2d');
  const image = surface.createImageData(canvas.width, canvas.height);
  const random = randomSequence(89650);
  const hash = (x, y) => {
    const word = Math.imul(x ^ 4921, 374761393) + Math.imul(y ^ 853, 668265263);
    return (Math.imul(word ^ (word >>> 13), 1274126177) >>> 0) / 4294967296;
  };
  function noise(x, y) {
    const column = Math.floor(x);
    const row = Math.floor(y);
    const u = ease(x - column);
    const v = ease(y - row);
    const a = hash(column, row);
    const b = hash(column, row + 1);
    return (a + (hash(column + 1, row) - a) * u) * (1 - v)
      + (b + (hash(column + 1, row + 1) - b) * u) * v;
  }
  function relief(x, y) {
    const bank = noise(x * .010, y * .026);
    const roll = Math.sin(y * .056 + bank * 4.1 + Math.sin(x * .017) * .86);
    return 17 * bank + 13 * roll + 6 * noise(x * .038 + 19, y * .074) + 2.8 * noise(x * .110, y * .173);
  }
  for (let x = 0; x < canvas.width; x++) {
    const horizon = 26 + 19 * noise(x * .011, 2.6) + 13 * noise(x * .027, 9.3)
      + 7 * noise(x * .068, 19.7);
    for (let y = Math.floor(horizon); y < canvas.height; y++) {
      const slope = relief(x - 1, y - 2) - relief(x + 1, y + 2);
      const medium = noise(x * .043 + 31, y * .087) - .5;
      const grain = random();
      const depth = y / canvas.height;
      const tone = 218 + clamp(slope, -9, 9) * 3.18 + medium * 28 + (grain - .48) * 20 - depth * 12;
      const glint = grain > .969 ? 11 : 0;
      const offset = (y * canvas.width + x) * 4;
      image.data[offset] = tone - 3 + glint;
      image.data[offset + 1] = tone - 1 + glint;
      image.data[offset + 2] = tone + 6 + glint;
      image.data[offset + 3] = 255 * clamp((y + 1 - horizon) * .72);
    }
  }
  surface.putImageData(image, 0, 0);

  const projected = {};
  for (let i = 0; i < 260; i++) {
    const angle = random() * TAU;
    const radius = 98 + Math.sqrt(random()) * 250;
    fixedProjection(Math.cos(angle) * radius, 6 + random() * 10, Math.sin(angle) * radius, projected);
    const size = (.7 + random() ** 3 * 2.8) * projected.scale;
    sparkles.push({ x: projected.x, y: projected.y, radius, phase: angle / TAU, size });
  }
  return canvas;
}

const ambient = (() => {
  const random = randomSequence(724);
  return Array.from({ length: 67 }, () => ({
    x: 29 + random() * (WIDTH - 58),
    y: 76 + random() * 907,
    size: 2 + random() ** 3 * 8,
    phase: random() * TAU,
    drift: random() * 4 + 2,
    gold: random() > .22,
  }));
})();
const ambientGlints = [
  [205, 282, 14], [453, 300, 11], [162, 433, 17], [531, 495, 14],
  [104, 642, 12], [596, 685, 18], [158, 802, 12], [557, 839, 10],
];

function drawMotes(context, time, energy, danceLevel) {
  context.save();
  for (const mote of ambient) {
    const shimmer = (1 + Math.cos(mote.phase + time * .81)) / 2;
    const drift = mote.drift * (1 + danceLevel * 1.15);
    const x = mote.x + Math.sin(time * .33 + mote.phase) * drift;
    const y = mote.y + Math.cos(time * .46 + mote.phase) * drift;
    context.globalAlpha = .14 + shimmer * (mote.gold ? .49 + energy * .29 : .25);
    context.fillStyle = mote.gold ? '#ffe925' : '#f1f3f6';
    if (mote.gold && mote.size > 6) {
      glow(context, x + mote.size / 2, y + mote.size / 2, mote.size * 2.2, '255,210,0', .86);
      context.fillStyle = '#fff53c';
    }
    context.fillRect(Math.floor(x), Math.floor(y), mote.size, mote.size);
  }
  for (const [index, [x, y, radius]] of ambientGlints.entries()) {
    const shimmer = cycle(time * .63 + index * .27);
    const scale = radius * (.66 + shimmer * .41 + danceLevel * .20);
    context.globalAlpha = .46 + shimmer * .39 + energy * .13;
    glow(context, x, y, scale * 1.65, '255,218,0', .77);
    context.fillStyle = '#fffbd0';
    context.beginPath();
    context.moveTo(x, y - scale);
    context.lineTo(x + scale * .105, y - scale * .105);
    context.lineTo(x + scale, y);
    context.lineTo(x + scale * .105, y + scale * .105);
    context.lineTo(x, y + scale);
    context.lineTo(x - scale * .105, y + scale * .105);
    context.lineTo(x - scale, y);
    context.lineTo(x - scale * .105, y - scale * .105);
    context.closePath();
    context.fill();
  }
  context.restore();
}

function floorPath(radius, lift = 4) {
  const outline = new Path2D();
  const point = {};
  for (let i = 0; i <= 144; i++) {
    const angle = i * TAU / 144;
    fixedProjection(Math.cos(angle) * radius, lift, Math.sin(angle) * radius, point);
    if (!i) outline.moveTo(point.x, point.y);
    else outline.lineTo(point.x, point.y);
  }
  return outline;
}

const footRings = [83, 152, 214, 249].map((radius) => floorPath(radius));

function drawSnowSparkles(context, sparkles, time, waves) {
  context.save();
  context.globalCompositeOperation = 'screen';
  for (const { x, y, radius, phase, size } of sparkles) {
    let reflection = 0;
    for (const wave of waves) {
      const falloff = Math.max(0, 1 - Math.abs(wave.radius - radius) / 57);
      reflection += wave.strength * falloff ** 2;
    }
    const shimmer = cycle(time * .65 + phase * 7) ** 3;
    const side = size + .5 + reflection * 4;
    context.globalAlpha = .09 + shimmer * .32;
    context.fillStyle = '#d9d4f4';
    context.fillRect(x, y, size + shimmer, size + shimmer);
    context.globalAlpha = clamp(reflection * .86);
    context.fillStyle = '#ffae4a56';
    context.fillRect(x - side, y - side, side * 2, side * 2);
    context.fillStyle = '#ffe0a2';
    context.fillRect(x - side / 2, y - side / 2, side, side);
  }
  context.restore();
}

function drawFoot(context, time, energy, dance, sparkles) {
  const level = dance?.level ?? 0;
  const waves = dance?.floorWaves ?? [];
  context.save();
  context.translate(CENTER, FLOOR + 3);
  context.scale(1, 0.35);
  glow(context, 8, 24, 308, '68,67,81', .61);
  glow(context, 0, 0, 279 + level * 27, '255,186,0', .55 + energy * .28);
  glow(context, 0, 0, 151, '255,220,4', .67 + energy * .24 + cycle(time * .9) * .06);
  context.restore();

  drawSnowSparkles(context, sparkles, time, waves);
  context.save();
  for (const { radius, strength } of waves) {
    const wave = floorPath(radius);
    context.globalAlpha = strength * (.60 + level * .14);
    context.lineWidth = 19 + level * 10;
    context.strokeStyle = '#ffcd194d';
    context.stroke(wave);
    context.lineWidth = 2.8;
    context.strokeStyle = '#fff86b';
    context.stroke(wave);
  }

  footRings.forEach((path, index) => {
    const direction = index % 2 ? -1 : 1;
    context.globalAlpha = 1 - index * .12;
    context.setLineDash(index === 3 ? [14, 5, 5, 8, 3, 10] : index === 1 ? [22, 7] : []);
    context.lineDashOffset = direction * time * (7 + index * 3);
    context.lineWidth = index === 0 ? 17 : 10;
    context.strokeStyle = '#ffcb087d';
    context.stroke(path);
    context.lineWidth = index === 0 ? 3.2 : index === 3 ? 5 : 1.9;
    context.strokeStyle = index < 2 ? '#fff586' : '#ffc91af2';
    context.stroke(path);
    context.globalAlpha = .16 + level * (.68 - index * .08);
    context.lineWidth = 2.7 + level * 2.5;
    context.setLineDash([12, 45, 4, 33]);
    context.lineDashOffset = -direction * time * (28 + index * 6) + index * 19;
    context.strokeStyle = '#ffffb9';
    context.stroke(path);
  });
  context.restore();
}

function drawTreeBloom(context, project, amber, silver, time, energy, dance, selectionLevels) {
  const point = {};
  context.save();
  context.globalCompositeOperation = 'screen';
  for (const [index, shelf] of VOXEL_SHELVES.entries()) {
    const shelfLift = dance?.shelves[index].y ?? 0;
    const lift = shelf.y + shelfLift + 35;
    const shimmer = dance?.shine(lift) ?? 0;
    const selection = selectionLevels?.[index] ?? 0;
    const intensity = clamp(.43 + energy * .21 + shimmer * .51 + selection * .34);
    const spread = 130 + shelf.radius * .51 + shimmer * 95 + selection * 31;
    project(0, lift, 0, point, shelf.y + shelfLift);
    context.globalAlpha = intensity;
    context.drawImage(amber, point.x - spread * .5, point.y - spread * .5, spread, spread);
    if (dance) {
      const reflection = spread * .77;
      context.globalAlpha = shimmer * dance.tint * .42;
      context.drawImage(silver, point.x - reflection / 2, point.y - reflection / 2, reflection, reflection);
    }

    for (const side of [-1, 1]) {
      const sweep = 1 + .21 * Math.sin(time * 1.29 + index * 1.7 + side);
      project(side * shelf.radius * .73, shelf.y + shelfLift + 6, 41 + index * 13, point, shelf.y + shelfLift);
      const spot = (70 + shimmer * 45) * point.scale;
      context.globalAlpha = intensity * sweep * .68;
      context.drawImage(side < 0 && index % 2 ? silver : amber,
        point.x - spot / 2, point.y - spot / 2, spot, spot);
    }
  }
  context.restore();
}

function orbitView(project, yaw) {
  const point = {};
  const sine = Math.sin(yaw);
  const cosine = Math.cos(yaw);
  const projectDepth = ({ x, z }) => x * sine + z * cosine;
  const passes = Array.from({ length: 2 }, () => ({ path: new Path2D(), track: new Path2D() }));

  function append({ path, track }, command, x, y, z) {
    project(x, y, z, point);
    path[command](point.x, point.y);
    project(x * 1.018, y - 6, z * 1.018, point);
    track[command](point.x, point.y);
  }

  let previous;
  let previousDepth;
  for (const joint of orbit) {
    const depth = projectDepth(joint);
    const side = Number(depth >= 0);
    let command = 'lineTo';
    if (!previous) {
      command = 'moveTo';
    } else if (side !== Number(previousDepth >= 0)) {
      // Both depth passes meet at the same projected point on the helix.
      const ratio = previousDepth / (previousDepth - depth);
      const x = previous.x + (joint.x - previous.x) * ratio;
      const y = previous.y + (joint.y - previous.y) * ratio;
      const z = previous.z + (joint.z - previous.z) * ratio;
      append(passes[1 - side], 'lineTo', x, y, z);
      append(passes[side], 'moveTo', x, y, z);
    }
    append(passes[side], command, joint.x, joint.y, joint.z);
    previous = joint;
    previousDepth = depth;
  }
  return { passes, projectDepth };
}

function sampleOrbit(progress, point) {
  const index = clamp(progress) * (orbit.length - 1);
  const segment = Math.min(Math.floor(index), orbit.length - 2);
  const start = orbit[segment];
  const end = orbit[segment + 1];
  const part = index - segment;
  point.x = start.x + (end.x - start.x) * part;
  point.y = start.y + (end.y - start.y) * part;
  point.z = start.z + (end.z - start.z) * part;
}

function drawOrbit(context, project, view, time, energy, front, dance) {
  const { path, track } = view.passes[Number(front)];
  const { projectDepth } = view;
  const point = {};
  const joint = {};

  context.save();
  context.globalCompositeOperation = 'screen';
  context.globalAlpha = (front ? 1 : .47) * (.91 + energy * .09);
  context.lineJoin = 'round';
  context.lineCap = 'round';
  for (const [width, color] of GLOW_TONES) {
    context.lineWidth = width;
    context.strokeStyle = color;
    context.stroke(path);
  }
  if (front) {
    context.globalCompositeOperation = 'source-over';
    context.lineWidth = 4.3;
    context.strokeStyle = '#ffe314';
    context.stroke(path);
    context.lineWidth = 1.5;
    context.strokeStyle = '#ffffe4';
    context.stroke(path);
    context.globalCompositeOperation = 'screen';
  }
  context.strokeStyle = '#ffe74bce';
  context.lineWidth = front ? 1.8 : 1;
  context.stroke(track);

  const groupOffset = (time * .24) % 1;
  for (const [index, tick] of orbitTicks.entries()) {
    const depth = projectDepth(tick);
    if ((depth >= 0) !== front) continue;
    project(tick.x, tick.y, tick.z, point);
    const group = (index / orbitTicks.length * 3 - groupOffset + 1) % 1;
    const accent = ease((group - .09) / .053) * ease((.37 - group) / .053);
    const facing = ease((depth + 30) / 60);
    const width = (1.55 + 2 * accent) * point.scale;
    const height = (6 + 3 * facing) * point.scale;
    const opacity = .46 + .37 * facing;
    context.globalAlpha = opacity * .72;
    context.fillStyle = '#eceff2';
    context.fillRect(point.x - width * .5, point.y - height / 2, width, height);
    if (accent > 0) {
      context.globalAlpha = opacity * accent;
      context.fillStyle = '#ffdf1b60';
      context.fillRect(point.x - width * .9, point.y - height * .64, width * 1.8, height * 1.28);
      context.fillStyle = '#ffea18';
      context.fillRect(point.x - width * .5, point.y - height / 2, width, height);
    }
  }

  for (let index = 0; index < 22; index++) {
    const progress = (index * .318 + time * .046) % 1;
    sampleOrbit(progress, joint);
    const depth = projectDepth(joint);
    if ((depth >= 0) !== front) continue;
    const travel = ease(progress / .027) * ease((1 - progress) / .038);
    context.globalAlpha = travel * (.5 + .4 * ease((depth + 30) / 60));
    project(joint.x, joint.y - 6, joint.z, point);
    const size = (3.4 + (index % 4) * .6 + energy * 1.4) * point.scale;
    context.fillStyle = '#ffdd1546';
    context.fillRect(point.x - size, point.y - size, size * 2, size * 2);
    context.fillStyle = '#fff9a7';
    context.fillRect(point.x - size * .5, point.y - size * .5, size, size);
  }

  if (front) {
    const tangent = {};
    for (const phase of [.31, .62, .83]) {
      const progress = (phase + time * .026) % 1;
      sampleOrbit(progress, joint);
      const depth = projectDepth(joint);
      if (depth < 0) continue;
      project(joint.x, joint.y - 6, joint.z, point);
      sampleOrbit(progress + 1 / (orbit.length - 1), joint);
      project(joint.x, joint.y - 6, joint.z, tangent);
      context.save();
      context.globalAlpha = ease(depth / 30) * ease(progress / .027) * ease((1 - progress) / .038);
      context.translate(point.x, point.y);
      context.rotate(Math.atan2(tangent.y - point.y, tangent.x - point.x));
      context.beginPath();
      for (let step = -1; step <= 1; step++) {
        const x = step * 9 * point.scale;
        const size = 5 * point.scale;
        context.moveTo(x - size, -size);
        context.lineTo(x, 0);
        context.lineTo(x - size, size);
      }
      context.strokeStyle = '#ffdf2078';
      context.lineWidth = 6;
      context.stroke();
      context.strokeStyle = '#fffaa4';
      context.lineWidth = 2.2;
      context.stroke();
      context.restore();
    }
    if (dance?.level > .001) {
      context.globalAlpha = dance.level * .86;
      context.lineWidth = 15 + dance.level * 6;
      context.strokeStyle = '#ffde246b';
      context.setLineDash([24, 49, 8, 24]);
      context.lineDashOffset = -time * 96;
      context.stroke(path);
      context.lineWidth = 3.7;
      context.strokeStyle = '#fff35c';
      context.stroke(path);
      context.globalAlpha *= dance.tint;
      context.lineWidth = 2;
      context.strokeStyle = '#fff3d4';
      context.stroke(path);
    }
  }
  context.restore();
}

function corners(context, x, y, halfWidth, halfHeight, size) {
  context.beginPath();
  for (const dx of [-1, 1]) {
    for (const dy of [-1, 1]) {
      context.moveTo(x + dx * (halfWidth - size), y + dy * halfHeight);
      context.lineTo(x + dx * halfWidth, y + dy * halfHeight);
      context.lineTo(x + dx * halfWidth, y + dy * (halfHeight - size));
    }
  }
  context.stroke();
}

export function drawSpaceScan(context, width, height, time, strength, reducedMotion, track) {
  const phase = time / SPACE_SCAN_PERIOD;
  const progress = reducedMotion ? .5 : cycle(phase);
  const direction = track?.direction ?? (reducedMotion ? 0 : sway(phase));
  const y = height * (track?.position ?? (.05 + .9 * progress));
  const unit = Math.min(width, height * .64);
  const haloHeight = unit * .11;
  const coreHeight = Math.max(2.6, unit * .0092);
  const left = width * .035;
  const right = width - left;
  const span = right - left;
  const tail = y - direction * unit * .033;

  context.save();
  context.globalAlpha = strength;
  context.globalCompositeOperation = 'screen';
  const halo = context.createLinearGradient(0, y - haloHeight, 0, y + haloHeight);
  halo.addColorStop(0, '#ffd30900');
  halo.addColorStop(.23, '#ffd12413');
  halo.addColorStop(.42, '#ffdc3b5f');
  halo.addColorStop(.5, '#ffe738c9');
  halo.addColorStop(.58, '#ffdc3b5f');
  halo.addColorStop(.77, '#ffd12413');
  halo.addColorStop(1, '#ffd30900');
  context.fillStyle = halo;
  context.fillRect(0, y - haloHeight, width, haloHeight * 2);

  // The dark rail gives the yellow line an edge on both grey and snow.
  context.globalCompositeOperation = 'source-over';
  context.fillStyle = '#4d3716ad';
  context.fillRect(left, y - coreHeight * .8, span, coreHeight * 1.6);
  const core = context.createLinearGradient(left, 0, right, 0);
  core.addColorStop(0, '#ffe42b');
  core.addColorStop(.17, '#ffffdb');
  core.addColorStop(.5, '#fff0a0');
  core.addColorStop(.83, '#ffffdb');
  core.addColorStop(1, '#ffe42b');
  context.fillStyle = core;
  context.fillRect(left, y - coreHeight / 2, span, coreHeight);
  context.fillStyle = '#fffdf1';
  context.fillRect(left, y - coreHeight * .14, span, coreHeight * .28);
  context.globalAlpha = strength * Math.abs(direction);
  context.fillStyle = '#fff16cc4';
  for (let i = 0; i < 24; i++) {
    context.fillRect(left + span * (i + .3) / 24, tail, span * .022, Math.max(1, coreHeight * .23));
  }

  const notch = unit * .025;
  for (const [edge, inward] of [[left, 1], [right, -1]]) {
    context.globalAlpha = strength;
    context.lineJoin = 'round';
    context.beginPath();
    context.moveTo(edge + notch * inward, y - notch);
    context.lineTo(edge, y - notch);
    context.lineTo(edge, y + notch);
    context.lineTo(edge + notch * inward, y + notch);
    context.lineWidth = Math.max(3, coreHeight * 1.25);
    context.strokeStyle = '#3b2e17d9';
    context.stroke();
    context.lineWidth = Math.max(1.5, coreHeight * .43);
    context.strokeStyle = '#fff255';
    context.stroke();
  }
  context.restore();
}

function drawStarLattice(context, project, time, energy, pulse = 0) {
  const star = project(0, CROWN_Y, 0);
  context.save();
  context.globalCompositeOperation = 'screen';
  glow(context, star.x, star.y, 174 + pulse * 65, '255,217,1', .81 + energy * .17);
  const radius = 139 + pulse * 58;
  const flare = context.createLinearGradient(star.x - radius, 0, star.x + radius, 0);
  flare.addColorStop(0, '#ffe74b00');
  flare.addColorStop(.31, '#fff27255');
  flare.addColorStop(.5, '#fffdc9f5');
  flare.addColorStop(.69, '#fff27255');
  flare.addColorStop(1, '#ffe74b00');
  context.globalAlpha = .68 + pulse * .32;
  context.fillStyle = flare;
  context.fillRect(star.x - radius, star.y - .7, radius * 2, 1.4 + pulse * 1.5);
  context.strokeStyle = '#ffdc085f';
  context.lineWidth = 11;
  corners(context, star.x, star.y, 101, 72, 23);
  context.strokeStyle = '#ffeb47ba';
  context.lineWidth = 3.9;
  corners(context, star.x, star.y, 101, 72, 23);
  context.strokeStyle = '#ffffd9';
  context.lineWidth = 1.5;
  corners(context, star.x, star.y, 101, 72, 23);
  for (let dot = 0; dot < 20; dot++) {
    const angle = dot * 2.4 + .1;
    const distance = 79 + dot % 4 * 13;
    const size = 2.1 + (dot % 3) * 1.35;
    context.globalAlpha = .36 + .64 * cycle(time * .57 + dot * .27);
    context.fillStyle = '#ffe614';
    context.fillRect(star.x + Math.cos(angle) * distance, star.y + Math.sin(angle) * distance * .66, size, size);
  }

  context.restore();
}

function drawShelfPulse(context, project, yaw, dance, levels) {
  const point = {};
  context.save();
  context.globalCompositeOperation = 'screen';
  for (const [index, shelf] of VOXEL_SHELVES.entries()) {
    const light = levels[index];
    if (light < .02) continue;

    const anchor = shelf.y + (dance?.shelves[index].y ?? 0);
    const radius = shelf.radius + 2;
    context.beginPath();
    for (let step = 0; step <= 40; step++) {
      const angle = Math.PI * step / 40 - yaw;
      project(Math.cos(angle) * radius, anchor - 5, Math.sin(angle) * radius, point, anchor);
      if (step === 0) context.moveTo(point.x, point.y);
      else context.lineTo(point.x, point.y);
    }
    context.lineWidth = 13;
    context.strokeStyle = '#b7d9ff';
    context.globalAlpha = light * .18;
    context.stroke();
    context.lineWidth = 3.2;
    context.strokeStyle = '#fbf7ea';
    context.globalAlpha = light * .96;
    context.stroke();
  }
  context.restore();
}

export function createTreeScene(canvas) {
  const context = canvas.getContext('2d', { alpha: false });
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const tree = createVoxelTree();
  const voice = createVoxelAudio();
  const snowSparkles = [];
  const selectionLevels = new Float32Array(VOXEL_SHELVES.length);
  const bend = {};
  let width = 0;
  let height = 0;
  let pixelRatio = 1;
  let stageScale = 1;
  let backdrop;
  let brightBackdrop;
  let brightness = DEFAULT_BACKGROUND / 100;
  let snow;
  let amberHalo;
  let silverHalo;
  let lastTime;
  let scan = 0;
  let scanStart = 0;
  let scanStamp;
  let selectionLight = 0;
  let energy = 0;
  let danceStart = 0;
  let danceDuration = 5;
  let danceStamp;
  let boost = 0;
  let sceneTime = 0;
  let yaw = .23;
  let poseTime;
  let dance;

  function poseHighlightedShelf(index, y, out) {
    dance?.poseShelf(index, y, out);
    out.scan = selectionLevels[index];
    out.scanShade = out.scan > 0 ? 0 : selectionLight * .16;
  }

  function resize() {
    const bounds = canvas.getBoundingClientRect();
    const nextWidth = Math.max(1, canvas.clientWidth || bounds.width);
    const nextHeight = Math.max(1, canvas.clientHeight || bounds.height);
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    if (nextWidth === width && nextHeight === height && ratio === pixelRatio && backdrop) return;
    width = nextWidth;
    height = nextHeight;
    pixelRatio = ratio;
    stageScale = Math.min(width / WIDTH, height / HEIGHT);
    canvas.width = Math.max(1, Math.round(width * ratio));
    canvas.height = Math.max(1, Math.round(height * ratio));
    context.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
    const density = Math.min(ratio, 1.5);
    backdrop = layer(width, height, density, (surface) => paintBackdrop(surface, width, height, false));
    brightBackdrop = layer(width, height, density, (surface) => paintBackdrop(surface, width, height, true));
    snow ??= makeSnow(snowSparkles);
    amberHalo ??= makeHalo('255,211,4');
    silverHalo ??= makeHalo('237,242,252');
  }

  function draw(state = {}, audio, time = 0) {
    if (!backdrop) resize();
    const elapsed = lastTime === undefined ? 1 / 60 : clamp(time - lastTime, 0, .1);
    lastTime = time;
    const reduce = reducedMotion.matches;
    const follow = (rate) => reduce ? 1 : 1 - Math.exp(-elapsed * rate);
    const hasSector = Number.isInteger(state.sector) && state.sector >= 1 && state.sector <= VOXEL_SHELVES.length;
    const selectedShelf = hasSector && (state.mode === 'drawing' || state.mode === 'result')
      ? VOXEL_SHELVES.length - state.sector : -1;
    const scanning = state.mode === 'scan';
    const dancing = state.mode === 'dance';
    const signalLevel = state.voice || state.testAudio ? Math.sqrt(clamp(Number(audio?.level) || 0)) : 0;

    const stamp = Number.isFinite(state.danceStartedAt) ? state.danceStartedAt : null;
    if (dancing && stamp !== danceStamp) {
      const duration = (state.danceEndsAt - state.danceStartedAt) / 1000;
      danceDuration = Number.isFinite(duration) && duration > 0 ? duration : 5;
      const delay = stamp !== null
        ? clamp((Date.now() - stamp) / 1000, 0, danceDuration)
        : 0;
      danceStart = time - delay;
    }
    danceStamp = dancing ? stamp : undefined;
    const danceAge = time - danceStart;
    const requestedBoost = dancing ? ease(danceAge / .30) * ease((danceDuration - danceAge) / .64) : 0;
    boost = reduce ? 0 : boost + (requestedBoost - boost) * follow(12);
    const motionElapsed = elapsed * (1 + boost * 1.12);
    if (!reduce) sceneTime += motionElapsed;
    const motionTime = reduce ? 0 : sceneTime;
    // A stationary preview still has to redraw when the selected shelf changes.
    const modelTime = reduce ? selectedShelf + 1
      : Math.floor(time * VOXEL_FRAME_RATE) / VOXEL_FRAME_RATE;
    if (reduce) {
      dance = undefined;
      yaw = .23;
    } else if (modelTime !== poseTime || !dance) {
      dance = danceFrame((motionTime / 5.4) % 1, boost, danceAge / danceDuration);
      yaw = .23 + .127 * sway(motionTime * .56 / TAU) + boost * dance.weight * .065;
    }
    const danceLevel = dance?.level ?? 0;
    poseTime = modelTime;
    const project = createVoxelProjection(yaw);
    const projection = dance ? (x, y, z, point, anchorY = y) => {
      dance.bendAt(anchorY, bend);
      const localY = y - anchorY;
      return project(
        bend.x + x * bend.cosine - localY * bend.sine,
        anchorY + x * bend.sine + localY * bend.cosine,
        z,
        point,
      );
    } : project;

    const treeTop = (height - HEIGHT * stageScale) * .5 + TREE_OFFSET_Y * stageScale;
    const treeScaleY = TREE_SCALE_Y * stageScale;
    if (scanning) {
      const stamp = Number.isFinite(state.scanStartedAt) ? state.scanStartedAt : null;
      if (stamp !== scanStamp) {
        const delay = stamp === null ? 0 : Math.max(0, (Date.now() - stamp) / 1000);
        scanStart = time - delay;
        scanStamp = stamp;
      }
    } else {
      scanStamp = undefined;
    }
    scan += (Number(scanning) - scan) * follow(scanning ? 11 : 13);
    const shelfSelected = selectedShelf >= 0;
    selectionLight = shelfSelected ? selectionLight + (.84 - selectionLight) * follow(14) : 0;
    if (shelfSelected) {
      selectionLevels.fill(0);
      selectionLevels[selectedShelf] = selectionLight;
    }
    energy += (signalLevel - energy) * (1 - Math.exp(-elapsed * (signalLevel > energy ? 12 : 4.2)));
    const glowEnergy = clamp(energy + danceLevel * .71);
    const left = (width - WIDTH * stageScale) * .5;
    const top = (height - HEIGHT * stageScale) * .5;
    const targetBrightness = clamp((Number.isFinite(state.backgroundBrightness)
      ? state.backgroundBrightness : DEFAULT_BACKGROUND) / 100);
    brightness += (targetBrightness - brightness) * follow(10);
    context.drawImage(backdrop, 0, 0, width, height);
    context.globalAlpha = brightness;
    context.drawImage(brightBackdrop, 0, 0, width, height);
    context.globalAlpha = 1;
    context.drawImage(snow, 0, top + SNOW_TOP * stageScale, width, height - top - SNOW_TOP * stageScale);
    voice.draw(context, width, height, state, audio, motionTime, motionElapsed, reduce);
    context.save();
    context.translate(left, treeTop);
    context.scale(stageScale, treeScaleY);
    drawMotes(context, motionTime, glowEnergy, danceLevel);
    drawFoot(context, motionTime, glowEnergy, dance, snowSparkles);
    drawTreeBloom(context, projection, amberHalo, silverHalo, motionTime, glowEnergy, dance, shelfSelected ? selectionLevels : undefined);
    drawStarLattice(context, projection, motionTime, glowEnergy, dance?.star);
    const helix = orbitView(projection, yaw);
    drawOrbit(context, projection, helix, motionTime, glowEnergy, false);
    tree.draw(context, {
      time: modelTime,
      animationTime: motionTime,
      yaw,
      energy: glowEnergy,
      detail: clamp(stageScale * pixelRatio, .62, 1),
      poseCube: dance?.poseCube,
      poseShelf: shelfSelected ? poseHighlightedShelf : dance?.poseShelf,
      bendAt: dance?.bendAt,
      shine: dance?.shine,
    });
    if (shelfSelected) drawShelfPulse(context, projection, yaw, dance, selectionLevels);
    drawOrbit(context, projection, helix, motionTime, glowEnergy, true, dance);
    context.restore();
    if (scan > .003) drawSpaceScan(context, width, height, Math.max(0, time - scanStart), scan, reduce);
  }

  return { resize, draw };
}
