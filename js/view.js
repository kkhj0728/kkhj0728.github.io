// Drawing: orthographic 3D projection of the surface, score field, samples
// and component markers onto the canvas.

import { active, mixingWeights, density, logDensity, score } from './mixture.js';
import { sampler, TRAIL_BUDGET, levelColor, currentLevel } from './sampler.js';

// ---- View: orthographic 3D projection --------------------------------------
export const view = { xMin: -6, xMax: 6, yMin: -6, yMax: 6 };  // domain on the xy plane
export const GRID = 64;        // surface mesh has GRID x GRID quads
export const Z_MAX = 3.5;      // height (world units) of the tallest point of the surface
export const ENERGY_CLIP = 10; // energy surface is cut off this many nats above its minimum
export const CAM_DEFAULT = { az: -30, pitch: 50 };
export const PITCH_MIN = 15, PITCH_MAX = 90;  // 90 degrees = looking straight down

// Camera: az rotates the scene about the z axis, pitch is the elevation of
// the viewer above the xy plane (both in degrees).
export const cam = { ...CAM_DEFAULT };
// surface: 'density' plots p(x); 'energy' plots -log p(x).
// noise: noise level sigma of the displayed distribution (0 = the clean mixture).
// followSampler: during an annealed run, display the sampler's current noise
// level instead, so the surface and arrows are what the samples actually follow.
// showSamples: draw the Langevin samples (off in the panels without a sampler).
export const options = {
  showScore: true, showSamples: true, surface: 'density', noise: 0, followSampler: true,
};

// Is the display currently tied to the sampler's noise level?
export const isFollowing = () =>
  options.showSamples && options.followSampler && sampler.method === 'annealed' && sampler.t > 0;

// Noise level sigma of the distribution being displayed.
export const displayNoise = () =>
  (isFollowing() ? sampler.sigmas[currentLevel()] : options.noise);

export const canvas = document.getElementById('plot');
export const ctx = canvas.getContext('2d');

export let W = 0, H = 0;  // canvas size in CSS pixels

// Per-frame quantities, refreshed at the start of draw().
// peak: largest density on the mesh; eMin: smallest energy on the mesh.
export const frame = { ca: 1, sa: 0, cp: 0, sp: 1, s: 1, cx: 0, cy: 0, pis: [], noiseVar: 0, peak: 1, eMin: 0 };
export let markers = [];  // screen positions of the center markers, for hit testing

export function updateFrame() {
  const a = cam.az * Math.PI / 180, ph = cam.pitch * Math.PI / 180;
  frame.ca = Math.cos(a); frame.sa = Math.sin(a);
  frame.cp = Math.cos(ph); frame.sp = Math.sin(ph);
  frame.s = W / 17.4;                       // pixels per world unit
  frame.cx = W / 2;
  frame.cy = H * (0.5 + 0.08 * frame.cp);   // shift down a little when tilted
}

// World (x, y, z) -> canvas pixels.
export function project(x, y, z) {
  const xr = x * frame.ca - y * frame.sa;
  const yr = x * frame.sa + y * frame.ca;
  return [frame.cx + frame.s * xr, frame.cy - frame.s * (yr * frame.sp + z * frame.cp)];
}

// Quantity plotted as the surface, before scaling to a height.
export const surfaceValue = (x, y) => (options.surface === 'energy'
  ? -logDensity(x, y, frame.pis, frame.noiseVar)
  : density(x, y, frame.pis, frame.noiseVar));

// Surface value -> height in world units.
//  density: scaled so the current peak has height Z_MAX.
//  energy:  measured from the current minimum on a fixed scale, and clipped
//           ENERGY_CLIP nats above it (the energy grows without bound).
export function toHeight(v) {
  if (options.surface === 'energy') {
    return Math.min(1, Math.max(0, (v - frame.eMin) / ENERGY_CLIP)) * Z_MAX;
  }
  return v / frame.peak * Z_MAX;
}

// Height of the surface above (x, y).
export const heightAt = (x, y) => toHeight(surfaceValue(x, y));

// Is the point (x, y, z) unobstructed by the surface, as seen by the viewer?
// Marches from the point toward the viewer and checks it stays above the surface.
export function visible(x, y, z) {
  const dx = -frame.cp * frame.sa, dy = -frame.cp * frame.ca, dz = frame.sp;
  const STEP = 0.15;
  z += 0.03;
  for (let t = STEP; t < 30; t += STEP) {
    const px = x + t * dx, py = y + t * dy, pz = z + t * dz;
    if (pz > Z_MAX * 1.1 || px < view.xMin || px > view.xMax || py < view.yMin || py > view.yMax) return true;
    if (heightAt(px, py) > pz + 0.04) return false;
  }
  return true;
}

