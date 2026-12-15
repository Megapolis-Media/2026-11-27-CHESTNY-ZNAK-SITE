const TAU = Math.PI * 2;
const BANDS = 12;
const GOLD = '#ffdc08';
const IVORY = '#fffbd1';
const SPECTRUM_GLASS = [
  { front: '#ffd719', top: '#fffcbf', side: '#b88a30' },
  { front: '#ffe40d', top: '#fffecf', side: '#c69a39' },
  { front: '#fff222', top: '#ffffeb', side: '#d1a842' },
];
const SPECTRUM_REFLECTION = { front: '#c7ced9', top: '#fbfdff', side: '#919cae' };
const BAND_EDGES = Array.from({ length: BANDS + 1 }, (_, index) => 54 * (8600 / 54) ** (index / BANDS));
const ORBIT_SPECKS = Array.from({ length: 54 }, (_, index) => {
  const seed = Math.sin((index + 1) * 127.1) * 43758.5453;
  const y = 1 - (index + 0.5) * 2 / 54;
  const radial = Math.sqrt(1 - y * y);
  const angle = index * 2.399963;
  return { x: Math.cos(angle) * radial, y, z: Math.sin(angle) * radial, tint: seed - Math.floor(seed) };
});
const ORB_SEGMENTS = 68;
const ORB_LONGITUDES = Array.from({ length: ORB_SEGMENTS + 1 }, (_, index) => {
  const angle = index * TAU / ORB_SEGMENTS;
  return { angle, sine: Math.sin(angle), cosine: Math.cos(angle) };
});
const ORB_LATITUDES = [-60, -39, -19, 0, 19, 39, 60].map((degrees) => {
  const latitude = degrees * Math.PI / 180;
  return orbCurve((progress) => spherePoint(latitude, progress * TAU));
});
const ORB_MERIDIANS = Array.from({ length: 9 }, (_, index) => (
  orbCurve((progress) => spherePoint((progress - 0.5) * Math.PI, index * TAU / 9))
));
const ORB_MIST = [
  [-0.66, -2.4, 0.73, '246,173,39'],
  [0.16, -0.5, 0.59, '255,212,105'],
  [0.72, 0.7, 0.65, '227,159,47'],
  [-0.23, 2.4, 0.48, '255,228,147'],
];

function spherePoint(latitude, longitude) {
  const radius = Math.cos(latitude);
  return [Math.cos(longitude) * radius, -Math.sin(latitude), Math.sin(longitude) * radius];
}

function orbCurve(pointAt) {
  const points = new Float32Array((ORB_SEGMENTS + 1) * 3);
  for (let index = 0; index <= ORB_SEGMENTS; index++) points.set(pointAt(index / ORB_SEGMENTS), index * 3);
  return points;
}

const clamp = (value, min = 0, max = 1) => Math.min(max, Math.max(min, value));

function follow(value, target, elapsed, attack, release = attack) {
  return value + (target - value) * (1 - Math.exp(-elapsed * (target > value ? attack : release)));
}

function bandMagnitude(frequency, binsPerHertz, lower, upper) {
  const first = Math.max(1, Math.floor(lower * binsPerHertz));
  const end = Math.min(frequency.length, Math.max(first + 1, Math.ceil(upper * binsPerHertz)));
  let sum = 0;
  let peak = 0;
  for (let bin = first; bin < end; bin++) {
    const value = frequency[bin];
    peak = Math.max(peak, value);
    sum += value * value;
  }
  return first < end ? (0.67 * peak + 0.33 * Math.sqrt(sum / (end - first))) / 255 : 0;
}

