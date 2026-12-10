const WIDTH = 720;
const HEIGHT = 1280;
const TAU = Math.PI * 2;
const CAMERA_PITCH = 0.145;
const CAMERA_Y = 455;
const FOCAL_DISTANCE = 1770;
const SIN_PITCH = Math.sin(CAMERA_PITCH);
const COS_PITCH = Math.cos(CAMERA_PITCH);

export const VOXEL_FRAME_RATE = 32;
const MAX_CUBE_LIFT = 84;
const MAX_CUBE_OFFSET = 48;
const MAX_SHELF_LIFT = 48;
const MAX_SHELF_DROP = 30;

export const VOXEL_SHELVES = Object.freeze([
  Object.freeze({ y: 150, radius: 274 }),
  Object.freeze({ y: 288, radius: 230 }),
  Object.freeze({ y: 426, radius: 188 }),
  Object.freeze({ y: 564, radius: 144 }),
  Object.freeze({ y: 702, radius: 107 }),
]);

export function createVoxelProjection(yaw = 0) {
  const sine = Math.sin(yaw);
  const cosine = Math.cos(yaw);
  return function project(x, y, z, point = {}) {
    const turnedX = x * cosine - z * sine;
    const turnedZ = x * sine + z * cosine;
    const height = y - CAMERA_Y;
    const depth = height * SIN_PITCH + turnedZ * COS_PITCH;
    const scale = FOCAL_DISTANCE / (FOCAL_DISTANCE - depth);
    point.x = WIDTH / 2 + turnedX * scale;
    point.y = 675 - (height * COS_PITCH - turnedZ * SIN_PITCH) * scale;
    point.depth = depth;
    point.scale = scale;
    return point;
  };
}

const faceDirections = [
  { vertices: [0, 3, 2, 1], x: 0, y: 0, z: -1 },
  { vertices: [4, 5, 6, 7], x: 0, y: 0, z: 1 },
  { vertices: [0, 4, 7, 3], x: -1, y: 0, z: 0 },
  { vertices: [1, 2, 6, 5], x: 1, y: 0, z: 0 },
  { vertices: [3, 7, 6, 2], x: 0, y: 1, z: 0 },
  { vertices: [0, 1, 5, 4], x: 0, y: -1, z: 0 },
];

const cornerSigns = [
  [-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1],
  [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1],
];

function clamp(value, min = 0, max = 1) {
  return Math.max(min, Math.min(max, value));
}

function surfaceShade(x, y, z) {
  return Math.round(clamp(0.64 - x * 0.17 + y * 0.36 + z * 0.1) * 9);
}

function seeded(index) {
  const value = Math.sin(index * 27.176 + 83.146) * 43758.546;
  return value - Math.floor(value);
}

function material(red, green, blue, rim, shine, emission = 0, marked = false, seams = true, glass = null) {
  const colors = Array.from({ length: 14 }, (_, shade) => {
    const multiplier = glass ? 0.70 + shade / 9 * 0.46 : 0.54 + shade / 9 * 0.62;
    return `rgba(${Math.min(255, Math.round(red * multiplier))},${Math.min(255, Math.round(green * multiplier))},${Math.min(255, Math.round(blue * multiplier))},${glass?.opacity ?? 1})`;
  });
  return { colors, rim, shine, emission, marked, seams, glass };
}

const coolGlass = {
  opacity: 0.81,
  depth: '#68707d2e',
  reflection: '#f7f9ff8a',
  lower: '#a8aebd72',
  innerRim: '#f3f6ffc5',
  rearFace: '#5d617324',
  rearRim: '#c5c6e228',
  glint: '#fffef3ed',
};
const shellGlass = {
  ...coolGlass,
  opacity: 0.92,
  depth: '#62708633',
  reflection: '#f9fbff93',
  innerRim: '#fffff9d1',
  bevel: '#ffffffd3',
  surfaceOnly: true,
};
const goldShellGlass = {
  ...shellGlass,
  depth: '#a082123d',
  reflection: '#fff464a2',
  bevel: '#fffbd6f3',
};
const amberGlass = {
  opacity: 0.84,
  depth: '#77621a3b',
  reflection: '#fff7a897',
  lower: '#ffcb215f',
  innerRim: '#ffeb75c5',
  rearFace: '#cda42e18',
  rearRim: '#ffec923b',
  glint: '#fffbc9ed',
};
const litGlass = {
  ...amberGlass,
  depth: '#a8840948',
  reflection: '#fff6b8ad',
  lower: '#fff03967',
  innerRim: '#fff395dc',
  glint: '#fffdddf7',
  core: '#ffea37ce',
  hotCore: '#fff6a1f0',
};

const steel = material(129, 133, 145, '#e7edf7d6', '#fffaf0db', 0, false, true, coolGlass);
const silver = material(202, 205, 215, '#f7faffed', '#fffffaf2', 0, false, true, coolGlass);
const crystal = material(186, 194, 204, '#edf0f9e3', '#fffce9f7', 0, false, true, shellGlass);
const paleCrystal = material(230, 231, 236, '#f7f8fff0', '#fffbe4f8', 0, false, true, shellGlass);
const tintedCrystal = material(133, 142, 156, '#d8dfeccb', '#faf3d8e5', 0, false, true, shellGlass);
const goldCrystal = material(252, 216, 11, '#fff26ef0', '#fffac1f3', 0, false, true, goldShellGlass);
const goldTile = material(255, 232, 24, '#fff897f2', '#fffcddfc', 0, false, true, goldShellGlass);
const copper = material(205, 165, 16, '#ffe67be0', '#fff5b4e9', 0, false, true, amberGlass);
const amber = material(255, 205, 14, '#ffe857f0', '#fff5c3f6', 0.34, false, true, litGlass);
const bright = material(255, 230, 38, '#fff783f6', '#fffbdffb', 0.57, false, true, litGlass);
const starGold = material(255, 220, 14, '#fff67a', '#fffec7', 0.11);
const starBright = material(255, 244, 83, '#fffbc6', '#ffffec', 0.15);
const badgeMaterial = material(222, 176, 21, '#ffed6b', '#fff8c2', 0.58, true, true, amberGlass);
const gemGold = material(227, 197, 15, '#fff596', '#fffde4', 0, false, false);
const gemSilver = material(220, 225, 233, '#fffdf5', '#ffffff', 0, false, false);

// These free-standing cubes sit between the larger static ornaments and alongside the rim.
const accentLayout = [
  { angle: 2.98, reach: 0.85, finish: steel, cool: true },
  { angle: 2.61, reach: 0.61, finish: copper, cool: false },
  { angle: 2.19, reach: 0.84, finish: amber, cool: false },
  { angle: 1.78, reach: 0.63, finish: silver, cool: true },
  { angle: 1.35, reach: 0.86, finish: bright, cool: false },
  { angle: 0.97, reach: 0.53, finish: copper, cool: false },
  { angle: 0.72, reach: 0.82, finish: steel, cool: true },
  { angle: -0.13, reach: 0.89, finish: amber, cool: false },
];

export const VOXEL_ACCENTS_PER_SHELF = accentLayout.length;
export const VOXEL_ACCENT_COUNT = VOXEL_SHELVES.length * VOXEL_ACCENTS_PER_SHELF;
const accentEmission = ['#ffc01b', '#ffd333', '#ffe65a', '#fff198', '#fff8d0', '#fffef2'];

function pointOnFace(context, command, points, u, v) {
  const [a, b, c, d] = points;
  const x = (a.x + (b.x - a.x) * u) * (1 - v) + (d.x + (c.x - d.x) * u) * v;
  const y = (a.y + (b.y - a.y) * u) * (1 - v) + (d.y + (c.y - d.y) * u) * v;
  context[command](x, y);
}

function traceInset(context, points, inset) {
  const edge = 1 - inset;
  context.beginPath();
  pointOnFace(context, 'moveTo', points, inset, inset);
  pointOnFace(context, 'lineTo', points, edge, inset);
  pointOnFace(context, 'lineTo', points, edge, edge);
  pointOnFace(context, 'lineTo', points, inset, edge);
  context.closePath();
}

const badgeMark = [
  [[0.24, 0.39], [0.24, 0.24], [0.39, 0.24]],
  [[0.61, 0.24], [0.76, 0.24], [0.76, 0.39]],
  [[0.76, 0.61], [0.76, 0.76], [0.61, 0.76]],
  [[0.39, 0.76], [0.24, 0.76], [0.24, 0.61]],
  [[0.36, 0.51], [0.46, 0.62], [0.65, 0.39]],
];

