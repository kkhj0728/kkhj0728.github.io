// Wiring: sliders, buttons, dragging on the plot and the animation loop.

import { state, active, cloneDefaults, mixingWeights } from './mixture.js';
import {
  sampler, stepSize, currentLevel, resetSampler, samplerStep, advanceSampler, modeShares, startStd,
} from './sampler.js';
import {
  view, cam, options, frame, canvas, markers, draw, resize, isFollowing, displayNoise, pick, inDomain,
  CAM_DEFAULT, PITCH_MIN, PITCH_MAX, ENERGY_CLIP,
} from './view.js';

// ---- Mixture parameter ranges ------------------------------------------------
// Slider ranges for the sweepable parameters.
const PARAMS = {
  w:        { label: 'Weight',   symbol: 'w',  min: 0,   max: 1, step: 0.01 },
  variance: { label: 'Variance', symbol: 'σ²', min: 0.1, max: 4, step: 0.01 },
};

// ---- Sampler controls ---------------------------------------------------------
const samplerUi = {
  // Typed settings.
  eta: document.getElementById('eta-input'),
  steps: document.getElementById('steps-input'), stepsHint: document.getElementById('steps-hint'),
  count: document.getElementById('count-input'),
  levels: document.getElementById('levels-input'),
  // Sliders.
  rate: document.getElementById('rate-slider'), rateValue: document.getElementById('rate-value'),
  trail: document.getElementById('trail-select'),
  method: document.getElementById('method-select'),
  smax: document.getElementById('smax-slider'), smaxValue: document.getElementById('smax-value'),
  smin: document.getElementById('smin-slider'), sminValue: document.getElementById('smin-value'),
  formula: document.getElementById('sampler-formula'),
  etaLabel: document.getElementById('eta-label'),
  annealedOnly: [...document.querySelectorAll('.annealed-only')],
  run: document.getElementById('run-btn'),
  status: document.getElementById('sampler-status'),
  shares: document.getElementById('sampler-shares'),
  results: document.getElementById('sampler-results'),
  schedule: document.getElementById('schedule-select'),
  start: document.getElementById('start-select'),
  startHint: document.getElementById('start-hint'),
};

// ---- Displayed noise level ---------------------------------------------------
const noiseSlider = document.getElementById('noise-slider');
const noiseValue = document.getElementById('noise-value');
const followCheck = document.getElementById('follow-check');

// While the display follows an annealed run, the slider shows the sampler's
// current level and is locked; otherwise it is the viewer's own setting.
function refreshNoiseUi() {
  const following = isFollowing();
  noiseSlider.disabled = following;
  noiseSlider.value = displayNoise();
  noiseValue.textContent = displayNoise().toFixed(2) + (following ? '  (sampler)' : '');
}
noiseSlider.addEventListener('input', () => {
  options.noise = parseFloat(noiseSlider.value);
  refreshNoiseUi();
  draw();
});
followCheck.addEventListener('change', () => {
  options.followSampler = followCheck.checked;
  refreshNoiseUi();
  draw();
});

// Share of the samples in each component next to that component's weight.
function refreshShares() {
  const pis = mixingWeights();
  const { shares, outside } = modeShares(inDomain);
  const pct = (f) => `${Math.round(f * 100)} %`;
  const parts = shares.map((f, k) =>
    `<span>Component ${k + 1}: <b>${pct(f)}</b> (weight ${pct(pis[k])})</span>`);
  if (outside > 0) parts.push(`<span>outside the plot: <b>${pct(outside)}</b></span>`);
  samplerUi.shares.innerHTML = `<span>Samples per component &mdash;</span>` + parts.join('');
}

// Outcome of the last finished run of each sampling variant on the current
// mixture, so that two variants can be compared after running one then the other.
const VARIANTS = {
  plain: 'Plain',
  annealed: 'Annealed',                       // decreasing step size
  fixed: 'Annealed, fixed step',
};
const lastResult = { plain: null, annealed: null, fixed: null };
const currentVariant = () => (sampler.method === 'plain'
  ? 'plain'
  : (sampler.schedule === 'fixed' ? 'fixed' : 'annealed'));