function updateMeter(meter, audio, elapsed, reducedMotion, spectrumMode) {
  const frequency = audio?.frequency;
  const binsPerHertz = frequency?.length && audio.sampleRate > 0 ? frequency.length * 2 / audio.sampleRate : 0;
  const attack = reducedMotion ? 5 : 20;
  const release = reducedMotion ? 3.8 : 8;
  const bandAttack = !reducedMotion && spectrumMode ? 30 : attack;
  const bandRelease = !reducedMotion && spectrumMode ? 10 : release;
  const level = Math.sqrt(clamp(Number(audio?.level) || 0));
  meter.energy = follow(meter.energy, level, elapsed, attack, release);

  for (let index = 0; index < BANDS; index++) {
    const strength = binsPerHertz
      ? bandMagnitude(frequency, binsPerHertz, BAND_EDGES[index], BAND_EDGES[index + 1]) : 0;
    meter.bands[index] = follow(meter.bands[index], strength, elapsed, bandAttack, bandRelease);
    meter.peaks[index] = Math.max(meter.bands[index], meter.peaks[index] - elapsed * (reducedMotion ? 0.95 : 0.66));
  }

  meter.bass = follow(meter.bass, binsPerHertz ? bandMagnitude(frequency, binsPerHertz, 49, 225) : 0, elapsed, attack, release);
  meter.mid = follow(meter.mid, binsPerHertz ? bandMagnitude(frequency, binsPerHertz, 225, 2100) : 0, elapsed, attack, release);
  meter.treble = follow(meter.treble, binsPerHertz ? bandMagnitude(frequency, binsPerHertz, 2100, 9000) : 0, elapsed, attack, release);

}

function glow(ctx, x, y, radius, color, alpha) {
  if (alpha < 0.003) return;
  const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
  gradient.addColorStop(0, `rgba(${color},0.82)`);
  gradient.addColorStop(0.39, `rgba(${color},0.28)`);
  gradient.addColorStop(1, `rgba(${color},0)`);
  ctx.globalAlpha = alpha;
  ctx.fillStyle = gradient;
  ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
}

function square(ctx, x, y, size) {
  ctx.fillRect(Math.round(x - size / 2), Math.round(y - size / 2), size, size);
}

function spectrumCells(value, rows) {
  return clamp((value - 0.016) / 0.984) ** 0.54 * rows;
}

function spectrumBand(values, column, columns) {
  if (columns === values.length) return values[column];

  const start = column * values.length / columns;
  const end = (column + 1) * values.length / columns;
  let peak = 0;
  let sum = 0;
  for (let bin = Math.floor(start); bin < Math.ceil(end); bin++) {
    const overlap = Math.min(end, bin + 1) - Math.max(start, bin);
    peak = Math.max(peak, values[bin]);
    sum += values[bin] * overlap;
  }
  return peak * 0.60 + sum / (end - start) * 0.40;
}

function drawSpectrumCube(ctx, centerX, centerY, size, glass, alpha) {
  const depthX = size * 0.30;
  const depthY = size * 0.34;
  const left = centerX - (size + depthX) / 2;
  const top = centerY - (size - depthY) / 2;
  const right = left + size;
  const bottom = top + size;

  ctx.globalAlpha = alpha;
  ctx.fillStyle = glass.side;
  ctx.beginPath();
  ctx.moveTo(right, top);
  ctx.lineTo(right + depthX, top - depthY);
  ctx.lineTo(right + depthX, bottom - depthY);
  ctx.lineTo(right, bottom);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = glass.top;
  ctx.beginPath();
  ctx.moveTo(left, top);
  ctx.lineTo(left + depthX, top - depthY);
  ctx.lineTo(right + depthX, top - depthY);
  ctx.lineTo(right, top);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = glass.front;
  ctx.fillRect(left, top, size, size);
  ctx.globalAlpha = alpha * 0.6;
  ctx.fillStyle = glass.top;
  ctx.fillRect(left, top, size, Math.max(.55, size * .12));
}