// Viridis colormap (sequential, perceptually uniform).
export const VIRIDIS = [
  [68, 1, 84], [72, 40, 120], [62, 74, 137], [49, 104, 142], [38, 130, 142],
  [31, 158, 137], [53, 183, 121], [109, 205, 89], [180, 222, 44], [253, 231, 37],
];
export function colormap(t) {
  const s = Math.min(1, Math.max(0, t)) * (VIRIDIS.length - 1);
  const i = Math.min(VIRIDIS.length - 2, Math.floor(s));
  const f = s - i;
  const a = VIRIDIS[i], b = VIRIDIS[i + 1];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

export const cssVar = (name) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim();

// Surface mesh buffers: heights and projected positions at the mesh nodes.
export const NODES = GRID + 1;
export const nodeZ = new Float32Array(NODES * NODES);
export const nodeSx = new Float32Array(NODES * NODES);
export const nodeSy = new Float32Array(NODES * NODES);
export const cellX = (view.xMax - view.xMin) / GRID;
export const cellY = (view.yMax - view.yMin) / GRID;
export const LIGHT = [-0.35, -0.45, 0.82];  // fixed light direction (unit length)

export function drawSurface() {
  // Surface values at the mesh nodes, then their range, then heights.
  const energy = options.surface === 'energy';
  let lo = Infinity, hi = -Infinity;
  for (let j = 0; j < NODES; j++) {
    const y = view.yMin + j * cellY;
    for (let i = 0; i < NODES; i++) {
      const v = surfaceValue(view.xMin + i * cellX, y);
      nodeZ[j * NODES + i] = v;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
  }
  if (energy) frame.eMin = lo; else frame.peak = hi > 0 ? hi : 1;
  for (let j = 0; j < NODES; j++) {
    const y = view.yMin + j * cellY;
    for (let i = 0; i < NODES; i++) {
      const n = j * NODES + i;
      nodeZ[n] = toHeight(nodeZ[n]);
      const [sx, sy] = project(view.xMin + i * cellX, y, nodeZ[n]);
      nodeSx[n] = sx; nodeSy[n] = sy;
    }
  }

  // Painter's algorithm: for a height field under an orthographic camera it
  // is enough to walk the cells from the far side to the near side.
  const iDesc = frame.sa > 0, jDesc = frame.ca > 0;
  ctx.lineWidth = 0.6;
  ctx.lineJoin = 'round';
  for (let jj = 0; jj < GRID; jj++) {
    const j = jDesc ? GRID - 1 - jj : jj;
    for (let ii = 0; ii < GRID; ii++) {
      const i = iDesc ? GRID - 1 - ii : ii;
      const n00 = j * NODES + i, n10 = n00 + 1, n01 = n00 + NODES, n11 = n01 + 1;
      const z00 = nodeZ[n00], z10 = nodeZ[n10], z01 = nodeZ[n01], z11 = nodeZ[n11];

      // Simple diffuse shading from the surface normal (-dz/dx, -dz/dy, 1).
      const gx = (z10 + z11 - z00 - z01) / (2 * cellX);
      const gy = (z01 + z11 - z00 - z10) / (2 * cellY);
      const lambert = (-gx * LIGHT[0] - gy * LIGHT[1] + LIGHT[2]) / Math.sqrt(gx * gx + gy * gy + 1);
      const shade = 0.68 + 0.32 * Math.max(0, lambert) / LIGHT[2];

      // Colour always means density: yellow = likely, purple = unlikely.
      const level = (z00 + z10 + z01 + z11) / (4 * Z_MAX);
      const [r, g, b] = colormap(energy ? 1 - level : level);
      const color = `rgb(${Math.min(255, r * shade) | 0},${Math.min(255, g * shade) | 0},${Math.min(255, b * shade) | 0})`;
      ctx.fillStyle = color;
      ctx.strokeStyle = color;  // hides the seams between neighbouring quads
      ctx.beginPath();
      ctx.moveTo(nodeSx[n00], nodeSy[n00]);
      ctx.lineTo(nodeSx[n10], nodeSy[n10]);
      ctx.lineTo(nodeSx[n11], nodeSy[n11]);
      ctx.lineTo(nodeSx[n01], nodeSy[n01]);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }
}

// Stroke the current path white with a dark halo, so it reads on any colour.
export function strokeHalo(width) {
  ctx.lineWidth = width + 2; ctx.strokeStyle = 'rgba(0, 0, 0, 0.5)'; ctx.stroke();
  ctx.lineWidth = width; ctx.strokeStyle = '#ffffff'; ctx.stroke();
}

// Score arrows, laid on the surface. Arrow length is a saturating function
// of the score magnitude, since |score| grows without bound away from the modes.
export function drawScoreField() {
  const SPACING = 0.8, MAX_LEN = 0.75, HEAD = 4.5;
  ctx.beginPath();
  for (let y = view.yMin + 0.4; y < view.yMax; y += SPACING) {
    for (let x = view.xMin + 0.4; x < view.xMax; x += SPACING) {
      const [gx, gy] = score(x, y, frame.pis, frame.noiseVar);
      const m = Math.hypot(gx, gy);
      if (!(m > 1e-9)) continue;
      const z0 = heightAt(x, y);
      if (!visible(x, y, z0)) continue;
      const len = MAX_LEN * m / (m + 2);
      const tx = x + gx / m * len, ty = y + gy / m * len;
      const [ax, ay] = project(x, y, z0 + 0.03);
      const [bx, by] = project(tx, ty, heightAt(tx, ty) + 0.03);
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      const dx = bx - ax, dy = by - ay, d = Math.hypot(dx, dy);
      if (d > 3) {
        const ux = dx / d, uy = dy / d, h = Math.min(HEAD, d * 0.6);
        ctx.moveTo(bx - h * (ux + 0.6 * uy), by - h * (uy - 0.6 * ux));
        ctx.lineTo(bx, by);
        ctx.lineTo(bx - h * (ux - 0.6 * uy), by - h * (uy + 0.6 * ux));
      }
    }
  }
  ctx.lineCap = 'round';
  strokeHalo(1.2);
  ctx.lineCap = 'butt';
}

// One-standard-deviation circles on the surface, and the numbered centers.
export function drawComponents() {
  const SEG = 72;
  ctx.setLineDash([6, 4]);
  ctx.beginPath();
  for (const c of active()) {
    const r = Math.sqrt(c.variance + frame.noiseVar);  // widened by the displayed noise
    let pen = false;
    for (let n = 0; n <= SEG; n++) {
      const t = 2 * Math.PI * n / SEG;
      const x = c.mu[0] + r * Math.cos(t), y = c.mu[1] + r * Math.sin(t);
      const inside = x >= view.xMin && x <= view.xMax && y >= view.yMin && y <= view.yMax;
      const z = inside ? heightAt(x, y) : 0;
      if (!inside || !visible(x, y, z)) { pen = false; continue; }
      const [sx, sy] = project(x, y, z + 0.03);
      if (pen) ctx.lineTo(sx, sy); else ctx.moveTo(sx, sy);
      pen = true;
    }
  }
  strokeHalo(1.5);
  ctx.setLineDash([]);

  ctx.font = 'bold 13px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  markers = active().map((c, k) => {
    const [px, py] = project(c.mu[0], c.mu[1], heightAt(c.mu[0], c.mu[1]) + 0.03);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.65)';
    ctx.beginPath(); ctx.arc(px, py, 10, 0, 2 * Math.PI); ctx.fill();
    ctx.lineWidth = 1.5; ctx.strokeStyle = '#ffffff'; ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.fillText(k + 1, px, py + 0.5);
    return [px, py];
  });
}