function paintBadge(context, [a, b, c, d], light) {
  // Read each side from its upper-left corner so the check follows the cube without flipping.
  const points = a.worldY === b.worldY ? [d, c, b, a] : [c, b, a, d];
  traceInset(context, points, 0.108);
  context.fillStyle = '#6f5707';
  context.fill();
  context.strokeStyle = light > 0.35 ? '#fffee2' : '#fff2b0';
  context.lineWidth = 2.45;
  context.stroke();
  traceInset(context, points, 0.17);
  context.fillStyle = '#312709';
  context.fill();
  context.strokeStyle = '#f0c61a';
  context.lineWidth = 1.15;
  context.stroke();

  const [upperLeft, upperRight, lowerRight] = points;
  const width = Math.hypot(upperRight.x - upperLeft.x, upperRight.y - upperLeft.y);
  const height = Math.hypot(lowerRight.x - upperRight.x, lowerRight.y - upperRight.y);
  const strokeWidth = clamp(Math.min(width, height) * 0.054, 0.32, 4.3);

  context.save();
  context.clip();
  context.lineCap = 'round';
  context.beginPath();
  for (const [start, corner, end] of badgeMark) {
    pointOnFace(context, 'moveTo', points, ...start);
    pointOnFace(context, 'lineTo', points, ...corner);
    pointOnFace(context, 'lineTo', points, ...end);
  }

  context.strokeStyle = light > 0.35 ? '#ffe33bdb' : '#ffd51bda';
  context.lineWidth = strokeWidth * 1.7;
  context.stroke();
  context.strokeStyle = light > 0.35 ? '#fffee9' : '#fff6ae';
  context.lineWidth = strokeWidth;
  context.stroke();
  context.restore();
}

function paintGlass(context, points, material, light, top) {
  traceInset(context, points, top ? 0.12 : 0.1);
  if (material.surfaceOnly) {
    const [lowerLeft, , upperRight] = points;
    const glaze = context.createLinearGradient(upperRight.x, upperRight.y, lowerLeft.x, lowerLeft.y);
    glaze.addColorStop(0, material.bevel);
    glaze.addColorStop(0.39, material.depth);
    glaze.addColorStop(0.78, material.depth);
    glaze.addColorStop(1, material.reflection);
    context.fillStyle = glaze;
  } else {
    context.fillStyle = material.depth;
  }
  context.fill();
  context.strokeStyle = material.innerRim;
  context.lineWidth = 0.69;
  context.stroke();

  if (material.surfaceOnly) {
    context.beginPath();
    pointOnFace(context, 'moveTo', points, 0.09, 0.10);
    pointOnFace(context, 'lineTo', points, 0.92, 0.10);
    pointOnFace(context, 'lineTo', points, 0.92, 0.65);
    pointOnFace(context, 'lineTo', points, 0.71, 0.30);
    context.closePath();
    context.fillStyle = material.reflection;
    context.fill();
    return;
  }

  if (material.core) {
    traceInset(context, points, 0.24);
    context.fillStyle = light > 0.22 ? material.hotCore : material.core;
    context.fill();
  }

  // Reflected strips on the two inner edges make the tinted planes read as solid glass.
  context.beginPath();
  pointOnFace(context, 'moveTo', points, 0.08, 0.91);
  pointOnFace(context, 'lineTo', points, 0.7, 0.91);
  pointOnFace(context, 'lineTo', points, 0.45, 0.73);
  pointOnFace(context, 'lineTo', points, 0.08, 0.54);
  context.closePath();
  context.fillStyle = material.reflection;
  context.fill();

  context.beginPath();
  pointOnFace(context, 'moveTo', points, 0.17, 0.08);
  pointOnFace(context, 'lineTo', points, 0.9, 0.08);
  pointOnFace(context, 'lineTo', points, 0.9, 0.37);
  context.closePath();
  context.fillStyle = material.lower;
  context.fill();

  context.beginPath();
  pointOnFace(context, 'moveTo', points, 0.055, 0.64);
  pointOnFace(context, 'lineTo', points, 0.055, 0.947);
  pointOnFace(context, 'lineTo', points, 0.56, 0.947);
  context.strokeStyle = light > 0.28 ? '#fffbe6ef' : material.glint;
  context.lineWidth = light > 0.28 ? 1.05 : 0.73;
  context.stroke();
}

function traceFace(context, points) {
  context.beginPath();
  context.moveTo(points[0].x, points[0].y);
  for (let index = 1; index < points.length; index += 1) {
    context.lineTo(points[index].x, points[index].y);
  }
  context.closePath();
}

function paintScanFace(context, face, intensity, shade) {
  traceFace(context, face.points);
  const contrast = face.finish.marked ? 0.29 : 0.56;
  context.globalAlpha = intensity > 0
    ? intensity * (face.rear ? 0.16 : contrast)
    : shade * (face.rear ? 0.42 : 1);
  context.fillStyle = intensity > 0 ? '#eaf4ff' : '#100d22';
  context.fill();
  if (intensity > 0 && face.finish.seams) {
    context.globalAlpha = intensity * (face.rear ? 0.26 : 0.94);
    context.strokeStyle = '#fff9e9';
    context.lineWidth = face.rear ? 0.82 : 1.9;
    context.stroke();
  }
  context.globalAlpha = 1;
}

function paintFace(context, face, light) {
  const { points, finish, shade, rear } = face;
  const scan = face.shelf?.pose.scan ?? 0;
  const scanShade = face.shelf?.pose.scanShade ?? 0;
  traceFace(context, points);
  if (rear) {
    context.fillStyle = finish.glass.rearFace;
    context.fill();
    context.strokeStyle = finish.glass.rearRim;
    context.lineWidth = 0.61;
    context.stroke();
    if (scan > 0 || scanShade > 0) paintScanFace(context, face, scan, scanShade);
    return;
  }

  const highlight = Math.round(light * (finish.emission ? 4 : 2.3));
  context.fillStyle = finish.colors[shade + highlight];
  context.fill();
  context.strokeStyle = light > 0.42 ? finish.shine : finish.rim;
  context.lineWidth = finish.marked ? 2 : finish.glass ? 1.12 : 0.86;
  context.stroke();

  if (finish.marked && Math.abs(face.normal.y) < 0.4) {
    paintBadge(context, points, light);
  } else if (finish.glass) {
    paintGlass(context, points, finish.glass, light, face.normal.y > 0.4);
  } else if (finish.seams) {
    // The thin inner face edge complements the other visible planes of the cube.
    context.strokeStyle = finish.shine;
    context.lineWidth = 0.85;
    context.beginPath();
    pointOnFace(context, 'moveTo', points, 0.065, 0.24);
    pointOnFace(context, 'lineTo', points, 0.065, 0.935);
    pointOnFace(context, 'lineTo', points, 0.81, 0.935);
    context.stroke();
  }

  if (face.motion) paintAccentEmission(context, points, face.motion);
  if (scan > 0 || scanShade > 0) paintScanFace(context, face, scan, scanShade);
}

function paintAccentEmission(context, points, motion) {
  const { glow } = motion.pose;
  const emphasis = accentEmission[Math.round(glow * (accentEmission.length - 1))];
  if (glow > 0.025) {
    // Keep the emitted color inside the projected glass face and its beveled edge.
    traceInset(context, points, 0.085);
    context.globalAlpha = glow * 0.29;
    context.fillStyle = emphasis;
    context.fill();
    context.globalAlpha = glow * 0.88;
    context.strokeStyle = emphasis;
    context.lineWidth = 1.15 + glow * 0.7;
    context.stroke();
    context.globalAlpha = 1;
  }

  const inset = 0.13;
  const length = 0.15 + glow * 0.25;
  const crystalRim = motion.cool ? '#cfe7faaf' : '#fff0babd';
  context.strokeStyle = glow > 0.14 ? emphasis : crystalRim;
  context.lineWidth = 0.9 + glow * 0.83;
  context.beginPath();
  pointOnFace(context, 'moveTo', points, inset, 1 - inset - length);
  pointOnFace(context, 'lineTo', points, inset, 1 - inset);
  pointOnFace(context, 'lineTo', points, inset + length, 1 - inset);
  context.stroke();
}

function softbox(angle, elevation, azimuth, height, halfWidth, halfHeight) {
  const horizontal = (Math.cos(angle - azimuth) - Math.cos(halfWidth)) * 27;
  const vertical = (halfHeight - Math.abs(elevation - height)) * 21;
  return clamp(Math.min(horizontal, vertical));
}