// Which variants each panel compares (all of them where not listed).
const PANEL_VARIANTS = {
  sampling: { plain: 'Plain', annealed: 'Annealed' },
  schedule: { fixed: 'Fixed step', annealed: 'Decreasing step' },
};
let currentPanel = 'score';

function refreshResults() {
  const pct = (f) => `${Math.round(f * 100)} %`;
  const show = (r) => (r
    ? r.shares.map(pct).join(' / ') + (r.outside > 0 ? ` (and ${pct(r.outside)} outside the plot)` : '')
    : 'not run yet');
  const variants = PANEL_VARIANTS[currentPanel] || VARIANTS;
  samplerUi.results.innerHTML =
    `<span>Last finished run &mdash;</span>` +
    Object.entries(variants).map(([key, label]) =>
      `<span>${label}: <b>${show(lastResult[key])}</b></span>`).join('') +
    `<span>Weights: <b>${mixingWeights().map(pct).join(' / ')}</b></span>`;
}

// Record the outcome once the current run has used up its steps.
function noteFinished() {
  if (sampler.t < sampler.steps) return;
  lastResult[currentVariant()] = modeShares(inDomain);
  refreshResults();
}

// The mixture changed: earlier outcomes no longer describe it.
function clearResults() {
  for (const key of Object.keys(lastResult)) lastResult[key] = null;
  refreshResults();
}

function refreshSamplerUi() {
  refreshNoiseUi();
  refreshShares();
  samplerUi.method.value = sampler.method;
  samplerUi.schedule.value = sampler.schedule;
  samplerUi.smax.value = sampler.sigmaMax;
  samplerUi.smin.value = sampler.sigmaMin;
  samplerUi.start.value = sampler.start;
  samplerUi.startHint.textContent = {
    gaussian: `N(0, ${startStd().toFixed(1)}² I)` +
      (sampler.method === 'annealed' ? ', the largest noise level' : ''),
    uniform: 'uniform on [−5, 5]²',
    point: `click the plot to move the start point, now (${sampler.startPoint.map((v) => v.toFixed(1)).join(', ')})`,
  }[sampler.start];
  const annealed = sampler.method === 'annealed';
  const L = sampler.sigmas.length;
  const level = currentLevel();

  samplerUi.annealedOnly.forEach((el) => { el.hidden = !annealed; });
  const fixed = annealed && sampler.schedule === 'fixed';
  samplerUi.formula.innerHTML = fixed
    ? `For <i>&ell;</i> = <i>L</i>, &hellip;, 1: &nbsp; ` +
      `<i>x</i> &larr; <i>x</i> + <i>&eta;</i>&thinsp;&nabla;log&thinsp;<i>p</i><sub><i>&sigma;<sub>&ell;</sub></i></sub>(<i>x</i>) + ` +
      `&radic;(2<i>&eta;</i>)&thinsp;<i>&epsilon;</i>, &nbsp; the same <i>&eta;</i> at every level, &nbsp; <i>&epsilon;</i> ~ N(0, <i>I</i>)`
    : annealed
    ? `For <i>&ell;</i> = <i>L</i>, &hellip;, 1: &nbsp; ` +
      `<i>x</i> &larr; <i>x</i> + <i>&eta;<sub>&ell;</sub></i>&thinsp;&nabla;log&thinsp;<i>p</i><sub><i>&sigma;<sub>&ell;</sub></i></sub>(<i>x</i>) + ` +
      `&radic;(2<i>&eta;<sub>&ell;</sub></i>)&thinsp;<i>&epsilon;</i>, &nbsp; ` +
      `<i>&eta;<sub>&ell;</sub></i> = <i>&delta;</i>&thinsp;<i>&sigma;<sub>&ell;</sub></i>&sup2;&thinsp;/&thinsp;<i>&sigma;</i><sub>1</sub>&sup2;, &nbsp; <i>&epsilon;</i> ~ N(0, <i>I</i>)`
    : `<i>x</i> &larr; <i>x</i> + <i>&eta;</i>&thinsp;&nabla;log&thinsp;<i>p</i>(<i>x</i>) + ` +
      `&radic;(2<i>&eta;</i>)&thinsp;<i>&epsilon;</i>, &nbsp; <i>&epsilon;</i> ~ N(0, <i>I</i>)`;
  samplerUi.etaLabel.innerHTML = annealed && !fixed
    ? 'Base step size <i>&delta;</i>'
    : 'Step size <i>&eta;</i>';

  // Typed boxes show the value in use, except the one being typed in.
  for (const key of ['eta', 'steps', 'count', 'levels']) {
    if (document.activeElement !== samplerUi[key]) samplerUi[key].value = String(sampler[key]);
  }
  samplerUi.stepsHint.textContent = annealed ? `${Math.round(sampler.steps / L)} per level` : '';
  samplerUi.smaxValue.textContent = sampler.sigmaMax.toFixed(1);
  samplerUi.sminValue.textContent = sampler.sigmaMin.toFixed(2);
  samplerUi.rateValue.textContent = `${sampler.rate} steps/s`;
  samplerUi.run.textContent = sampler.running ? 'Pause' : 'Run';
  samplerUi.status.textContent = annealed
    // Levels are numbered as in the ladder sigma_1 < ... < sigma_L, so the run counts down from L to 1.
    ? `step ${sampler.t} / ${sampler.steps} · level ℓ = ${L - level} of ${L} · σ = ${sampler.sigmas[level].toFixed(2)} · step size η = ${stepSize(level).toPrecision(2)}`
    : `step ${sampler.t} / ${sampler.steps}`;
}