function drawSpectrumFlank(ctx, width, height, meter, opacity, side) {
  const span = Math.min(width * 0.216, height * 0.145);
  const columns = clamp(Math.floor(span / 5.3), 6, BANDS);
  const step = span / columns;
  const size = step * 0.66;
  const pitch = size * 1.56;
  const start = side === 1 ? width * 0.023 : width * 0.977;
  const baseline = Math.round(height * 0.421);
  const rows = clamp(Math.floor(height * 0.121 / pitch), 6, 16);
  const brightness = opacity * (0.91 + meter.energy * 0.09);
  ctx.globalCompositeOperation = 'screen';
  glow(ctx, start + side * span * .5, baseline - span * .17, span * .7, '255,221,0', meter.energy * opacity * .27);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = opacity * (.16 + meter.energy * .68);
  ctx.fillStyle = '#ffeb38';
  ctx.fillRect(side > 0 ? start : start - span, baseline + size * .77, span, Math.max(.7, size * .17));

  for (let column = 0; column < columns; column++) {
    const center = start + side * (column + 0.5) * step;
    const glass = SPECTRUM_GLASS[Math.floor(column * SPECTRUM_GLASS.length / columns)];
    const filled = spectrumCells(spectrumBand(meter.bands, column, columns), rows);
    const reflected = Math.min(4, Math.max(0, (filled - 1) * 0.34));
    const peak = spectrumCells(spectrumBand(meter.peaks, column, columns), rows);

    for (let row = 1; row <= Math.ceil(reflected); row++) {
      const coverage = clamp(reflected - row + 1);
      const alpha = brightness * coverage * (0.68 - 0.40 * row / (reflected + 1));
      drawSpectrumCube(ctx, center, baseline + (row + .29) * pitch, size, SPECTRUM_REFLECTION, alpha);
    }

    for (let row = 0; row < Math.ceil(filled); row++) {
      const coverage = clamp(filled - row);
      const alpha = brightness * coverage * (0.89 + 0.11 * row / rows);
      drawSpectrumCube(ctx, center, baseline - row * pitch, size, glass, alpha);
    }

    if (peak - filled > 0.85) {
      const alpha = brightness * clamp((peak - filled - 0.85) * 0.55) * 0.52;
      drawSpectrumCube(ctx, center, baseline - peak * pitch, size * 0.63, glass, alpha);
    }
  }
}

function drawSpectrum(ctx, width, height, meter, opacity) {
  drawSpectrumFlank(ctx, width, height, meter, opacity, 1);
  drawSpectrumFlank(ctx, width, height, meter, opacity, -1);
}

function orbProjector(centerX, centerY, radius, time, bass, mids, treble) {
  const spin = 0.44 + time * 0.125;
  const pitch = 0.32 + Math.sin(time * 0.37) * 0.06;
  const tilt = -0.26 + mids * 0.07;
  const sinSpin = Math.sin(spin);
  const cosSpin = Math.cos(spin);
  const sinPitch = Math.sin(pitch);
  const cosPitch = Math.cos(pitch);
  const sinTilt = Math.sin(tilt);
  const cosTilt = Math.cos(tilt);
  const swell = 0.016 + bass * 0.036 + mids * 0.105;
  const ripple = 0.007 + mids * 0.025 + treble * 0.019;
  const swellPhase = time * 3.65 + bass * 0.62;
  const ripplePhase = time * 4.65 + treble * 0.38;

  function shellRadius(x, y, depth) {
    const crest = Math.sin(x * 5.5 + y * 6.9 + depth * 2.9 - swellPhase);
    const counterwave = Math.sin(x * 8.6 - y * 5.3 - depth * 3.8 + ripplePhase);
    return radius * (1 + swell * crest * (0.72 + 0.28 * crest * crest) + ripple * counterwave);
  }

  function project(x, y, z, point, extension = 1) {
    const turnedX = x * cosSpin - z * sinSpin;
    const turnedZ = x * sinSpin + z * cosSpin;
    const turnedY = y * cosPitch - turnedZ * sinPitch;
    const depth = y * sinPitch + turnedZ * cosPitch;
    const viewX = turnedX * cosTilt - turnedY * sinTilt;
    const viewY = turnedX * sinTilt + turnedY * cosTilt;
    const distance = shellRadius(viewX, viewY, depth) * extension / (1.035 - depth * 0.15);
    point.x = centerX + viewX * distance;
    point.y = centerY + viewY * distance;
    point.depth = depth;
  }

  return { project, shellRadius };
}