function makeMetalSphere(tone, phase) {
  const size = 144;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  const pixels = context.createImageData(size, size);
  const yellow = tone === 'yellow';
  const gold = tone === 'gold' || tone === 'satin' || yellow;
  const satin = tone === 'satin' || yellow;
  const tiles = tone === 'disco' ? 11 : satin ? 0 : 2.8;

  for (let row = 0; row < size; row += 1) {
    const y = 1 - (row + 0.5) * 2 / size;
    for (let column = 0; column < size; column += 1) {
      const x = (column + 0.5) * 2 / size - 1;
      const radius = x * x + y * y;
      if (radius >= 1) continue;

      const face = Math.sqrt(1 - radius);
      const reflectY = 2 * face * y;
      const azimuth = Math.atan2(2 * face * x, 2 * face * face - 1) + phase;
      let lightAngle = azimuth;
      let lightHeight = reflectY;
      let grout = 0;
      if (tiles) {
        const horizontalTile = azimuth * tiles;
        const verticalTile = reflectY * (tiles * 0.69) + 0.35;
        const tileX = horizontalTile - Math.floor(horizontalTile);
        const tileY = verticalTile - Math.floor(verticalTile);
        const tiled = tone === 'disco' ? 0.82 : 0.54;
        lightAngle += (0.5 - tileX) * tiled / tiles;
        lightHeight += (0.5 - tileY) * tiled / (tiles * 0.69);
        grout = (1 - clamp(Math.min(tileX, 1 - tileX, tileY, 1 - tileY) * 29)) *
          (tone === 'disco' ? 0.21 : 0.08);
      }

      const panel = Math.max(
        softbox(lightAngle, lightHeight, -0.63, 0.63, 0.61, 0.3),
        softbox(lightAngle, lightHeight, 0.82, 0.47, 0.54, 0.18) * 0.89,
        softbox(lightAngle, lightHeight, -2.18, 0.60, 0.52, 0.25) * 0.64,
      );
      const glow = Math.exp(-(((x + 0.37) ** 2 + (y - 0.32) ** 2) * 5.2));
      const floor = Math.exp(-((lightHeight + 0.66) ** 2) * (satin ? 4.5 : 15));
      const horizon = Math.exp(-((lightHeight + 0.20) ** 2) * 36);
      const rot = 0.5 + 0.5 * Math.cos(lightAngle - 0.6);
      const sky = 0.30 + 0.25 * rot + clamp(lightHeight + 0.20) * 0.19;
      const specular = satin ? glow * 0.58 : panel * 0.65 + glow * 0.12;
      const metal = sky * (1 - horizon * (satin ? 0.29 : 0.70)) + floor * 0.36 + specular - grout;
      const contrast = 0.43 + (metal - 0.43) * (satin ? 1.16 : 1.24);
      const shoulder = Math.max(0, contrast - 0.86);
      // Yellow lacquer keeps a bright body instead of reflecting a dark metallic horizon.
      const exposure = yellow ? 0.68 + face * 0.24 + y * 0.09
        : gold ? contrast : contrast - shoulder + shoulder / (1 + shoulder * 6.7);
      const glint = yellow ? Math.exp(-((x + 0.33) ** 2 * 85 + (y - 0.42) ** 2 * 95)) * 0.72 : 0;
      const sparkle = satin ? 0 : clamp((panel - 0.72) * 3.3) * (gold ? 0.14 : 0.032);
      const rim = (1 - face) ** 3 * (0.11 + glow * 0.64);
      const red = 255 * clamp(exposure + rim + glint);
      const green = 255 * clamp(exposure * (yellow ? 0.94 : gold ? 0.87 : 1) + specular * (yellow ? 0.12 : gold ? 0.18 : 0.02) + rim * 0.82 + glint);
      const blue = 255 * clamp(exposure * (yellow ? 0.025 : gold ? 0.05 : 1.025) + specular * (yellow ? 0.21 : gold ? 0.57 : 0.02) + rim * (yellow ? 0.2 : 0.54) + sparkle + glint * 0.92);
      const index = (row * size + column) * 4;
      pixels.data[index] = red;
      pixels.data[index + 1] = green;
      pixels.data[index + 2] = blue;
      pixels.data[index + 3] = 255 * clamp((1 - radius) * size * 0.43);
    }
  }
  context.putImageData(pixels, 0, 0);
  return canvas;
}

function makeMetalCap(silver) {
  const canvas = document.createElement('canvas');
  canvas.width = 52;
  canvas.height = 43;
  const context = canvas.getContext('2d');
  const metal = context.createLinearGradient(2, 0, 50, 0);
  metal.addColorStop(0, silver ? '#373b40' : '#574006');
  metal.addColorStop(0.28, silver ? '#faffff' : '#fff3a7');
  metal.addColorStop(0.46, silver ? '#9299a3' : '#bf950a');
  metal.addColorStop(0.70, silver ? '#f4f6fb' : '#fff468');
  metal.addColorStop(1, silver ? '#53565d' : '#805e04');
  context.strokeStyle = metal;
  context.lineWidth = 3.2;
  context.beginPath();
  context.ellipse(26, 10, 7, 7, 0, 0, TAU);
  context.stroke();
  context.fillStyle = metal;
  context.beginPath();
  context.roundRect(2, 15, 48, 25, 4);
  context.fill();
  context.strokeStyle = silver ? '#eaf2ff75' : '#fff0a18a';
  context.lineWidth = 1.3;
  for (let x = 7; x < 49; x += 6) {
    context.beginPath();
    context.moveTo(x, 17);
    context.lineTo(x, 37);
    context.stroke();
  }
  return canvas;
}

function makeGlow(color, intensity = 1) {
  const radius = 72;
  const canvas = document.createElement('canvas');
  canvas.width = radius * 2;
  canvas.height = radius * 2;
  const context = canvas.getContext('2d');
  const gradient = context.createRadialGradient(radius, radius, 0, radius, radius, radius);
  gradient.addColorStop(0, `rgba(${color},${0.84 * intensity})`);
  gradient.addColorStop(0.23, `rgba(${color},${0.36 * intensity})`);
  gradient.addColorStop(0.56, `rgba(${color},${0.1 * intensity})`);
  gradient.addColorStop(1, `rgba(${color},0)`);
  context.fillStyle = gradient;
  context.fillRect(0, 0, canvas.width, canvas.height);
  return canvas;
}

function bendAnchor(y) {
  return { y, pose: { x: 0, sine: 0, cosine: 1 }, moving: false, rolling: false };
}

function metalCapWidth(radius) {
  return Math.max(5, radius * 0.49);
}

