// Plain and annealed Langevin sampling on the mixture. No DOM access here.

import { active, mixingWeights, score } from './mixture.js';

// ---- Langevin sampling ------------------------------------------------------
// Plain (unadjusted) Langevin dynamics on the current mixture:
//   x <- x + eps * score(x) + sqrt(2 * eps) * z,   z ~ N(0, I)
//
// Annealed Langevin dynamics runs the same update through L noise levels
// sigma_1 > ... > sigma_L (a geometric sequence). At level i it uses the score
// of the noised distribution p_sigma_i and the step size
//   alpha_i = eps * sigma_i^2 / sigma_L^2,
// so eps is the step size of the final level. The total number of steps is
// split evenly over the levels, and each level starts where the last ended.
//
// All samples start uniformly at random in INIT_RANGE.
const INIT_RANGE = 5;          // initial samples are uniform on [-5, 5]^2
export const TRAIL_BUDGET = 20000;    // max trajectory vertices drawn per frame
const COLOR_LARGE = [255, 45, 70];     // clear red: largest step size
const COLOR_SMALL = [255, 255, 255];   // white: smallest step size

export const sampler = {
  method: 'annealed',  // 'annealed' | 'plain'
  count: 30,       // number of samples
  eps: 0.01,       // step size (of the final level when annealing)
  steps: 500,      // total number of steps
  levels: 10,      // number of noise levels L (annealed only)
  sigmaMax: 3,     // largest noise level sigma_1
  sigmaMin: 0.3,   // smallest noise level sigma_L
  rate: 40,        // playback speed, steps per second
  trail: 50,       // trajectory length drawn: 0 = off, -1 = full
  start: 'random', // 'random': uniform on the initial square; 'point': all at startPoint
  startPoint: [0, 0],
  t: 0,            // steps taken so far
  running: false,
  budget: 0,       // fractional steps owed by the animation clock
  hist: null,      // positions at every step: hist[(step * count + i) * 2 + axis]
  sigmas: [0],     // noise level of each annealing level (just [0] for plain)
  levelOf: null,   // levelOf[s] = level whose update produced the positions at step s
};

// Noise schedule and the step -> level map for the current settings.
export function buildSchedule() {
  const L = sampler.method === 'annealed' ? sampler.levels : 1;
  const hi = Math.max(sampler.sigmaMax, sampler.sigmaMin);
  const lo = Math.min(sampler.sigmaMax, sampler.sigmaMin);
  sampler.sigmas = L === 1
    ? [0]
    : Array.from({ length: L }, (_, i) => hi * Math.pow(lo / hi, i / (L - 1)));
  sampler.levelOf = new Uint8Array(sampler.steps + 1);
  for (let s = 1; s <= sampler.steps; s++) {
    sampler.levelOf[s] = Math.min(L - 1, Math.floor((s - 1) * L / sampler.steps));
  }
}

// Step size used at a level.
export function stepSize(level) {
  const L = sampler.sigmas.length;
  if (L === 1) return sampler.eps;
  const ratio = sampler.sigmas[level] / sampler.sigmas[L - 1];
  return sampler.eps * ratio * ratio;
}

// Colour of a level: red for the largest step size, fading to white for the
// smallest, linear in log(step size). Plain Langevin has one step size: red.
export function levelColor(level) {
  const L = sampler.sigmas.length;
  const lnHi = Math.log(stepSize(0)), lnLo = Math.log(stepSize(L - 1));
  const f = lnHi > lnLo ? (Math.log(stepSize(level)) - lnLo) / (lnHi - lnLo) : 1;
  return COLOR_SMALL.map((w, n) => Math.round(w + (COLOR_LARGE[n] - w) * f)).join(', ');
}

// Level that the next step will use (or the last one used, once finished).
export const currentLevel = () => sampler.levelOf[Math.min(sampler.t + 1, sampler.steps)];

// Standard normal sample (Box-Muller).
export function randn() {
  let u = 0;
  while (u === 0) u = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * Math.random());
}

// Draw fresh initial samples and forget the old trajectories.
export function resetSampler() {
  sampler.running = false;
  sampler.t = 0;
  sampler.budget = 0;
  buildSchedule();
  sampler.hist = new Float32Array((sampler.steps + 1) * sampler.count * 2);
  for (let n = 0; n < sampler.count * 2; n++) {
    sampler.hist[n] = sampler.start === 'point'
      ? sampler.startPoint[n % 2]
      : (Math.random() * 2 - 1) * INIT_RANGE;
  }
}

// Share of the current samples belonging to each component, to compare with the
// mixing weights. A sample is counted for the component it most likely came
// from, judged by the component densities alone (the weights are ignored, since
// they are what is being checked). Samples for which inside(x, y) is false, or
// that are not finite, are reported separately as `outside`.
export function modeShares(inside) {
  const comps = active();
  const counts = new Array(comps.length).fill(0);
  let outside = 0;
  if (!sampler.hist) return { shares: counts, outside: 0 };
  const base = sampler.t * sampler.count * 2;
  for (let i = 0; i < sampler.count; i++) {
    const x = sampler.hist[base + 2 * i], y = sampler.hist[base + 2 * i + 1];
    if (!Number.isFinite(x) || !Number.isFinite(y) || !inside(x, y)) { outside++; continue; }
    let best = 0, bestLog = -Infinity;
    comps.forEach((c, k) => {
      const dx = x - c.mu[0], dy = y - c.mu[1];
      const l = -Math.log(c.variance) - (dx * dx + dy * dy) / (2 * c.variance);
      if (l > bestLog) { bestLog = l; best = k; }
    });
    counts[best]++;
  }
  return { shares: counts.map((c) => c / sampler.count), outside: outside / sampler.count };
}

// Take one Langevin step for every sample. Returns false when finished.
export function samplerStep() {
  if (sampler.t >= sampler.steps) return false;
  const pis = mixingWeights();
  const level = sampler.levelOf[sampler.t + 1];
  const alpha = stepSize(level);
  const noiseVar = sampler.sigmas[level] * sampler.sigmas[level];
  const noise = Math.sqrt(2 * alpha);
  const from = sampler.t * sampler.count * 2;
  const to = from + sampler.count * 2;
  for (let i = 0; i < sampler.count; i++) {
    const x = sampler.hist[from + 2 * i], y = sampler.hist[from + 2 * i + 1];
    const [gx, gy] = score(x, y, pis, noiseVar);
    sampler.hist[to + 2 * i] = x + alpha * gx + noise * randn();
    sampler.hist[to + 2 * i + 1] = y + alpha * gy + noise * randn();
  }
  sampler.t++;
  return sampler.t < sampler.steps;
}

// Advance the run by dt seconds of playback.
export function advanceSampler(dt) {
  sampler.budget += dt * sampler.rate;
  while (sampler.budget >= 1 && sampler.running) {
    sampler.budget -= 1;
    if (!samplerStep()) sampler.running = false;
  }
}