function traceOrbCurves(curves, project, back, front) {
  const point = {};
  for (const curve of curves) {
    let activePath;
    for (let index = 0; index < curve.length; index += 3) {
      project(curve[index], curve[index + 1], curve[index + 2], point);
      const path = point.depth >= 0 ? front : back;
      if (path === activePath) path.lineTo(point.x, point.y);
      else path.moveTo(point.x, point.y);
      activePath = path;
    }
  }
}

function drawOrbRibbons(ctx, x, y, radius, project, strength, line, bass, mids, treble, time) {
  const front = new Path2D();
  const back = new Path2D();
  const edge = new Path2D();
  const point = {};
  const lift = 0.047 + bass * 0.085 + mids * 0.23;
  const phase = time * 3.72 + mids * 0.46;
  for (let lane = 0; lane < 3; lane++) {
    const center = (lane - 1) * 0.49;
    const drift = phase * (lane === 1 ? -0.85 : 1);
    let activePath;
    for (const { angle, sine, cosine } of ORB_LONGITUDES) {
      const crest = Math.sin(angle * 2 + lane * 1.55 - drift);
      const ripple = Math.sin(angle * 3 - lane * 1.27 + drift * 1.12);
      const latitude = center + lift * (crest + ripple * (0.16 + treble * 0.24));
      const parallel = Math.cos(latitude);
      project(cosine * parallel, -Math.sin(latitude), sine * parallel, point);
      const path = point.depth >= 0 ? front : back;
      if (path === activePath) path.lineTo(point.x, point.y);
      else path.moveTo(point.x, point.y);
      if (path === front) {
        const edgeLatitude = latitude + 0.037 + (0.045 + mids * 0.11) * (crest * 0.5 + 0.5);
        const parallelEdge = Math.cos(edgeLatitude);
        project(cosine * parallelEdge, -Math.sin(edgeLatitude), sine * parallelEdge, point, 1.012);
        if (path === activePath) edge.lineTo(point.x, point.y);
        else edge.moveTo(point.x, point.y);
      }
      activePath = path;
    }
  }

  const ribbon = ctx.createLinearGradient(x - radius, y - radius * 0.25, x + radius, y + radius * 0.25);
  ribbon.addColorStop(0, '#ffea4f');
  ribbon.addColorStop(0.25, '#fffbc9ed');
  ribbon.addColorStop(0.48, '#dfbb4366');
  ribbon.addColorStop(0.59, '#ffe78582');
  ribbon.addColorStop(0.78, '#ffe95ff0');
  ribbon.addColorStop(1, '#fffbd9');
  ctx.strokeStyle = ribbon;
  ctx.globalAlpha = strength * (0.18 + mids * 0.21);
  ctx.lineWidth = line * 1.25;
  ctx.stroke(back);
  ctx.globalAlpha = strength * (0.23 + bass * 0.23);
  ctx.lineWidth = line * (4 + mids * 4);
  ctx.stroke(front);
  ctx.globalAlpha = strength * (0.78 + mids * 0.22);
  ctx.lineWidth = line * (1.65 + mids * 0.75);
  ctx.stroke(front);

  const fringe = ctx.createLinearGradient(x - radius, y, x + radius, y);
  fringe.addColorStop(0, '#e1e2ea');
  fringe.addColorStop(0.24, '#f2efe9ed');
  fringe.addColorStop(0.5, '#f9f2d444');
  fringe.addColorStop(0.78, '#f1ded3ce');
  fringe.addColorStop(1, '#e1ddec');
  ctx.strokeStyle = fringe;
  ctx.globalAlpha = strength * (0.44 + treble * 0.38);
  ctx.lineWidth = line * (0.9 + treble * 0.5);
  ctx.stroke(edge);
}