function buildModel() {
  const vertices = [];
  const faces = [];
  const objects = [];
  const lights = [];
  const accentCubes = [];
  const shellBands = [];
  const ballBounds = [];
  const ornamentBounds = [];
  const featuredBalls = [];
  const shelfLevels = VOXEL_SHELVES.map(({ y }, index) => ({
    index, worldY: y, pose: { y: 0, yaw: 0, glow: 0, scan: 0, scanShade: 0 }, sine: 0, cosine: 1, moving: false,
    bend: bendAnchor(y),
  }));
  const trunkRows = [];
  const crown = bendAnchor(967);

  function vertex(x, y, z, shelf = null, motion = null, ground = false, bend = shelf?.bend ?? null) {
    const point = { worldY: y, shelf, bend };
    vertices.push({ x, y, z, point, motion, ground });
    return point;
  }

  function face(points, finish, normal, motion = null) {
    const heights = points.map((point) => point.worldY);
    const worldY = (Math.min(...heights) + Math.max(...heights)) * 0.5;
    const originalShade = surfaceShade(normal.x, normal.y, normal.z);
    faces.push({
      points, normal, finish, worldY, motion, shelf: points[0].shelf,
      bend: points[0].bend,
      originalShade, shade: originalShade, depth: 0, rear: false,
    });
  }

  function box(x, y, z, width, height, depth, finish, angle = 0, {
    motion = null, shelf = null, bend = shelf?.bend ?? null,
  } = {}) {
    if (finish.marked || motion) {
      ornamentBounds.push({
        x, y, z, radius: Math.hypot(width, depth) / 2, halfHeight: height / 2, marked: finish.marked,
      });
    }
    const sine = Math.sin(angle);
    const cosine = Math.cos(angle);
    const corners = cornerSigns.map(([dx, dy, dz]) => vertex(
      x + dx * width / 2 * cosine - dz * depth / 2 * sine,
      y + dy * height / 2,
      z + dx * width / 2 * sine + dz * depth / 2 * cosine,
      shelf,
      motion,
      false,
      bend,
    ));
    for (const direction of faceDirections) {
      face(direction.vertices.map((index) => corners[index]), finish, {
        x: direction.x * cosine - direction.z * sine,
        y: direction.y,
        z: direction.x * sine + direction.z * cosine,
      }, motion);
    }
    if (finish.emission > 0 || motion) {
      const radius = Math.max(width, height, depth) * (finish.marked ? 1.23 : 0.9);
      lights.push({
        point: vertex(x, y, z, shelf, motion, false, bend),
        radius, opacity: finish.emission, phase: x + y + z, motion,
      });
    }
  }

  function sphere(x, y, z, radius, tone, index, shelf, restingY) {
    if (restingY !== undefined) {
      objects.push({ point: vertex(x, restingY + 1.5, z, shelf), radius, shadow: true, depth: 0 });
    }
    const capWidth = metalCapWidth(radius);
    const capY = y + radius + capWidth * 0.25;
    ballBounds.push({ x, y, z, radius }, { x, y: capY, z, radius: capWidth * 0.65 });
    objects.push({
      point: vertex(x, y, z, shelf),
      crown: vertex(x, capY, z, shelf),
      radius, capWidth, tone, index, depth: 0,
    });
    if (tone === 'yellow' && radius >= 20) {
      lights.push({ point: vertex(x, y, z, shelf), radius: radius * 1.7, opacity: 0.18, phase: index * 0.68 });
    }
  }

  function gem(x, y, z, size, level, phase) {
    ornamentBounds.push({ x, y, z, radius: size * 0.69, halfHeight: size, marked: false });
    const top = vertex(x, y + size, z, level);
    const bottom = vertex(x, y - size, z, level);
    const sides = 6;
    const rim = Array.from({ length: sides }, (_, index) => {
      const angle = phase + index / sides * TAU;
      return vertex(x + Math.cos(angle) * size * 0.69, y, z + Math.sin(angle) * size * 0.69, level);
    });
    for (let index = 0; index < sides; index += 1) {
      const angle = phase + (index + 0.5) / sides * TAU;
      const x = Math.cos(angle);
      const z = Math.sin(angle);
      const a = rim[index];
      const b = rim[(index + 1) % sides];
      face([b, a, top], index % 3 ? gemGold : gemSilver, { x, y: 0.56, z });
      face([bottom, a, b], index % 2 ? gemSilver : gemGold, { x, y: -0.56, z });
    }
  }

  function crystalBand(y, top, radius, tread, seed, level, bend, goldAmount = 0.1) {
    shellBands.push({ y, top, radius });
    const count = Math.max(8, Math.round(radius * TAU / 26));
    const phase = seeded(seed) * TAU;
    const section = Array.from({ length: count }, (_, tile) => {
      const angle = tile / count * TAU + phase;
      const x = Math.cos(angle);
      const z = Math.sin(angle);
      return {
        low: vertex(x * radius, y, z * radius, level, null, false, bend),
        high: vertex(x * radius, top, z * radius, level, null, false, bend),
        inside: vertex(x * tread, top, z * tread, level, null, false, bend),
      };
    });

    for (let tile = 0; tile < count; tile += 1) {
      const a = section[tile];
      const b = section[(tile + 1) % count];
      const angle = (tile + 0.5) / count * TAU + phase;
      const variation = seeded(seed * 27.1 + tile * 13.37);
      let finish = variation < 0.30 ? paleCrystal : variation < 0.53 ? tintedCrystal : crystal;
      if (variation > 1 - goldAmount) finish = variation > 1 - goldAmount * 0.19 ? goldTile : goldCrystal;
      face([b.low, a.low, a.high, b.high], finish, { x: Math.cos(angle), y: 0, z: Math.sin(angle) });
      face([a.inside, b.inside, b.high, a.high], finish, faceDirections[4]);
    }
  }

  for (let row = 0; row < 7; row += 1) {
    const y = row * 21 - 5;
    const bend = bendAnchor(y + 10);
    const radius = 65 + Math.max(0, row - 4) * 5 + Math.max(0, 3 - row) * 2;
    trunkRows.push(bend);
    crystalBand(y, y + 22, radius, radius - 7, 41 + row * 19, null, bend, 0.87 - row * 0.053);
  }
  lights.push({ point: vertex(0, 35, 38), radius: 132, opacity: 0.86, phase: 1.6 });

  const decorations = [
    { badges: [[0.97, 0.92, 63], [2.46, 0.94, 59]], balls: [
      [2.95, 0.94, 26, 22, 'gold'], [2.70, 0.89, 80, 31, 'gold'],
      [2.16, 0.92, 34, 27, 'platinum'], [1.58, 0.91, 57, 31, 'yellow'],
      [1.29, 0.89, 29, 19, 'platinum'], [0.67, 0.87, 67, 25, 'gold'], [0.40, 0.91, 31, 27, 'platinum'],
    ], gems: [[2.70, 0.90, 36, 15], [1.78, 0.94, 24, 19], [0.53, 0.90, 22, 15]] },
    { badges: [[2.29, 0.96, 59]], balls: [
      [2.95, 0.91, 31, 30, 'platinum'], [2.51, 0.85, 82, 20, 'gold'],
      [1.93, 0.92, 38, 34, 'yellow'], [1.45, 0.90, 71, 26, 'platinum'],
      [1.15, 0.95, 29, 25, 'gold'], [0.65, 0.84, 75, 35, 'yellow'], [0.26, 0.90, 37, 30, 'gold'],
    ], gems: [[2.81, 0.91, 64, 14], [1.57, 0.98, 23, 16], [0.57, 0.88, 30, 17]] },
    { badges: [[1.03, 0.96, 55]], balls: [
      [2.72, 0.92, 33, 27, 'gold'], [2.20, 0.86, 74, 25, 'platinum'],
      [1.74, 0.93, 34, 27, 'yellow'], [1.24, 0.87, 84, 18, 'platinum'],
      [0.53, 0.91, 45, 31, 'gold'], [0.09, 0.83, 35, 21, 'platinum'],
    ], gems: [[2.43, 0.92, 30, 13], [1.47, 0.94, 23, 16], [0.41, 0.90, 79, 13]] },
    { badges: [[2.21, 0.99, 55]], balls: [
      [2.72, 0.92, 28, 23, 'platinum'], [1.96, 0.87, 75, 19, 'gold'],
      [1.61, 0.93, 27, 24, 'gold'], [1.23, 0.91, 65, 20, 'yellow'],
      [0.65, 0.92, 32, 29, 'platinum'], [0.16, 0.84, 25, 18, 'gold'],
    ], gems: [[2.80, 0.89, 60, 12], [1.10, 0.96, 28, 14]] },
    { badges: [[1.39, 0.95, 44]], balls: [
      [2.77, 0.92, 45, 18, 'gold'], [2.22, 0.94, 24, 19, 'platinum'],
      [2.02, 0.63, 117, 18, 'gold'], [1.15, 0.66, 104, 21, 'platinum'],
      [0.62, 0.89, 23, 23, 'yellow'], [0.36, 0.63, 73, 16, 'platinum'],
    ], gems: [[2.51, 0.92, 25, 11], [0.43, 0.86, 54, 11]] },
  ];

  const featuredByShelf = [[1, 3], [2, 5], [0, 4], [2, 4], [3, 4]];
  for (const [index, shelf] of VOXEL_SHELVES.entries()) {
    const level = shelfLevels[index];
    const next = VOXEL_SHELVES[index + 1];
    const bandBase = shelf.y - 23;
    const insideRadius = shelf.radius - 23;
    const heightLimit = next ? next.y - 20 : 895;
    const endRadius = next ? next.radius - 10 : 9;
    const rows = Math.round((heightLimit - shelf.y) / 19);
    crystalBand(bandBase, shelf.y, shelf.radius, insideRadius - 2, index * 83 + 8, level, level.bend, 0.15);
    for (let row = 0; row < rows; row += 1) {
      const part = row / rows;
      const end = (row + 1) / rows;
      const y = shelf.y + (heightLimit - shelf.y) * part;
      const top = shelf.y + (heightLimit - shelf.y) * end + 0.35;
      const radius = insideRadius + (endRadius - insideRadius) * part;
      const tread = insideRadius + (endRadius - insideRadius) * end;
      crystalBand(y, top, radius, tread - 1, (index + 1) * 323 + row * 23, level, level.bend);
    }

    const { badges, balls, gems } = decorations[index];
    for (const [ballIndex, [angle, distance, rise, radius, tone]] of balls.entries()) {
      const reach = shelf.radius * distance;
      const y = shelf.y + rise;
      const key = index * 17 + ballIndex;
      if (featuredByShelf[index].includes(ballIndex)) {
        featuredBalls.push({
          angle, reach, y, radius, tone, key, level, shelf,
          top: next ? next.y - 23 : 899,
        });
      } else {
        sphere(Math.cos(angle) * reach, y, Math.sin(angle) * reach, radius, tone, key, level,
          rise < radius + 6 ? shelf.y : undefined);
      }
    }
    const occupied = [];
    for (const [angle, distance, size] of badges) {
      const reach = shelf.radius * distance;
      const x = Math.cos(angle) * reach;
      const z = Math.sin(angle) * reach;
      occupied.push({ x, z, radius: size * 0.60 });
      box(x, shelf.y + size / 2 + 5, z,
        size, size, size * 0.68, badgeMaterial, (angle - Math.PI / 2) * 0.33, { shelf: level });
    }
    for (const [angle, distance, rise, size] of gems) {
      const reach = shelf.radius * distance;
      gem(Math.cos(angle) * reach, shelf.y + rise, Math.sin(angle) * reach, size, level, angle);
    }

    const accents = accentLayout.map(({ angle, reach, finish, cool }, column) => {
      const direction = angle + (seeded(index * 83.1 + column * 7.7) - 0.5) * 0.25;
      const size = Math.min(34, 17 + shelf.radius * 0.038 + seeded(index * 23.2 + column * 9.1) * 7);
      const distance = shelf.radius * (0.82 + reach * 0.18);
      const radius = size * 0.65;
      // Move only resting positions that intersect the plaque or another small cube.
      const positions = Math.ceil(distance * TAU / 11);
      for (let position = 0; position < positions; position += 1) {
        const step = Math.ceil(position / 2) * (position % 2 ? -1 : 1);
        const facing = direction + step * TAU / positions;
        const x = Math.cos(facing) * distance;
        const z = Math.sin(facing) * distance;
        if (occupied.some((neighbor) => Math.hypot(x - neighbor.x, z - neighbor.z) < radius + neighbor.radius + 3)) {
          continue;
        }
        occupied.push({ x, z, radius });
        return { x, y: shelf.y + size / 2, z, angle: facing * 0.23, size, finish, cool };
      }
      return {
        x: Math.cos(direction) * distance, y: shelf.y + size / 2, z: Math.sin(direction) * distance,
        angle: direction * 0.23, size, finish, cool,
      };
    });

    accents.sort((first, second) => first.x - second.x);
    for (const { x, y, z, angle, size, finish, cool } of accents) {
      const motion = {
        x, y, z, index: accentCubes.length, cool,
        pose: { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, glow: 0 },
        rotation: new Float64Array(9),
        rotating: false,
      };
      accentCubes.push(motion);
      box(x, y, z, size, size, size, finish, angle, { motion, shelf: level });
      objects.push({
        point: vertex(x, shelf.y + 0.6, z, level, motion, true),
        radius: size * 0.5, shadow: true, depth: 0, motion,
      });
    }
  }

  const lower = VOXEL_SHELVES[0];
  const fringe = [27, 23, 29, 22, 32, 25, 31, 22, 25, 23, 28, 21, 29, 22, 26, 22, 25, 23, 28, 22];
  const hangingFinishes = ['gold', 'yellow', 'platinum', 'gold', 'yellow', 'disco', 'platinum', 'yellow'];
  for (const [index, radius] of fringe.entries()) {
    const angle = index * TAU / fringe.length + 0.01;
    const reach = lower.radius - 16;
    sphere(Math.cos(angle) * reach, lower.y - radius - 13, Math.sin(angle) * reach,
      radius, hangingFinishes[index % hangingFinishes.length], 97 + index, shelfLevels[0]);
  }

  function shellReach(y, radius) {
    let reach = 0;
    for (const band of shellBands) {
      const gap = Math.max(0, band.y - y, y - band.top);
      if (gap < radius) reach = Math.max(reach, band.radius + Math.sqrt(radius * radius - gap * gap));
    }
    return reach;
  }

  function decorationSpace(x, y, z, radius) {
    const room = radius + 1.8;
    for (const ball of ballBounds) {
      const minimum = room + ball.radius;
      const height = y - ball.y;
      if (Math.abs(height) >= minimum) continue;
      if ((x - ball.x) ** 2 + height ** 2 + (z - ball.z) ** 2 < minimum ** 2) return false;
    }
    for (const ornament of ornamentBounds) {
      const height = Math.max(0, Math.abs(y - ornament.y) - ornament.halfHeight);
      if (height >= room) continue;
      const distance = Math.max(0, Math.hypot(x - ornament.x, z - ornament.z) - ornament.radius);
      if (distance ** 2 + height ** 2 < room ** 2) return false;
    }
    return true;
  }

  const badgeViews = [0.06, 0.23, 0.43].map((yaw) => {
    const project = createVoxelProjection(yaw);
    const badges = ornamentBounds.filter(({ marked }) => marked).map((badge) => ({
      point: project(badge.x, badge.y, badge.z),
      halfFace: badge.halfHeight * 0.80,
    }));
    return { project, badges };
  });

  function clearsBadgeViews(x, y, z, radius) {
    for (const { project, badges } of badgeViews) {
      const center = project(x, y, z);
      for (const { point, halfFace } of badges) {
        if (center.depth + radius < point.depth - halfFace) continue;
        const xGap = Math.max(0, Math.abs(center.x - point.x) - halfFace * point.scale);
        const yGap = Math.max(0, Math.abs(center.y - point.y) - halfFace * point.scale);
        if (Math.hypot(xGap, yGap) < radius * center.scale + 2.5) return false;
      }
    }
    return true;
  }

  function ornamentPosition(angle, y, radius) {
    const capWidth = metalCapWidth(radius);
    const capY = y + radius + capWidth * 0.25;
    const capRadius = capWidth * 0.65;
    const reach = Math.max(shellReach(y, radius), shellReach(capY, capRadius)) - 0.55;
    const x = Math.cos(angle) * reach;
    const z = Math.sin(angle) * reach;
    if (!decorationSpace(x, y, z, radius) || !decorationSpace(x, capY, z, capRadius)) return null;
    if (!clearsBadgeViews(x, y, z, radius) || !clearsBadgeViews(x, capY, z, capRadius)) return null;
    return { x, y, z, radius };
  }

  function placeFeatured(ball) {
    for (const scale of [1.22, 1.16]) {
      const radius = ball.radius * scale;
      const minY = ball.shelf.y + radius * 0.45;
      const maxY = ball.top - radius * 0.72;
      for (const offsetY of [0, 14, -14, 29, -29]) {
        const y = clamp(ball.y + offsetY, minY, maxY);
        for (const spread of [0, 0.16, -0.16, 0.29, -0.29, 0.43, -0.43, 0.53, -0.53]) {
          const position = ornamentPosition(ball.angle + spread, y, radius);
          if (position) return position;
        }
      }
    }
    return { x: Math.cos(ball.angle) * ball.reach, y: ball.y, z: Math.sin(ball.angle) * ball.reach, radius: ball.radius };
  }

  for (const ball of featuredBalls) {
    const { x, y, z, radius } = placeFeatured(ball);
    sphere(x, y, z, radius, ball.tone, ball.key, ball.level, y - ball.shelf.y < radius + 6 ? ball.shelf.y : undefined);
  }

  const extraBallsPerShelf = [52, 43, 38, 30, 24];
  const extraTones = ['yellow', 'gold', 'platinum', 'yellow', 'gold', 'disco', 'yellow', 'platinum', 'gold', 'satin'];
  for (const [index, amount] of extraBallsPerShelf.entries()) {
    const shelf = VOXEL_SHELVES[index];
    const next = VOXEL_SHELVES[index + 1];
    const top = next ? next.y - 24 : 890;
    const frontCount = Math.round(amount * 0.72);
    for (let ornament = 0; ornament < amount; ornament += 1) {
      const seed = 369.1 + index * 631.7 + ornament * 51.29;
      const medium = ornament % 6 > 2;
      const size = ((medium ? 16.8 : 12.2) + seeded(seed) * (medium ? 4.2 : 4.4)) * (1 - index * 0.021);
      const front = ornament < frontCount;
      const slot = front ? ornament : ornament - frontCount;
      const arcCount = front ? frontCount : amount - frontCount;
      const rowCount = index === 4 ? 5 : 4;
      for (let attempt = 0; attempt < 140; attempt += 1) {
        const variation = seed + attempt * 19.19;
        const radius = size * (attempt < 90 ? 1 : 0.84);
        const minY = shelf.y - 7 + radius * 0.35;
        const maxY = top + 8 - radius * 0.62;
        const row = (slot + index * 2 + attempt) % rowCount;
        const y = minY + (row + seeded(variation + 25.31)) / rowCount * (maxY - minY);
        const spread = seeded(variation + 8.29);
        const arc = attempt < 16 ? clamp((slot + 0.5) / arcCount + (spread - 0.5) * 0.25) : spread;
        const angle = arc * Math.PI + (front ? -0.10 : Math.PI - 0.10);
        const position = ornamentPosition(angle, y, radius);
        if (!position) continue;
        const tone = extraTones[(ornament + index * 3) % extraTones.length];
        sphere(position.x, y, position.z, radius, tone, 200 + index * 64 + ornament, shelfLevels[index]);
        break;
      }
    }
  }

  const outerStar = 86;
  box(0, 903, 0, 9.5, 23, 9.5, bright, 0, { bend: crown });
  const innerStar = 35.5;
  const outline = Array.from({ length: 10 }, (_, index) => (
    { angle: index * TAU / 10, radius: index % 2 ? innerStar : outerStar }
  ));
  const unit = 10.4;
  for (let row = -7; row <= 8; row += 1) {
    for (let column = -8; column <= 8; column += 1) {
      const x = column * unit;
      const rise = row * unit;
      const angle = (Math.atan2(x, rise) + TAU) % TAU;
      const segment = Math.floor(angle / TAU * outline.length);
      const a = outline[segment];
      const b = outline[(segment + 1) % outline.length];
      const finishAngle = (segment + 1) * TAU / outline.length;
      const edgeRadius = a.radius * b.radius * Math.sin(TAU / outline.length) /
        (b.radius * Math.sin(finishAngle - angle) + a.radius * Math.sin(angle - a.angle));
      if (Math.hypot(x, rise) > edgeRadius + (column === 0 || row < 0 ? 2.2 : 1.3)) continue;
      const core = seeded(column * 21.13 + row * 13.44) > 0.79;
      box(x, 967 + rise, 3 + seeded(column * 6.1 + row * 2.16) * 3, unit - 0.32, unit - 0.32,
        core ? 17 : 13, core ? starBright : starGold, 0, { bend: crown });
    }
  }
  lights.push({ point: vertex(0, 967, 0, null, null, false, crown), radius: 153, opacity: 0.65, phase: 1.6 });
  return { vertices, faces, objects, lights, accentCubes, shelfLevels, trunkRows, crown };
}