// Draw fresh initial samples and update the panel.
function restartSampler() {
  resetSampler();
  refreshSamplerUi();
}

function setSamplerRunning(on) {
  if (on && sampler.t >= sampler.steps) restartSampler();  // finished: start a new run
  sampler.running = on;
  sampler.budget = 0;
  refreshSamplerUi();
  if (on) startLoop();
}

// Sampler controls. Step size and playback speed apply immediately; changing
// the number of samples, steps or noise levels starts a new run.

// Typed settings are applied when the entry is committed (Enter or leaving the
// box): the value is limited to the box's min/max, and anything that is not a
// number is discarded in favour of the value in use.
function onCommit(input, key, { integer, restart }) {
  input.addEventListener('change', () => {
    const lo = parseFloat(input.min), hi = parseFloat(input.max);
    let v = parseFloat(input.value);
    if (Number.isFinite(v)) {
      v = Math.min(hi, Math.max(lo, integer ? Math.round(v) : v));
      if (v !== sampler[key]) {
        sampler[key] = v;
        if (restart) restartSampler();
      }
    }
    input.value = String(sampler[key]);
    refreshSamplerUi();
    draw();
  });
}
onCommit(samplerUi.eta, 'eta', { integer: false, restart: false });
onCommit(samplerUi.steps, 'steps', { integer: true, restart: true });
onCommit(samplerUi.count, 'count', { integer: true, restart: true });
onCommit(samplerUi.levels, 'levels', { integer: true, restart: true });

samplerUi.rate.addEventListener('input', () => {
  sampler.rate = parseInt(samplerUi.rate.value, 10);
  refreshSamplerUi();
});
// Changing the method or the noise schedule also starts a new run.
const restartOn = (el, event, apply) => el.addEventListener(event, () => {
  apply();
  restartSampler();
  draw();
});
restartOn(samplerUi.method, 'change', () => { sampler.method = samplerUi.method.value; });
restartOn(samplerUi.smax, 'input', () => { sampler.sigmaMax = parseFloat(samplerUi.smax.value); });
restartOn(samplerUi.smin, 'input', () => { sampler.sigmaMin = parseFloat(samplerUi.smin.value); });
samplerUi.trail.addEventListener('change', () => {
  sampler.trail = parseInt(samplerUi.trail.value, 10);
  draw();
});
restartOn(samplerUi.start, 'change', () => { sampler.start = samplerUi.start.value; });
restartOn(samplerUi.schedule, 'change', () => { sampler.schedule = samplerUi.schedule.value; });
samplerUi.run.addEventListener('click', () => setSamplerRunning(!sampler.running));
document.getElementById('step-btn').addEventListener('click', () => {
  if (sampler.t >= sampler.steps) restartSampler();
  sampler.running = false;
  samplerStep();
  refreshSamplerUi();
  noteFinished();
  draw();
});
document.getElementById('restart-btn').addEventListener('click', () => {
  restartSampler();
  draw();
});