function drawOrbMist(ctx, rim, radius, project, strength, bass, mids, treble, time) {
  const point = {};
  ctx.save();
  ctx.clip(rim);
  for (const [latitude, longitude, spread, tint] of ORB_MIST) {
    const phase = time * 0.39 + longitude;
    const tilt = latitude + Math.sin(phase) * (0.10 + mids * 0.09);
    const drift = longitude + Math.cos(phase * 0.86) * 0.18;
    const parallel = Math.cos(tilt);
    project(Math.cos(drift) * parallel, -Math.sin(tilt), Math.sin(drift) * parallel,
      point, 0.68 + bass * 0.13);
    const depth = 0.78 + (point.depth + 1) * 0.11;
    const density = strength * depth * (0.14 + bass * 0.11 + mids * 0.15);
    glow(ctx, point.x, point.y, radius * spread * (1 + treble * 0.14), tint, density);
  }
  ctx.restore();
}

function drawOrb(ctx, width, height, meter, opacity, time) {
  const size = Math.min(width, height * 0.76);
  const unit = size / 720;
  const x = width * 0.5;
  const y = height * 0.423;
  const bass = Math.sqrt(meter.bass);
  const mids = Math.sqrt(meter.mid);
  const treble = Math.sqrt(meter.treble);
  const radius = size * (0.36 + bass * 0.058 + meter.energy * 0.012);
  const strength = opacity * (0.31 + 0.69 * Math.sqrt(meter.energy));
  const line = Math.max(0.76, size / 575);
  const { project, shellRadius } = orbProjector(x, y, radius, time, bass, mids, treble);
  const backLatitudes = new Path2D();
  const frontLatitudes = new Path2D();
  const backMeridians = new Path2D();
  const frontMeridians = new Path2D();
  traceOrbCurves(ORB_LATITUDES, project, backLatitudes, frontLatitudes);
  traceOrbCurves(ORB_MERIDIANS, project, backMeridians, frontMeridians);

  glow(ctx, x - radius * 0.64, y - radius * 0.50, radius * 1.04, '255,193,13',
    strength * (0.11 + bass * 0.24));
  glow(ctx, x + radius * 0.71, y + radius * 0.27, radius * 0.88, '255,223,31',
    strength * (0.086 + mids * 0.16));

  const volume = ctx.createRadialGradient(x, y, radius * 0.16, x, y, radius * 1.075);
  volume.addColorStop(0, '#a2782b17');
  volume.addColorStop(0.57, '#b48f3e24');
  volume.addColorStop(0.79, '#c6a73631');
  volume.addColorStop(0.95, '#e5cc6645');
  volume.addColorStop(1, '#f3d96100');
  ctx.globalAlpha = strength;
  ctx.fillStyle = volume;
  ctx.fillRect(x - radius * 1.075, y - radius * 1.075, radius * 2.15, radius * 2.15);

  const rim = new Path2D();
  for (const { angle, sine, cosine } of ORB_LONGITUDES) {
    const distance = shellRadius(cosine, sine, 0) * 1.014;
    const px = x + cosine * distance;
    const py = y + sine * distance;
    if (angle === 0) rim.moveTo(px, py);
    else rim.lineTo(px, py);
  }
  rim.closePath();
  drawOrbMist(ctx, rim, radius, project, strength, bass, mids, treble, time);

  ctx.strokeStyle = '#d1b66b';
  ctx.globalAlpha = strength * (0.10 + mids * 0.07);
  ctx.lineWidth = line * 0.79;
  ctx.stroke(backMeridians);
  ctx.setLineDash([line * 5, line * 6]);
  ctx.lineDashOffset = -time * 6;
  ctx.stroke(backLatitudes);
  ctx.setLineDash([]);

  ctx.strokeStyle = '#f1d245';
  ctx.globalAlpha = strength * (0.066 + bass * 0.12);
  ctx.lineWidth = line * (10 + bass * 8);
  ctx.stroke(rim);
  const rimLight = ctx.createLinearGradient(x - radius, y - radius * 0.55, x + radius, y + radius * 0.55);
  rimLight.addColorStop(0, '#fffbd7');
  rimLight.addColorStop(0.32, '#f8d83e');
  rimLight.addColorStop(0.55, '#fff17d');
  rimLight.addColorStop(1, '#f1f0ee');
  ctx.globalCompositeOperation = 'source-over';
  ctx.strokeStyle = rimLight;
  ctx.globalAlpha = strength * (0.68 + mids * 0.30);
  ctx.lineWidth = line * (1.7 + mids * 0.7);
  ctx.stroke(rim);
  ctx.globalCompositeOperation = 'screen';

  const metal = ctx.createLinearGradient(x - radius * 0.8, y - radius * 0.7, x + radius * 0.8, y + radius * 0.7);
  metal.addColorStop(0, IVORY);
  metal.addColorStop(0.28, '#fbe485');
  metal.addColorStop(0.61, GOLD);
  metal.addColorStop(0.82, '#dab958');
  metal.addColorStop(1, '#fff3d4');
  ctx.strokeStyle = metal;
  ctx.lineCap = 'round';
  ctx.globalAlpha = strength * (0.17 + mids * 0.12);
  ctx.lineWidth = line * 0.88;
  ctx.stroke(frontLatitudes);
  ctx.globalAlpha = strength * (0.14 + mids * 0.13);
  ctx.stroke(frontMeridians);
  drawOrbRibbons(ctx, x, y, radius, project, strength, line, bass, mids, treble, time);

  const point = {};
  for (const speck of ORBIT_SPECKS) {
    const { tint } = speck;
    project(speck.x, speck.y, speck.z, point, 0.985 + tint * 0.075 + treble * 0.092);
    const front = 0.30 + 0.70 * (point.depth + 1) * 0.5;
    const flicker = 0.36 + 0.64 * (0.5 + 0.5 * Math.sin(time * (1.3 + tint) + tint * 18)) ** 3;
    const size = Math.max(1, unit * (1.6 + tint * 2.7 + treble * 3.3));
    ctx.fillStyle = tint > 0.64 && point.depth > -0.2 ? IVORY : GOLD;
    ctx.globalAlpha = strength * front * (0.20 + tint * 0.19 + treble * flicker * 0.59);
    square(ctx, point.x, point.y, size);
    if (tint > 0.82 && point.depth > 0.15 && treble > 0.24) {
      ctx.globalAlpha = strength * treble * flicker * 0.51;
      ctx.fillRect(point.x - size * 1.5, point.y - line * 0.48, size * 3, line);
      ctx.fillRect(point.x - line * 0.48, point.y - size * 1.5, line, size * 3);
    }
  }
}