function boundedPoseValue(value, minimum, maximum) {
  return Number.isFinite(value) ? clamp(value, minimum, maximum) : 0;
}

function updateCubePose(cube, poseCube) {
  const { x, y, z, index, pose, rotation } = cube;
  pose.x = pose.y = pose.z = pose.yaw = pose.pitch = pose.roll = pose.glow = 0;
  poseCube?.(y, x, z, index, pose);
  pose.x = boundedPoseValue(pose.x, -MAX_CUBE_OFFSET, MAX_CUBE_OFFSET);
  pose.y = boundedPoseValue(pose.y, 0, MAX_CUBE_LIFT);
  pose.z = boundedPoseValue(pose.z, -MAX_CUBE_OFFSET, MAX_CUBE_OFFSET);
  pose.yaw = boundedPoseValue(pose.yaw, -Math.PI, Math.PI);
  pose.pitch = boundedPoseValue(pose.pitch, -Math.PI, Math.PI);
  pose.roll = boundedPoseValue(pose.roll, -Math.PI, Math.PI);
  pose.glow = boundedPoseValue(pose.glow, 0, 1);
  cube.rotating = pose.yaw !== 0 || pose.pitch !== 0 || pose.roll !== 0;
  if (!cube.rotating) return;

  // Compose local roll, pitch, and yaw into one rigid rotation per cube.
  const sinYaw = Math.sin(pose.yaw);
  const cosYaw = Math.cos(pose.yaw);
  const sinPitch = Math.sin(pose.pitch);
  const cosPitch = Math.cos(pose.pitch);
  const sinRoll = Math.sin(pose.roll);
  const cosRoll = Math.cos(pose.roll);
  rotation[0] = cosYaw * cosRoll - sinYaw * sinPitch * sinRoll;
  rotation[1] = -cosYaw * sinRoll - sinYaw * sinPitch * cosRoll;
  rotation[2] = -sinYaw * cosPitch;
  rotation[3] = cosPitch * sinRoll;
  rotation[4] = cosPitch * cosRoll;
  rotation[5] = -sinPitch;
  rotation[6] = sinYaw * cosRoll + cosYaw * sinPitch * sinRoll;
  rotation[7] = -sinYaw * sinRoll + cosYaw * sinPitch * cosRoll;
  rotation[8] = cosYaw * cosPitch;
}