// ---- Camera ---------------------------------------------------------------------
// The view is tilted and rotated by dragging on the plot (see below).
function setCamera(az, pitch) {
  cam.az = ((az + 180) % 360 + 360) % 360 - 180;  // wrap to [-180, 180)
  cam.pitch = Math.min(PITCH_MAX, Math.max(PITCH_MIN, pitch));
  draw();
}

// ---- Controls --------------------------------------------------------------
const controlsEl = document.getElementById('controls');
const countSelect = document.getElementById('count-select');
const speedSlider = document.getElementById('speed-slider');

// One entry per slider: { comp, key, slider, valueEl, button, sweeping, direction }
let sliders = [];
// muInputs[k] = [xInput, yInput] for component k
let muInputs = [];

const AXES = [
  { name: 'x', min: view.xMin, max: view.xMax },
  { name: 'y', min: view.yMin, max: view.yMax },
];
const clampMu = (v, axis) => Math.min(AXES[axis].max, Math.max(AXES[axis].min, v));
const formatMu = (v) => String(Math.round(v * 100) / 100);

// Write the model's centers back into the coordinate boxes.
function refreshMuInputs(k) {
  muInputs[k].forEach((input, axis) => {
    input.value = formatMu(state.components[k].mu[axis]);
  });
}

// Move the center of component k (used by both typing and dragging).
function setMu(k, x, y) {
  const mu = state.components[k].mu;
  mu[0] = clampMu(x, 0);
  mu[1] = clampMu(y, 1);
  clearResults();
  refreshShares();
  draw();
}

function refreshLabels() {
  const pis = mixingWeights();
  for (const s of sliders) {
    const v = state.components[s.comp][s.key];
    s.slider.value = v;
    s.valueEl.textContent = s.key === 'w'
      ? `${v.toFixed(2)}  (π = ${pis[s.comp].toFixed(2)})`
      : `${v.toFixed(2)}  (σ = ${Math.sqrt(v).toFixed(2)})`;
  }
  clearResults();
  refreshShares();
}

function setParam(s, value) {
  const spec = PARAMS[s.key];
  state.components[s.comp][s.key] = Math.min(spec.max, Math.max(spec.min, value));
  refreshLabels();
  draw();
}

function setSweeping(s, on) {
  s.sweeping = on;
  s.button.textContent = on ? '❚❚' : '▶';
  s.button.classList.toggle('active', on);
  s.button.setAttribute('aria-pressed', on);
  if (on) startLoop();
}

function buildControls() {
  controlsEl.innerHTML = '';
  sliders = [];
  muInputs = [];
  active().forEach((c, k) => {
    const card = document.createElement('div');
    card.className = 'card';
    card.innerHTML =
      `<h2>Component ${k + 1}</h2>` +
      `<div class="mean"><span>Center <i>μ</i> = (</span>` +
      AXES.map((a) =>
        `<input type="number" min="${a.min}" max="${a.max}" step="0.1" ` +
        `aria-label="Component ${k + 1} center ${a.name}">`).join('<span>,</span>') +
      `<span>)</span></div>`;

    muInputs[k] = [...card.querySelectorAll('.mean input')];
    muInputs[k].forEach((input, axis) => {
      // Update live while typing; ignore incomplete entries such as "-" or "".
      input.addEventListener('input', () => {
        const v = parseFloat(input.value);
        if (!Number.isFinite(v)) return;
        const mu = [...state.components[k].mu];
        mu[axis] = v;
        setMu(k, mu[0], mu[1]);
      });
      // On commit, show the value actually in use (clamped to the plot range).
      input.addEventListener('change', () => refreshMuInputs(k));
    });
    refreshMuInputs(k);

    for (const key of Object.keys(PARAMS)) {
      const spec = PARAMS[key];
      const id = `c${k}-${key}`;
      const param = document.createElement('div');
      param.className = 'param';
      param.innerHTML =
        `<div class="param-head"><label for="${id}">${spec.label} <i>${spec.symbol}</i></label>` +
        `<span class="value"></span></div>` +
        `<div class="param-row">` +
        `<input type="range" id="${id}" min="${spec.min}" max="${spec.max}" step="${spec.step}">` +
        `<button type="button" class="sweep" title="Sweep ${spec.label.toLowerCase()} of component ${k + 1}" aria-pressed="false">▶</button>` +
        `</div>`;
      const s = {
        comp: k, key,
        slider: param.querySelector('input'),
        valueEl: param.querySelector('.value'),
        button: param.querySelector('button'),
        sweeping: false,
        direction: 1,
      };
      s.slider.addEventListener('input', () => {
        setSweeping(s, false);
        setParam(s, parseFloat(s.slider.value));
      });
      s.button.addEventListener('click', () => setSweeping(s, !s.sweeping));
      sliders.push(s);
      card.appendChild(param);
    }
    controlsEl.appendChild(card);
  });
  refreshLabels();
}

