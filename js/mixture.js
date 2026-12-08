// The model: an isotropic Gaussian mixture in 2D, with its density and score.
// No DOM access here.

// ---- Model: isotropic Gaussian mixture in 2D -----------------------------
// p(x) = sum_k pi_k N(x; mu_k, sigma_k^2 I),  pi_k = w_k / sum_j w_j
export const DEFAULTS = [
  { mu: [-2.5, -1.5], w: 1.0, variance: 1.0 },
  { mu: [ 2.5, -1.5], w: 1.0, variance: 1.0 },
  { mu: [ 0.0,  2.5], w: 1.0, variance: 1.0 },
];

export const state = {
  count: 3,
  components: [],
};

export const active = () => state.components.slice(0, state.count);
export const cloneDefaults = () => DEFAULTS.map((c) => ({ ...c, mu: [...c.mu] }));

state.components = cloneDefaults();

// Normalised mixing weights pi_k (uniform if all raw weights are zero).
export function mixingWeights() {
  const comps = active();
  const total = comps.reduce((s, c) => s + c.w, 0);
  return comps.map((c) => (total > 0 ? c.w / total : 1 / comps.length));
}

// Mixture density at (x, y), given precomputed mixing weights.
//
// noiseVar > 0 gives the noised distribution p_sigma = p * N(0, sigma^2 I) with
// sigma^2 = noiseVar. For a Gaussian mixture this simply adds noiseVar to every
// component's variance; the same holds for logDensity and score below.
export function density(x, y, pis, noiseVar = 0) {
  const comps = active();
  let p = 0;
  for (let k = 0; k < comps.length; k++) {
    const c = comps[k];
    const dx = x - c.mu[0], dy = y - c.mu[1];
    const v = c.variance + noiseVar;
    p += pis[k] * Math.exp(-(dx * dx + dy * dy) / (2 * v)) / (2 * Math.PI * v);
  }
  return p;
}

// log p(x), via log-sum-exp so it stays finite where p(x) underflows to zero.
export function logDensity(x, y, pis, noiseVar = 0) {
  const comps = active();
  let maxLog = -Infinity;
  const logs = [];
  for (let k = 0; k < comps.length; k++) {
    if (!(pis[k] > 0)) continue;
    const c = comps[k];
    const dx = x - c.mu[0], dy = y - c.mu[1];
    const v = c.variance + noiseVar;
    const l = Math.log(pis[k]) - Math.log(2 * Math.PI * v) - (dx * dx + dy * dy) / (2 * v);
    logs.push(l);
    if (l > maxLog) maxLog = l;
  }
  let total = 0;
  for (const l of logs) total += Math.exp(l - maxLog);
  return maxLog + Math.log(total);
}

// Score = grad log p(x) = sum_k r_k(x) (mu_k - x) / sigma_k^2, where r_k are
// the posterior responsibilities. Computed in log space so it stays finite
// far from every center, where the density itself underflows to zero.
export function score(x, y, pis, noiseVar = 0) {
  const comps = active();
  const logs = [];
  let maxLog = -Infinity;
  for (let k = 0; k < comps.length; k++) {
    const c = comps[k];
    const v = c.variance + noiseVar;
    const dx = x - c.mu[0], dy = y - c.mu[1];
    const l = pis[k] > 0
      ? Math.log(pis[k]) - Math.log(2 * Math.PI * v) - (dx * dx + dy * dy) / (2 * v)
      : -Infinity;
    logs.push(l);
    if (l > maxLog) maxLog = l;
  }
  let total = 0, sx = 0, sy = 0;
  for (let k = 0; k < comps.length; k++) {
    const c = comps[k];
    const r = Math.exp(logs[k] - maxLog);
    total += r;
    const v = c.variance + noiseVar;
    sx += r * (c.mu[0] - x) / v;
    sy += r * (c.mu[1] - y) / v;
  }
  return [sx / total, sy / total];
}
