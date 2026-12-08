// Wiring: sliders, buttons, dragging on the plot and the animation loop.

import { state, active, cloneDefaults, mixingWeights } from './mixture.js';
import { sampler, stepSize, currentLevel, resetSampler, samplerStep, advanceSampler } from './sampler.js';
import {
  view, cam, options, frame, canvas, markers, draw, resize, isFollowing, displayNoise,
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
  eps: document.getElementById('eps-slider'), epsValue: document.getElementById('eps-value'),
  steps: document.getElementById('steps-slider'), stepsValue: document.getElementById('steps-value'),
  count: document.getElementById('count-slider'), countValue: document.getElementById('count-value'),
  rate: document.getElementById('rate-slider'), rateValue: document.getElementById('rate-value'),
  trail: document.getElementById('trail-select'),
  method: document.getElementById('method-select'),
  levels: document.getElementById('levels-slider'), levelsValue: document.getElementById('levels-value'),
  smax: document.getElementById('smax-slider'), smaxValue: document.getElementById('smax-value'),
  smin: document.getElementById('smin-slider'), sminValue: document.getElementById('smin-value'),
  formula: document.getElementById('sampler-formula'),
  epsLabel: document.getElementById('eps-label'),
  annealedOnly: [...document.querySelectorAll('.annealed-only')],
  run: document.getElementById('run-btn'),
  status: document.getElementById('sampler-status'),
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

function refreshSamplerUi() {
  refreshNoiseUi();
  const annealed = sampler.method === 'annealed';
  const L = sampler.sigmas.length;
  const level = currentLevel();

  samplerUi.annealedOnly.forEach((el) => { el.hidden = !annealed; });
  samplerUi.formula.innerHTML = annealed
    ? `<i>x</i> &larr; <i>x</i> + <i>&alpha;<sub>i</sub></i>&thinsp;&nabla;log&thinsp;<i>p</i><sub><i>&sigma;<sub>i</sub></i></sub>(<i>x</i>) + ` +
      `&radic;(2<i>&alpha;<sub>i</sub></i>)&thinsp;<i>z</i>, &nbsp; ` +
      `<i>&alpha;<sub>i</sub></i> = <i>&epsilon;</i>&thinsp;<i>&sigma;<sub>i</sub></i>&sup2;&thinsp;/&thinsp;<i>&sigma;<sub>L</sub></i>&sup2;, &nbsp; <i>z</i> ~ N(0, <i>I</i>)`
    : `<i>x</i> &larr; <i>x</i> + <i>&epsilon;</i>&thinsp;&nabla;log&thinsp;<i>p</i>(<i>x</i>) + ` +
      `&radic;(2<i>&epsilon;</i>)&thinsp;<i>z</i>, &nbsp; <i>z</i> ~ N(0, <i>I</i>)`;
  samplerUi.epsLabel.innerHTML = annealed
    ? 'Final step size <i>&epsilon;</i>'
    : 'Step size <i>&epsilon;</i>';

  samplerUi.epsValue.textContent = sampler.eps < 0.01 ? sampler.eps.toFixed(4) : sampler.eps.toFixed(3);
  samplerUi.stepsValue.textContent = annealed
    ? `${sampler.steps}  (${Math.round(sampler.steps / L)} per level)`
    : sampler.steps;
  samplerUi.levelsValue.textContent = sampler.levels;
  samplerUi.smaxValue.textContent = sampler.sigmaMax.toFixed(1);
  samplerUi.sminValue.textContent = sampler.sigmaMin.toFixed(2);
  samplerUi.countValue.textContent = sampler.count;
  samplerUi.rateValue.textContent = `${sampler.rate} steps/s`;
  samplerUi.run.textContent = sampler.running ? 'Pause' : 'Run';
  samplerUi.status.textContent = annealed
    ? `step ${sampler.t} / ${sampler.steps} · level ${level + 1} / ${L} · σ = ${sampler.sigmas[level].toFixed(2)} · step size ${stepSize(level).toPrecision(2)}`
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
// the number of samples or steps starts a new run.
samplerUi.eps.addEventListener('input', () => {
  sampler.eps = Math.pow(10, parseFloat(samplerUi.eps.value));  // log-scale slider
  refreshSamplerUi();
  if (!running) draw();
});
samplerUi.rate.addEventListener('input', () => {
  sampler.rate = parseInt(samplerUi.rate.value, 10);
  refreshSamplerUi();
});
samplerUi.steps.addEventListener('input', () => {
  sampler.steps = parseInt(samplerUi.steps.value, 10);
  restartSampler();
  draw();
});
samplerUi.count.addEventListener('input', () => {
  sampler.count = parseInt(samplerUi.count.value, 10);
  restartSampler();
  draw();
});
// Changing the method or the noise schedule also starts a new run.
const restartOn = (el, event, apply) => el.addEventListener(event, () => {
  apply();
  restartSampler();
  draw();
});
restartOn(samplerUi.method, 'change', () => { sampler.method = samplerUi.method.value; });
restartOn(samplerUi.levels, 'input', () => { sampler.levels = parseInt(samplerUi.levels.value, 10); });
restartOn(samplerUi.smax, 'input', () => { sampler.sigmaMax = parseFloat(samplerUi.smax.value); });
restartOn(samplerUi.smin, 'input', () => { sampler.sigmaMin = parseFloat(samplerUi.smin.value); });
samplerUi.trail.addEventListener('change', () => {
  sampler.trail = parseInt(samplerUi.trail.value, 10);
  draw();
});
samplerUi.run.addEventListener('click', () => setSamplerRunning(!sampler.running));
document.getElementById('step-btn').addEventListener('click', () => {
  if (sampler.t >= sampler.steps) restartSampler();
  sampler.running = false;
  samplerStep();
  refreshSamplerUi();
  draw();
});
document.getElementById('restart-btn').addEventListener('click', () => {
  restartSampler();
  draw();
});

// ---- Camera controls ----------------------------------------------------------
const pitchSlider = document.getElementById('pitch-slider');
const azSlider = document.getElementById('az-slider');

function setCamera(az, pitch) {
  cam.az = ((az + 180) % 360 + 360) % 360 - 180;  // wrap to [-180, 180)
  cam.pitch = Math.min(PITCH_MAX, Math.max(PITCH_MIN, pitch));
  azSlider.value = cam.az;
  pitchSlider.value = cam.pitch;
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
let drag = null;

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
    canvas.style.cursor = hitTest(px, py, reach(e)) >= 0 ? 'grab' : 'move';
    return;
  }
  const dx = px - drag.x0, dy = py - drag.y0;
  if (drag.type === 'cam') {
    // Horizontal drag rotates the plane, vertical drag changes its slope.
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
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);

// On touch screens, a touch that starts on a center drags it instead of
// scrolling the page; elsewhere a vertical swipe still scrolls the page.
canvas.addEventListener('touchstart', (e) => {
  const t = e.touches[0];
  const rect = canvas.getBoundingClientRect();
  if (hitTest(t.clientX - rect.left, t.clientY - rect.top, 24) >= 0) e.preventDefault();
}, { passive: false });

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
pitchSlider.addEventListener('input', () => setCamera(cam.az, parseFloat(pitchSlider.value)));
azSlider.addEventListener('input', () => setCamera(parseFloat(azSlider.value), cam.pitch));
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

// ---- Init ------------------------------------------------------------------------
buildControls();
restartSampler();
resize();
setCamera(cam.az, cam.pitch);
setSurface(options.surface);