// Outline of the xy plane and tick labels along its two nearest edges.
export function drawFloorOutline() {
  ctx.strokeStyle = cssVar('--border');
  ctx.lineWidth = 1;
  ctx.beginPath();
  [[view.xMin, view.yMin], [view.xMax, view.yMin], [view.xMax, view.yMax], [view.xMin, view.yMax]]
    .forEach(([x, y], n) => {
      const [sx, sy] = project(x, y, 0);
      if (n === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
    });
  ctx.closePath();
  ctx.stroke();
}

export function drawAxisLabels() {
  const OFFSET = 0.55, NAME_OFFSET = 1.35;
  ctx.fillStyle = cssVar('--muted');
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // For each axis pick the parallel edge that appears lower on screen (nearer).
  const yEdge = project(0, view.yMin, 0)[1] >= project(0, view.yMax, 0)[1] ? -1 : 1;
  const xEdge = project(view.xMin, 0, 0)[1] >= project(view.xMax, 0, 0)[1] ? -1 : 1;
  const yAt = (off) => (yEdge < 0 ? view.yMin - off : view.yMax + off);
  const xAt = (off) => (xEdge < 0 ? view.xMin - off : view.xMax + off);

  ctx.font = '12px system-ui, sans-serif';
  for (let v = Math.ceil(view.xMin / 2) * 2; v <= view.xMax; v += 2) {
    ctx.fillText(v, ...project(v, yAt(OFFSET), 0));
  }
  for (let v = Math.ceil(view.yMin / 2) * 2; v <= view.yMax; v += 2) {
    ctx.fillText(v, ...project(xAt(OFFSET), v, 0));
  }
  ctx.font = 'italic 14px system-ui, sans-serif';
  ctx.fillText('x', ...project(1, yAt(NAME_OFFSET), 0));
  ctx.fillText('y', ...project(xAt(NAME_OFFSET), 1, 0));
}

// ---- Colour scale next to the plot ---------------------------------------------
// The colour always encodes density, so the scale reads p(x) in the density view
// and -log p(x), over the range the surface covers, in the energy view. Values
// increase upward in both, so the ramp is flipped for the energy view.
const COLORBAR_TICKS = 5;
const colorbar = {
  title: document.getElementById('colorbar-title'),
  ramp: document.getElementById('colorbar-ramp'),
  ticks: [],
  shown: '',  // last content written, to avoid touching the page when nothing changed
};
{
  const holder = document.getElementById('colorbar-ticks');
  for (let n = 0; n < COLORBAR_TICKS; n++) {
    const tick = document.createElement('span');
    tick.style.bottom = `${n / (COLORBAR_TICKS - 1) * 100}%`;
    holder.appendChild(tick);
    colorbar.ticks.push(tick);
  }
}
const RAMP_STOPS = VIRIDIS.map(([r, g, b]) => `rgb(${r}, ${g}, ${b})`).join(', ');

function formatDensity(v) {
  if (v === 0) return '0';
  if (v < 0.001) return v.toExponential(1);
  return v < 1 ? v.toFixed(3) : v.toFixed(2);
}

function updateColorbar() {
  const energy = options.surface === 'energy';
  const labels = [];
  for (let n = 0; n < COLORBAR_TICKS; n++) {
    const f = n / (COLORBAR_TICKS - 1);
    if (energy) {
      // The surface is cut off ENERGY_CLIP above its minimum; everything beyond shares the top colour.
      labels.push((n === COLORBAR_TICKS - 1 ? '≥ ' : '') + (frame.eMin + f * ENERGY_CLIP).toFixed(1));
    } else {
      labels.push(formatDensity(f * frame.peak));
    }
  }
  const key = (energy ? 'E|' : 'p|') + labels.join('|');
  if (key === colorbar.shown) return;
  colorbar.shown = key;
  colorbar.title.innerHTML = energy ? '&minus;log&thinsp;<i>p</i>(<i>x</i>)' : '<i>p</i>(<i>x</i>)';
  // Density: purple (0) at the bottom, yellow (peak) at the top. Energy: flipped.
  colorbar.ramp.style.background = `linear-gradient(to ${energy ? 'bottom' : 'top'}, ${RAMP_STOPS})`;
  colorbar.ticks.forEach((tick, n) => { tick.textContent = labels[n]; });
}

export function draw() {
  updateFrame();
  frame.pis = mixingWeights();
  frame.noiseVar = displayNoise() ** 2;
  ctx.clearRect(0, 0, W, H);
  drawFloorOutline();
  drawSurface();
  if (options.showScore) drawScoreField();
  if (options.showSamples) drawSamples();
  drawComponents();
  drawAxisLabels();
  updateColorbar();
}

export function resize() {
  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  W = rect.width;
  H = rect.height;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  draw();
}

// Point on the surface under the canvas pixel (sx, sy), as [x, y], or null if
// the pixel is off the plotted area. All points on one line of sight share a
// pixel, so walk that line from the viewer's side down to the xy plane and take
// the first point at or below the surface.
export function pick(sx, sy) {
  // Where the line of sight meets the plane z = 0.
  const xr = (sx - frame.cx) / frame.s;
  const yr = -(sy - frame.cy) / (frame.s * frame.sp);
  const x0 = xr * frame.ca + yr * frame.sa;
  const y0 = -xr * frame.sa + yr * frame.ca;
  // Direction towards the viewer.
  const dx = -frame.cp * frame.sa, dy = -frame.cp * frame.ca, dz = frame.sp;
  for (let t = Z_MAX * 1.1 / dz; t > 0; t -= 0.03) {
    const x = x0 + t * dx, y = y0 + t * dy;
    if (inDomain(x, y) && heightAt(x, y) >= t * dz) return [x, y];
  }
  return inDomain(x0, y0) ? [x0, y0] : null;
}

export const inDomain = (x, y) =>
  x >= view.xMin && x <= view.xMax && y >= view.yMin && y <= view.yMax;

// Samples (and their recent trajectories) drawn on the surface.
export function drawSamples() {
  const { count, hist, t } = sampler;
  if (!hist) return;

  // Chosen start point, when all samples start from one place: a small cross.
  if (sampler.start === 'point') {
    const [x, y] = sampler.startPoint;
    const [sx, sy] = project(x, y, heightAt(x, y) + 0.04);
    ctx.beginPath();
    ctx.moveTo(sx - 7, sy); ctx.lineTo(sx + 7, sy);
    ctx.moveTo(sx, sy - 7); ctx.lineTo(sx, sy + 7);
    strokeHalo(1.5);
  }

  // Trajectories: drawn on top without occlusion, subsampled to a vertex
  // budget. Each segment is coloured by the step size of the level that made it.
  if (sampler.trail !== 0 && t > 0) {
    const first = sampler.trail < 0 ? 0 : Math.max(0, t - sampler.trail);
    const stride = Math.max(1, Math.ceil((t - first + 1) * count / TRAIL_BUDGET));
    const perSample = Math.floor((t - first) / stride) + 1;
    // Project every vertex once. Vertex v of a sample is step t - v * stride.
    const vx = new Float32Array(count * perSample);
    const vy = new Float32Array(count * perSample);
    const ok = new Uint8Array(count * perSample);
    for (let i = 0; i < count; i++) {
      for (let v = 0; v < perSample; v++) {
        const n = ((t - v * stride) * count + i) * 2;
        const x = hist[n], y = hist[n + 1];
        if (!inDomain(x, y)) continue;
        const [sx, sy] = project(x, y, heightAt(x, y) + 0.04);
        vx[i * perSample + v] = sx; vy[i * perSample + v] = sy; ok[i * perSample + v] = 1;
      }
    }
    // One stroke per level. Oldest level first, so the newest ends up on top.
    const alpha = count > 60 ? 0.45 : 0.75;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const newest = sampler.levelOf[t], oldest = sampler.levelOf[Math.max(1, first + 1)];
    for (let level = oldest; level <= newest; level++) {
      ctx.beginPath();
      for (let v = 0; v + 1 < perSample; v++) {
        if (sampler.levelOf[t - v * stride] !== level) continue;
        for (let i = 0; i < count; i++) {
          const a = i * perSample + v;
          if (!ok[a] || !ok[a + 1]) continue;
          ctx.moveTo(vx[a], vy[a]);
          ctx.lineTo(vx[a + 1], vy[a + 1]);
        }
      }
      // Thin dark underlay keeps the pale late-level segments visible on yellow.
      ctx.lineWidth = 2.2; ctx.strokeStyle = `rgba(0, 0, 0, ${alpha * 0.35})`; ctx.stroke();
      ctx.lineWidth = 1.1; ctx.strokeStyle = `rgba(${levelColor(level)}, ${alpha})`; ctx.stroke();
    }
    ctx.lineCap = 'butt';
  }

  // Current positions, coloured by the current step size; samples hidden
  // behind the surface are drawn faintly.
  const color = levelColor(currentLevel());
  const base = t * count * 2;
  for (let i = 0; i < count; i++) {
    const x = hist[base + 2 * i], y = hist[base + 2 * i + 1];
    if (!inDomain(x, y)) continue;
    const z = heightAt(x, y);
    const shown = visible(x, y, z);
    const [sx, sy] = project(x, y, z + 0.04);
    ctx.beginPath();
    ctx.arc(sx, sy, 3.5, 0, 2 * Math.PI);
    ctx.fillStyle = `rgba(${color}, ${shown ? 1 : 0.3})`;
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = `rgba(0, 0, 0, ${shown ? 0.75 : 0.25})`;  // dark rim: white dots stay legible
    ctx.stroke();
  }
}