export function createVoxelAudio() {
  const meter = {
    bands: new Float32Array(BANDS), peaks: new Float32Array(BANDS),
    bass: 0, mid: 0, treble: 0, energy: 0,
  };
  let visibility = 0;

  function draw(ctx, width, height, state, audio, timeSeconds = 0, elapsedSeconds = 1 / 60, reducedMotion = false) {
    if (width <= 0 || height <= 0) return;
    const elapsed = clamp(elapsedSeconds, 0, 0.1);
    const enabled = Boolean(state.voice || state.testAudio);
    if (!enabled && visibility === 0) return;
    visibility = follow(visibility, enabled ? 1 : 0, elapsed, 13, 9);
    if (visibility < 0.003) {
      visibility = 0;
      meter.bands.fill(0);
      meter.peaks.fill(0);
      Object.assign(meter, { bass: 0, mid: 0, treble: 0, energy: 0 });
      return;
    }

    const spectrumMode = state.visualizer !== 'orb';
    const liveAudio = enabled && audio?.active !== false ? audio : undefined;
    updateMeter(meter, liveAudio, elapsed, reducedMotion, spectrumMode);
    const opacity = visibility * (reducedMotion ? 0.73 : 1);
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    if (spectrumMode) drawSpectrum(ctx, width, height, meter, opacity);
    else drawOrb(ctx, width, height, meter, opacity, reducedMotion ? 0 : timeSeconds);
    ctx.restore();
  }

  return { draw };
}