function updateShelfPose(shelf, poseShelf) {
  const { pose, index, worldY } = shelf;
  pose.y = pose.yaw = pose.glow = pose.scan = pose.scanShade = 0;
  poseShelf?.(index, worldY, pose);
  pose.y = boundedPoseValue(pose.y, -MAX_SHELF_DROP, MAX_SHELF_LIFT);
  pose.yaw = boundedPoseValue(pose.yaw, -Math.PI, Math.PI);
  pose.glow = boundedPoseValue(pose.glow, 0, 1);
  pose.scan = boundedPoseValue(pose.scan, 0, 1);
  pose.scanShade = boundedPoseValue(pose.scanShade, 0, 1);
  shelf.moving = pose.y !== 0 || pose.yaw !== 0;
  shelf.sine = Math.sin(pose.yaw);
  shelf.cosine = Math.cos(pose.yaw);
}

function updateBend(anchor, y, bendAt) {
  const { pose } = anchor;
  pose.x = pose.sine = 0;
  pose.cosine = 1;
  bendAt(y, pose);

  if (!Number.isFinite(pose.x)) pose.x = 0;
  const magnitude = Math.hypot(pose.sine, pose.cosine);
  if (Number.isFinite(magnitude) && magnitude > 1e-5) {
    pose.sine /= magnitude;
    pose.cosine /= magnitude;
  } else {
    pose.sine = 0;
    pose.cosine = 1;
  }
  anchor.y = y;
  anchor.rolling = pose.sine !== 0 || pose.cosine !== 1;
  anchor.moving = pose.x !== 0 || anchor.rolling;
}

function projectVertex(project, vertex, bending) {
  const { x, y, z, point, motion, ground } = vertex;
  let worldX = x;
  let worldY = y;
  let worldZ = z;

  if (motion) {
    const { pose, rotation } = motion;
    if (ground || !motion.rotating) {
      worldX += pose.x;
      worldY += ground ? 0 : pose.y;
      worldZ += pose.z;
    } else {
      const localX = x - motion.x;
      const localY = y - motion.y;
      const localZ = z - motion.z;
      worldX = motion.x + pose.x + rotation[0] * localX + rotation[1] * localY + rotation[2] * localZ;
      worldY = motion.y + pose.y + rotation[3] * localX + rotation[4] * localY + rotation[5] * localZ;
      worldZ = motion.z + pose.z + rotation[6] * localX + rotation[7] * localY + rotation[8] * localZ;
    }
  }
  const { shelf } = point;
  if (shelf?.moving) {
    // Apply the shared shelf transform after its children's independent poses.
    const turnedX = worldX * shelf.cosine - worldZ * shelf.sine;
    worldZ = worldX * shelf.sine + worldZ * shelf.cosine;
    worldX = turnedX;
    worldY += shelf.pose.y;
  }
  const bend = bending ? point.bend : null;
  if (bend?.moving) {
    const { x, sine, cosine } = bend.pose;
    const rise = worldY - bend.y;
    const movedX = x + worldX * cosine - rise * sine;
    worldY = bend.y + worldX * sine + rise * cosine;
    worldX = movedX;
  }
  project(worldX, worldY, worldZ, point);
}

function updateFaceGeometry(face, bending) {
  const { points, normal, motion, shelf } = face;
  const bend = bending ? face.bend : null;
  const [a, b, c] = points;
  const area = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const glass = face.finish.glass;
  if (Math.abs(area) < 0.001 || (area >= 0 && (!glass || glass.surfaceOnly))) return false;
  face.rear = area >= 0;
  let depth = 0;
  for (const point of points) depth += point.depth;
  face.depth = depth / points.length;
  if (motion?.rotating || shelf?.pose.yaw || bend?.rolling) {
    let nx = normal.x;
    let ny = normal.y;
    let nz = normal.z;
    if (motion?.rotating) {
      const r = motion.rotation;
      nx = r[0] * normal.x + r[1] * normal.y + r[2] * normal.z;
      ny = r[3] * normal.x + r[4] * normal.y + r[5] * normal.z;
      nz = r[6] * normal.x + r[7] * normal.y + r[8] * normal.z;
    }
    if (shelf?.pose.yaw) {
      const turnedX = nx * shelf.cosine - nz * shelf.sine;
      nz = nx * shelf.sine + nz * shelf.cosine;
      nx = turnedX;
    }
    if (bend?.rolling) {
      const { sine, cosine } = bend.pose;
      const rolledX = nx * cosine - ny * sine;
      ny = nx * sine + ny * cosine;
      nx = rolledX;
    }
    face.shade = surfaceShade(nx, ny, nz);
  } else {
    face.shade = face.originalShade;
  }
  return true;
}

function paintMetal(context, object, sprites, caps, yaw, reflectionLight) {
  const { point, crown, radius, capWidth, tone, index } = object;
  const size = point.scale * radius;
  const cap = caps[tone === 'platinum' || tone === 'disco' ? 1 : 0];
  const capSize = capWidth * crown.scale;
  context.drawImage(cap, crown.x - capSize * 0.5, crown.y - capSize * 0.41, capSize, capSize * 0.82);
  const reflection = (yaw + (point.shelf?.pose.yaw ?? 0)) * 2.45 + index * 0.68;
  const step = Math.floor(reflection);
  const phase = ((step % 4) + 4) % 4;
  context.drawImage(sprites[tone][phase], point.x - size, point.y - size, size * 2, size * 2);
  context.globalAlpha = reflection - step;
  context.drawImage(sprites[tone][(phase + 1) % 4], point.x - size, point.y - size, size * 2, size * 2);
  context.globalAlpha = 1;
  context.beginPath();
  context.arc(point.x, point.y, size - 0.4, 0, TAU);
  const scan = point.shelf?.pose.scan ?? 0;
  const scanShade = point.shelf?.pose.scanShade ?? 0;
  if (scan > 0 || scanShade > 0) {
    context.save();
    context.clip();
    context.globalAlpha = scan > 0 ? scan * 0.32 : scanShade;
    context.fillStyle = scan > 0 ? '#eaf4ff' : '#100d22';
    context.fill();
    if (scan > 0) {
      context.globalAlpha = scan * 0.72;
      const spread = size * 1.78;
      context.drawImage(reflectionLight, point.x - size * 0.68, point.y - size * 1.18, spread, spread);
    }
    context.restore();
  }
  context.strokeStyle = tone === 'gold' || tone === 'satin' || tone === 'yellow' ? '#fff4abaf' : '#f7fbffb5';
  context.lineWidth = 0.92;
  context.stroke();
}

const faceCorners = [[0, 0], [1, 0], [1, 1], [0, 1]];
const quadTriangles = [0, 1, 2, 0, 2, 3];
const singleTriangle = [0, 1, 2];
const vertexComponents = [3, 4, 4, 2, 1];
const vertexSize = 14;