// ---- Sweep animation ---------------------------------------------------------
// One animation loop drives both the parameter sweeps and the sampler.
// Each sweeping slider bounces between its limits; speed is the fraction of
// the slider range covered per second.
let running = false;
let lastTime = null;

function tick(t) {
  const sweeping = sliders.filter((s) => s.sweeping);
  if (sweeping.length === 0 && !sampler.running) { running = false; return; }
  const dt = lastTime === null ? 0 : Math.min((t - lastTime) / 1000, 0.1);
  lastTime = t;
  const speed = parseFloat(speedSlider.value);

  for (const s of sweeping) {
    const spec = PARAMS[s.key];
    let v = state.components[s.comp][s.key] + s.direction * speed * (spec.max - spec.min) * dt;
    if (v >= spec.max) { v = spec.max; s.direction = -1; }
    if (v <= spec.min) { v = spec.min; s.direction = 1; }
    state.components[s.comp][s.key] = v;
  }
  if (sampler.running) {
    advanceSampler(dt);
    refreshSamplerUi();
    noteFinished();
  }
  if (sweeping.length > 0) refreshLabels();
  draw();
  requestAnimationFrame(tick);
}

function startLoop() {
  if (running) return;
  running = true;
  lastTime = null;
  requestAnimationFrame(tick);
}

const stopAll = () => sliders.forEach((s) => setSweeping(s, false));

// ---- Dragging on the plot: move a center, or tilt/rotate the view -----------------
// drag = { type: 'mu', k, x0, y0, mu0 } | { type: 'cam', x0, y0, az0, pitch0 }
// A press and release without movement, off the center markers, is a click: it
// sets the samples' start point when the sampler starts from a chosen point.
let drag = null;
const CLICK_SLOP = 4;  // pixels of movement still counted as a click

function pointerPos(e) {
  const rect = canvas.getBoundingClientRect();
  return [e.clientX - rect.left, e.clientY - rect.top];
}

// Index of the center marker under the pointer (nearest one within reach), or -1.
function hitTest(px, py, radius) {
  let best = -1, bestDist = radius;
  markers.forEach(([cx, cy], k) => {
    const d = Math.hypot(px - cx, py - cy);
    if (d <= bestDist) { best = k; bestDist = d; }
  });
  return best;
}
const reach = (e) => (e.pointerType === 'mouse' ? 14 : 24);

canvas.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  const [px, py] = pointerPos(e);
  const k = hitTest(px, py, reach(e));
  if (k >= 0) {
    drag = { type: 'mu', k, x0: px, y0: py, mu0: [...state.components[k].mu] };
  } else {
    drag = { type: 'cam', x0: px, y0: py, az0: cam.az, pitch0: cam.pitch };
  }
  canvas.setPointerCapture(e.pointerId);
  canvas.style.cursor = 'grabbing';
  if (e.pointerType === 'mouse') e.preventDefault();
});