const depthVertexSource = `#version 300 es
  layout(location = 0) in vec3 point;
  layout(location = 1) in vec4 tile;
  layout(location = 2) in vec4 effects;
  layout(location = 3) in vec2 local;
  layout(location = 4) in float glow;
  out vec4 texturePoint;
  out vec2 localPoint;
  flat out vec4 surfaceEffects;
  flat out float accentGlow;
  flat out float centerDistance;
  void main() {
    float distance = point.z;
    vec2 screen = point.xy * vec2(2.0 / 720.0, -2.0 / 1280.0) + vec2(-1.0, 1.0);
    gl_Position = vec4(screen * distance, distance - 1.0, distance);
    texturePoint = tile;
    localPoint = local;
    surfaceEffects = effects;
    accentGlow = glow;
    centerDistance = distance;
  }
`;

const depthFragmentSource = `#version 300 es
  precision highp float;
  uniform sampler2D atlas;
  in vec4 texturePoint;
  in vec2 localPoint;
  flat in vec4 surfaceEffects;
  flat in float accentGlow;
  flat in float centerDistance;
  out vec4 pixel;
  void main() {
    vec4 paint = texture(atlas, texturePoint.xy);
    if (surfaceEffects.y > 0.0) {
      paint = mix(paint, texture(atlas, texturePoint.zw), surfaceEffects.y);
    }
    if (accentGlow < 0.0) paint.a *= 1.0 + accentGlow;
    if (paint.a < 0.022) discard;

    gl_FragDepth = gl_FragCoord.z;
    if (surfaceEffects.x > 0.0) {
      vec2 sphere = localPoint * 2.0 - 1.0;
      float surface = 1.0 - dot(sphere, sphere);
      if (surface < 0.0) discard;
      float distance = centerDistance - sqrt(surface) * surfaceEffects.x;
      gl_FragDepth = 1.0 - 0.5 / distance;
    }

    vec3 color = mix(paint.rgb, vec3(1.0, 0.87, 0.45), max(0.0, accentGlow) * 0.28);
    color = mix(color, vec3(0.06, 0.05, 0.13), surfaceEffects.w);
    color = mix(color, vec3(0.92, 0.96, 1.0), surfaceEffects.z);
    pixel = vec4(color * paint.a, paint.a);
  }
`;

function createTextureAtlas(model, spheres, caps, shadow) {
  const canvas = document.createElement('canvas');
  const size = canvas.width = canvas.height = 2048;
  const context = canvas.getContext('2d');
  context.lineJoin = 'round';
  let x = 2;
  let y = 2;
  let rowHeight = 0;

  function pack(width, height, paintTile) {
    if (x + width + 2 > size) {
      x = 2;
      y += rowHeight + 4;
      rowHeight = 0;
    }
    if (y + height + 2 > size) throw new RangeError('Tree texture atlas is full');
    context.save();
    context.translate(x, y);
    context.beginPath();
    context.rect(0, 0, width, height);
    context.clip();
    paintTile(context);
    context.restore();
    const tile = {
      u: [(x + 0.5) / size, (x + width - 0.5) / size],
      v: [(y + 0.5) / size, (y + height - 0.5) / size],
    };
    x += width + 4;
    rowHeight = Math.max(rowHeight, height);
    return tile;
  }

  const sprite = (image) => pack(image.width, image.height, (context) => context.drawImage(image, 0, 0));
  const metal = Object.fromEntries(Object.entries(spheres).map(([tone, images]) => [tone, images.map(sprite)]));
  const metalCaps = caps.map(sprite);
  const ground = sprite(shadow);
  const finishes = new Map();
  const tileSize = 64;
  const corners = faceCorners.map(([x, y]) => ({ x: x * tileSize, y: y * tileSize, worldY: 1 - y }));
  const markedCorners = [corners[3], corners[2], corners[1], corners[0]];
  const starScale = 4;
  const starCorners = corners.map((point) => ({ x: point.x / starScale, y: point.y / starScale }));

  for (const { finish } of model.faces) {
    if (finishes.has(finish)) continue;
    const bake = (kind, shade = 0) => pack(tileSize, tileSize, (context) => {
      const star = finish === starGold || finish === starBright;
      if (star) context.scale(starScale, starScale);
      const bareFace = {
        finish, shade, points: star ? starCorners : corners,
        rear: kind === 'rear', normal: { y: kind === 'top' ? 1 : 0 },
      };
      if (kind === 'mark') bareFace.points = markedCorners;
      paintFace(context, bareFace, 0);
    });
    const shades = (kind) => finish.colors.map((_, shade) => bake(kind, shade));
    finishes.set(finish, {
      side: shades(finish.marked ? 'mark' : 'side'),
      top: finish.glass ? shades('top') : null,
      rear: finish.glass && !finish.glass.surfaceOnly ? bake('rear') : null,
    });
  }
  return { canvas, finishes, metal, metalCaps, ground };
}

function createDepthRenderer(model, spheres, caps, shadow) {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: true, depth: true, premultipliedAlpha: true });
  if (!gl || gl.getParameter(gl.MAX_TEXTURE_SIZE) < 2048) return null;
  const vertices = new Float32Array((model.faces.length + model.objects.length * 2) * 6 * vertexSize);
  const translucent = [];
  let atlas;
  let programReady = false;
  let cursor = 0;

  function shader(type, source) {
    const handle = gl.createShader(type);
    gl.shaderSource(handle, source);
    gl.compileShader(handle);
    if (!gl.getShaderParameter(handle, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(handle));
    return handle;
  }

  function initialize() {
    const program = gl.createProgram();
    const vertex = shader(gl.VERTEX_SHADER, depthVertexSource);
    const fragment = shader(gl.FRAGMENT_SHADER, depthFragmentSource);
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, vertices.byteLength, gl.DYNAMIC_DRAW);
    let offset = 0;
    for (const [location, count] of vertexComponents.entries()) {
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, count, gl.FLOAT, false, vertexSize * 4, offset * 4);
      offset += count;
    }
    atlas ??= createTextureAtlas(model, spheres, caps, shadow);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas.canvas);
    gl.uniform1i(gl.getUniformLocation(program, 'atlas'), 0);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    programReady = gl.getError() === gl.NO_ERROR;
  }

  try {
    initialize();
  } catch {
    return null;
  }
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    programReady = false;
  });
  canvas.addEventListener('webglcontextrestored', () => {
    try { initialize(); } catch { programReady = false; }
  });

  function triangles(points, tile, scan, shade, glow, radius = 0, next = tile, mix = 0) {
    const indices = points.length === 4 ? quadTriangles : singleTriangle;
    for (const index of indices) {
      const { x, y, scale } = points[index];
      const [u, v] = faceCorners[index];
      vertices[cursor++] = x;
      vertices[cursor++] = y;
      vertices[cursor++] = 1 / scale;
      vertices[cursor++] = tile.u[u];
      vertices[cursor++] = tile.v[v];
      vertices[cursor++] = next.u[u];
      vertices[cursor++] = next.v[v];
      vertices[cursor++] = radius / FOCAL_DISTANCE;
      vertices[cursor++] = mix;
      vertices[cursor++] = scan;
      vertices[cursor++] = shade;
      vertices[cursor++] = u;
      vertices[cursor++] = v;
      vertices[cursor++] = glow;
    }
  }

  function rectangle(x, y, width, height, scale) {
    return [
      { x, y, scale }, { x: x + width, y, scale },
      { x: x + width, y: y + height, scale }, { x, y: y + height, scale },
    ];
  }

  function appendPlane(face, shineAt) {
    const { finish, normal, shelf, rear } = face;
    const poseGlow = face.motion?.pose.glow ?? 0;
    const light = Math.max(shineAt(face.worldY), poseGlow, shelf?.pose.glow ?? 0);
    const shade = face.shade + Math.round(light * (finish.emission ? 4 : 2.3));
    const finishTiles = atlas.finishes.get(finish);
    const tile = rear ? finishTiles.rear : (normal.y > 0.4 ? finishTiles.top ?? finishTiles.side : finishTiles.side)[shade];
    let points = face.points;
    if (!rear && finish.marked && Math.abs(normal.y) < 0.4) {
      const [a, b, c, d] = points;
      points = a.worldY === b.worldY ? [d, c, b, a] : [c, b, a, d];
    }
    const scan = (shelf?.pose.scan ?? 0) * (finish.marked ? 0.29 : 0.56);
    triangles(points, tile, scan, shelf?.pose.scanShade ?? 0, poseGlow);
  }

  function appendBall({ point, crown, radius, capWidth, tone, index }, yaw) {
    const silver = tone === 'platinum' || tone === 'disco';
    const size = radius * point.scale;
    const cap = capWidth * crown.scale;
    const scan = (point.shelf?.pose.scan ?? 0) * 0.32;
    const shade = point.shelf?.pose.scanShade ?? 0;
    const reflection = (yaw + (point.shelf?.pose.yaw ?? 0)) * 2.45 + index * 0.68;
    const step = Math.floor(reflection);
    const phase = ((step % 4) + 4) % 4;
    const frames = atlas.metal[tone];
    triangles(rectangle(crown.x - cap / 2, crown.y - cap * 0.41, cap, cap * 0.82, crown.scale),
      atlas.metalCaps[Number(silver)], scan, shade, 0);
    triangles(rectangle(point.x - size, point.y - size, size * 2, size * 2, point.scale),
      frames[phase], scan, shade, 0, radius, frames[(phase + 1) % 4], reflection - step);
  }

  function flush() {
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, vertices, 0, cursor);
    gl.drawArrays(gl.TRIANGLES, 0, cursor / vertexSize);
    cursor = 0;
  }

  function draw(target, surfaces, yaw, shineAt) {
    if (!programReady || gl.isContextLost()) return false;
    if (canvas.width !== target.width || canvas.height !== target.height) {
      canvas.width = target.width;
      canvas.height = target.height;
    }
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    translucent.length = 0;

    for (const surface of surfaces) {
      if (surface.tone) {
        appendBall(surface, yaw);
      } else if (surface.shadow || surface.rear ||
        (surface.finish.glass && !surface.finish.glass.surfaceOnly && !surface.finish.marked)) {
        translucent.push(surface);
      } else {
        appendPlane(surface, shineAt);
      }
    }
    flush();

    // Let solid geometry occlude the faint rear glass faces and soft contact shadows.
    gl.enable(gl.BLEND);
    gl.depthMask(false);
    translucent.sort((first, second) => first.depth - second.depth);
    for (const surface of translucent) {
      if (surface.shadow) {
        const { point } = surface;
        const radius = surface.radius * point.scale * 1.24;
        const height = radius * 0.35;
        const fade = (surface.motion?.pose.y ?? 0) / MAX_CUBE_LIFT * 0.73;
        triangles(rectangle(point.x - radius, point.y - height, radius * 2, height * 2, point.scale),
          atlas.ground, 0, 0, -fade);
      } else {
        appendPlane(surface, shineAt);
      }
    }
    flush();
    return true;
  }

  return { canvas, draw };
}