canvas.addEventListener('pointermove', (e) => {
  const [px, py] = pointerPos(e);
  if (!drag) {
    canvas.style.cursor = hitTest(px, py, reach(e)) >= 0
      ? 'grab'
      : (sampler.start === 'point' ? 'crosshair' : 'move');
    return;
  }
  const dx = px - drag.x0, dy = py - drag.y0;
  if (drag.type === 'cam') {
    // Horizontal drag rotates the plane, vertical drag changes its slope.
    if (!drag.moved && Math.hypot(dx, dy) <= CLICK_SLOP) return;
    drag.moved = true;
    setCamera(drag.az0 + dx * 0.4, drag.pitch0 + dy * 0.4);
    return;
  }
  // Map the screen-space drag back onto the xy plane.
  const dxr = dx / frame.s;
  const dyr = -dy / (frame.s * frame.sp);
  const x = drag.mu0[0] + dxr * frame.ca + dyr * frame.sa;
  const y = drag.mu0[1] - dxr * frame.sa + dyr * frame.ca;
  setMu(drag.k, Math.round(x * 100) / 100, Math.round(y * 100) / 100);
  refreshMuInputs(drag.k);
});

const endDrag = () => {
  if (!drag) return;
  drag = null;
  canvas.style.cursor = '';
};
canvas.addEventListener('pointerup', (e) => {
  const click = drag && drag.type === 'cam' && !drag.moved;
  endDrag();
  if (!click || sampler.start !== 'point') return;
  const point = pick(...pointerPos(e));
  if (!point) return;
  sampler.startPoint = point.map((v) => Math.round(v * 10) / 10);
  restartSampler();
  draw();
});
canvas.addEventListener('pointercancel', endDrag);

// On touch screens, a touch that starts on a center drags it instead of
// scrolling the page; elsewhere a vertical swipe still scrolls the page.
canvas.addEventListener('touchstart', (e) => {
  const t = e.touches[0];
  const rect = canvas.getBoundingClientRect();
  if (hitTest(t.clientX - rect.left, t.clientY - rect.top, 24) >= 0) e.preventDefault();
}, { passive: false });

// ---- Presets ---------------------------------------------------------------------
// Each preset sets the mixture and the sampler to a configuration that shows one
// behaviour, and says what to do next.
const SAMPLER_DEFAULTS = {
  method: 'annealed', eta: 0.01, steps: 500, levels: 10, sigmaMax: 3, sigmaMin: 0.3, count: 30,
  start: 'gaussian', schedule: 'scaled',
};
const TWO_UNEQUAL_MODES = [
  { mu: [-3, 0], w: 1.0, variance: 0.5 },
  { mu: [3, 0], w: 0.25, variance: 0.5 },
];
const PRESETS = {
  default: {
    components: null,  // the default three components
    sampler: {},
    hint: '',
  },
  weights: {
    components: TWO_UNEQUAL_MODES,
    sampler: { method: 'plain', count: 200 },
    hint: 'Two separated modes with weights 80 % and 20 %. Press Run: plain Langevin splits the ' +
      'samples about evenly, by where they started. Then switch Method to Annealed and run again: ' +
      'the shares come out close to the weights.',
  },
  unstable: {
    components: cloneDefaults().map((c) => ({ ...c, variance: 0.15 })),
    sampler: { method: 'plain', eta: 0.4, steps: 100 },
    hint: 'Narrow modes (variance 0.15) with step size 0.4. Press Run: the samples overshoot further ' +
      'on every step and leave the plot. Lower the step size below about twice the variance (0.3) ' +
      'and run again.',
  },
  lowNoise: {
    components: TWO_UNEQUAL_MODES,
    // Uniform start: a Gaussian start this narrow would put every sample between the modes.
    sampler: { method: 'annealed', sigmaMax: 0.5, sigmaMin: 0.1, count: 200, start: 'uniform' },
    hint: 'Annealed sampling whose largest noise (0.5) is too small to merge the two modes; the ' +
      'samples start uniformly over the plot. Press Run: the shares stay near an even split, as ' +
      'with plain Langevin. Raise the largest noise and run again.',
  },
};
const presetHint = document.getElementById('preset-hint');