export function createVoxelTree() {
  const model = buildModel();
  const visible = [];
  const light = makeGlow('255,218,23');
  const starLight = makeGlow('255,232,44');
  const coolLight = makeGlow('175,208,255');
  const flashLight = makeGlow('255,247,205');
  const contactShade = makeGlow('32,30,39', 0.58);
  const phases = [-0.29, -0.1, 0.12, 0.32];
  const sprites = Object.fromEntries(['gold', 'satin', 'yellow', 'platinum', 'disco'].map(
    (tone) => [tone, phases.map((phase) => makeMetalSphere(tone, phase))],
  ));
  const caps = [makeMetalCap(false), makeMetalCap(true)];
  const depth = createDepthRenderer(model, sprites, caps, contactShade);
  const layer = document.createElement('canvas');
  const paint = layer.getContext('2d');
  let resolution = 0;
  let previousTime = -Infinity;
  let previousYaw = 0;
  let previousEnergy = 0;
  let previousPose = null;
  let previousShelfPose = null;
  let previousShine = null;
  let previousBend = null;

  function render(time, energy, yaw, poseCube, poseShelf, shine, bendAt) {
    const project = createVoxelProjection(yaw);
    const lightByHeight = new Map();
    function shineAt(worldY) {
      if (!shine) return 0;
      const sampleY = Math.round(worldY / 8) * 8;
      let level = lightByHeight.get(sampleY);
      if (level === undefined) {
        const signal = shine(sampleY);
        level = Number.isFinite(signal) ? clamp(signal) : 0;
        lightByHeight.set(sampleY, level);
      }
      return level;
    }

    for (const shelf of model.shelfLevels) updateShelfPose(shelf, poseShelf);
    for (const cube of model.accentCubes) updateCubePose(cube, poseCube);
    if (bendAt) {
      for (const row of model.trunkRows) updateBend(row, row.y, bendAt);
      for (const shelf of model.shelfLevels) updateBend(shelf.bend, shelf.worldY + shelf.pose.y, bendAt);
      updateBend(model.crown, model.crown.y, bendAt);
    }

    const bending = Boolean(bendAt);
    for (const vertex of model.vertices) projectVertex(project, vertex, bending);
    visible.length = 0;
    for (const plane of model.faces) {
      if (updateFaceGeometry(plane, bending)) visible.push(plane);
    }
    for (const object of model.objects) {
      object.depth = object.point.depth;
      visible.push(object);
    }
    paint.clearRect(0, 0, WIDTH, HEIGHT);
    paint.globalCompositeOperation = 'source-over';
    paint.lineJoin = 'round';
    if (depth?.draw(layer, visible, yaw, shineAt)) {
      paint.drawImage(depth.canvas, 0, 0, WIDTH, HEIGHT);
    } else {
      // Approximate the ornament's visible hemisphere when a depth buffer is unavailable.
      const depthOf = (surface) => surface.depth + (surface.tone ? surface.radius * 0.64 : 0);
      visible.sort((first, second) => depthOf(first) - depthOf(second));
      for (const surface of visible) {
        if (surface.shadow) {
          const { point } = surface;
          const radius = surface.radius * point.scale * 1.24;
          const height = radius * 0.35;
          paint.globalAlpha = 1 - (surface.motion?.pose.y ?? 0) / MAX_CUBE_LIFT * 0.73;
          paint.drawImage(contactShade, point.x - radius, point.y - height, radius * 2, height * 2);
          paint.globalAlpha = 1;
        } else if (surface.tone) {
          paintMetal(paint, surface, sprites, caps, yaw, flashLight);
        } else {
          const poseLight = Math.max(surface.motion?.pose.glow ?? 0, surface.shelf?.pose.glow ?? 0);
          paintFace(paint, surface, surface.rear ? 0 : Math.max(shineAt(surface.worldY), poseLight));
        }
      }
    }

    paint.globalCompositeOperation = 'screen';
    for (const lamp of model.lights) {
      const shine = Math.max(shineAt(lamp.point.worldY), lamp.point.shelf?.pose.glow ?? 0);
      const poseLight = lamp.motion?.pose.glow ?? 0;
      const opacity = lamp.opacity + poseLight * 0.93;
      if (opacity <= 0.005) continue;
      const radius = lamp.radius * lamp.point.scale * (1 + poseLight * 0.64 + shine * 0.11);
      const pulse = 0.91 + 0.09 * Math.sin(time * 2.2 + lamp.phase);
      const alpha = clamp(opacity * pulse * (0.61 + energy * 0.39 + shine * 0.58));
      paint.globalAlpha = alpha;
      const bloom = lamp.radius >= 110 ? starLight : lamp.motion?.cool && poseLight < 0.27 ? coolLight : light;
      paint.drawImage(bloom,
        lamp.point.x - radius, lamp.point.y - radius, radius * 2, radius * 2);
      if (poseLight > 0.54) {
        const inner = radius * 0.68;
        paint.globalAlpha = alpha * (poseLight - 0.54) / 0.46 * 0.78;
        paint.drawImage(flashLight,
          lamp.point.x - inner, lamp.point.y - inner, inner * 2, inner * 2);
      }
    }
    paint.globalAlpha = 1;
    paint.globalCompositeOperation = 'source-over';
  }

  function draw(context, {
    time = 0, animationTime = time, energy = 0, yaw = 0, detail = 1, poseCube, poseShelf, shine, bendAt,
  } = {}) {
    const motion = typeof poseCube === 'function' ? poseCube : null;
    const levelMotion = typeof poseShelf === 'function' ? poseShelf : null;
    const illumination = typeof shine === 'function' ? shine : null;
    const bend = typeof bendAt === 'function' ? bendAt : null;
    const targetResolution = detail < 0.73 ? 1 : 1.5;
    if (resolution !== targetResolution) {
      resolution = targetResolution;
      layer.width = Math.round(WIDTH * resolution);
      layer.height = Math.round(HEIGHT * resolution);
      paint.setTransform(resolution, 0, 0, resolution, 0, 0);
      previousTime = -Infinity;
    }

    const changedEffects = Boolean(motion) !== Boolean(previousPose)
      || Boolean(levelMotion) !== Boolean(previousShelfPose)
      || Boolean(illumination) !== Boolean(previousShine)
      || Boolean(bend) !== Boolean(previousBend)
      || (time === previousTime && (
        motion !== previousPose || levelMotion !== previousShelfPose
        || illumination !== previousShine || bend !== previousBend
      ));
    if (time - previousTime >= 1 / VOXEL_FRAME_RATE || time < previousTime || changedEffects
      || Math.abs(yaw - previousYaw) > 0.022 || Math.abs(energy - previousEnergy) > 0.09) {
      render(animationTime, clamp(energy), yaw, motion, levelMotion, illumination, bend);
      previousTime = time;
      previousYaw = yaw;
      previousEnergy = energy;
      previousPose = motion;
      previousShelfPose = levelMotion;
      previousShine = illumination;
      previousBend = bend;
    }
    context.drawImage(layer, 0, 0, WIDTH, HEIGHT);
  }

  return { draw };
}