function applyPreset(preset, showHint = true) {
  stopAll();
  const comps = preset.components || cloneDefaults();
  const fresh = cloneDefaults();
  comps.forEach((c, k) => { fresh[k] = { ...c, mu: [...c.mu] }; });
  state.components = fresh;
  state.count = comps.length;
  countSelect.value = String(state.count);
  Object.assign(sampler, SAMPLER_DEFAULTS, preset.sampler);
  presetHint.textContent = showHint ? preset.hint : '';
  presetHint.hidden = !presetHint.textContent;
  buildControls();
  restartSampler();
  draw();
}
for (const button of document.querySelectorAll('[data-preset]')) {
  button.addEventListener('click', () => applyPreset(PRESETS[button.dataset.preset]));
}

// ---- Events --------------------------------------------------------------------
countSelect.addEventListener('change', () => {
  stopAll();
  state.count = parseInt(countSelect.value, 10);
  buildControls();
  draw();
});
document.getElementById('stop-btn').addEventListener('click', stopAll);
document.getElementById('reset-btn').addEventListener('click', () => {
  stopAll();
  state.components = cloneDefaults();
  buildControls();
  setCamera(CAM_DEFAULT.az, CAM_DEFAULT.pitch);
});
document.getElementById('top-btn').addEventListener('click', () => setCamera(0, 90));
document.getElementById('tilt-btn').addEventListener('click', () => setCamera(CAM_DEFAULT.az, CAM_DEFAULT.pitch));
const surfaceCaption = document.getElementById('surface-caption');
function setSurface(kind) {
  options.surface = kind;
  document.getElementById('surface-select').value = kind;
  surfaceCaption.innerHTML = kind === 'energy'
    ? `Height shows the energy &minus;log&thinsp;<i>p</i>(<i>x</i>) above its current minimum, ` +
      `cut off at ${ENERGY_CLIP} nats; colour runs from yellow (likely) to purple (unlikely). ` +
      `The score is the downhill direction of this surface.`
    : `Height and colour show the density <i>p</i>(<i>x</i>), scaled to its current peak.`;
  draw();
}
document.getElementById('surface-select').addEventListener('change', (e) => setSurface(e.target.value));
document.getElementById('score-check').addEventListener('change', (e) => {
  options.showScore = e.target.checked;
  draw();
});
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', draw);
window.addEventListener('resize', resize);

// ---- Panels (tabs) ----------------------------------------------------------------
// Each panel shows a subset of the controls (chosen in the markup with
// data-panels) and a text on what to observe. Opening a panel other than the
// free one resets the page to that panel's starting configuration.
const PANELS = {
  score:    { preset: 'default',  samples: false },
  sampling: { preset: 'weights',  samples: true },
  schedule: { preset: 'weights',  samples: true, sampler: { method: 'annealed', schedule: 'fixed' } },
  step:     { preset: 'unstable', samples: true },
  free:     { preset: null,       samples: true },   // keeps the current configuration
};
const app = document.getElementById('app');
const tabButtons = [...document.querySelectorAll('.tabs [data-tab]')];

function setPanel(name) {
  if (!PANELS[name]) name = 'score';
  const panel = PANELS[name];
  currentPanel = name;
  app.setAttribute('data-tab', name);
  for (const button of tabButtons) {
    const on = button.dataset.tab === name;
    button.classList.toggle('active', on);
    button.setAttribute('aria-pressed', on);
  }
  options.showSamples = panel.samples;
  if (panel.preset) {
    options.noise = 0;
    options.followSampler = true;
    followCheck.checked = true;
    const preset = PRESETS[panel.preset];
    applyPreset({ ...preset, sampler: { ...preset.sampler, ...panel.sampler } }, false);
    setSurface('density');
  } else {
    refreshResults();
    refreshSamplerUi();
    draw();
  }
  // Keep the panel in the address, so a link can point at one.
  try { history.replaceState(null, '', `#${name}`); } catch (e) { /* not available */ }
}
for (const button of tabButtons) {
  button.addEventListener('click', () => setPanel(button.dataset.tab));
}

// ---- Init ------------------------------------------------------------------------
buildControls();
restartSampler();
resize();
setCamera(cam.az, cam.pitch);
setSurface(options.surface);
setPanel(typeof location !== 'undefined' ? location.hash.slice(1) : '');
