# Annealed Langevin Sampling on a 2D Gaussian Mixture

An interactive visualization of the score function and of (annealed) Langevin sampling, on a
two-dimensional mixture of two or three Gaussians.

Course project for *Topic in System Software: Mathematical Principles of Diffusion Models*.

**Live page:** https://kkhj0728.github.io/

## Mathematical background

**Target distribution.** A mixture of $K$ isotropic Gaussians with weights $\pi_k$, centers $\mu_k$
and variances $s_k^2$:

$$p(x) = \sum_{k=1}^{K} \pi_k \, \mathcal{N}(x;\ \mu_k,\ s_k^2 I)$$

**Score.** The score is the gradient of the log density. For a mixture it is a weighted average of
the pulls towards each center, weighted by the posterior probability $r_k(x)$ that $x$ came from
component $k$:

$$\nabla_x \log p(x) = \sum_k r_k(x)\,\frac{\mu_k - x}{s_k^2},
\qquad r_k(x) = \frac{\pi_k\,\mathcal{N}(x;\mu_k,s_k^2 I)}{p(x)}$$

Equivalently, the score is the downhill direction of the energy $E(x) = -\log p(x)$.

**Langevin sampling.** Starting from points drawn from some initial distribution (often a
Gaussian), repeat

$$x_{n+1} = x_n + \eta\,\nabla_x \log p(x_n) + \sqrt{2\eta}\;\epsilon_n, \qquad \epsilon_n \sim \mathcal{N}(0, I)$$

For a small step size $\eta$ and many steps, the samples become distributed according to $p$.
Only the score is needed, not the density itself.

**Noised distribution.** Adding Gaussian noise of level $\sigma$ to samples of $p$ gives
$p_\sigma = p * \mathcal{N}(0, \sigma^2 I)$. For a Gaussian mixture this is again a Gaussian
mixture, with the same weights and centers and every variance increased by $\sigma^2$:

$$p_\sigma(x) = \sum_k \pi_k\,\mathcal{N}(x;\ \mu_k,\ (s_k^2 + \sigma^2) I)$$

so the noised density and score are available in closed form; no score network is trained here.

**Annealed Langevin sampling** (Song & Ermon, 2019). Fix a ladder of noise levels
$0 < \sigma_1 < \sigma_2 < \dots < \sigma_L$ (here a geometric sequence) and draw the starting
points from $\mathcal{N}(0, \sigma_L^2 I)$. For $\ell = L, L-1, \dots, 1$, run Langevin steps
with the score of $p_{\sigma_\ell}$ and the step size

$$\eta_\ell = \delta\,\frac{\sigma_\ell^2}{\sigma_1^2}, \qquad \delta > 0$$

starting each level from where the level above it finished. At the top level the modes are merged
into one broad distribution that is easy to explore; each smaller level refines the result as the
distribution sharpens back into the target.

## Code

The page is plain HTML, CSS and JavaScript with no external libraries or build step.

| File | Role |
|---|---|
| `index.html` | Page markup: the plot canvas and all controls |
| `css/style.css` | Styling, including light and dark themes |
| `js/mixture.js` | The mixture: density, log density and score, each with an optional noise level |
| `js/sampler.js` | Plain and annealed Langevin stepping and the noise schedule |
| `js/view.js` | Orthographic 3D projection and all drawing (surface, score arrows, samples, markers) |
| `js/main.js` | Sliders, buttons, dragging on the plot and the animation loop |

`mixture.js` and `sampler.js` contain only the mathematics and do not touch the page. The log
density and score are computed in log space, so they stay finite far from every center where the
density itself underflows to zero.

To run it locally, serve the folder and open http://localhost:8000 (opening `index.html` directly
as a file does not work, because browsers block JavaScript modules loaded from a file):

```
python3 -m http.server
```

## How to use

**Panels**

The tabs above the plot split the page into five panels. Each shows only the controls it needs,
with a short text on what to try, what to observe and why. Opening a panel resets the page to
that panel's starting configuration, except for the last one.

| Panel | Starting configuration | Controls |
|---|---|---|
| Energy, score and noise | Three equal components, no sampler | Surface, score field, noise level, the mixture |
| Plain vs annealed | Two modes weighted 80 % / 20 %, plain sampling | Method, noise ladder, start, run controls |
| Fixed vs decreasing step | The same two modes, annealed sampling with a fixed step size | Step size rule, step size, run controls |
| Step size | Narrow modes, step size 0.4, plain sampling | Step size, number of steps, run controls |
| Free exploration | Whatever the previous panel left | Everything, plus the presets |

The sections below describe the controls; not every control appears in every panel.

**The plot**

- The surface shows the density $p(x)$ or the energy $-\log p(x)$; choose with **Surface**.
  The colour always means density: yellow is likely, purple is unlikely.
- White arrows show the score. Their length increases with the magnitude of the score but
  saturates, since the score grows without bound far from the modes.
- Drag the plot to tilt and rotate it.
  **Top view** looks straight down, like a heat map.
- **Noise level σ** shows the noised distribution $p_\sigma$ in place of the clean one.

**Presets**

In the Free exploration panel, four buttons set up the mixture and the sampler in one click,
each with a short instruction:
the default setup; two separated modes with unequal weights; a step size too large for narrow
modes; and annealing with too little noise to merge the modes.

**The mixture**

- Choose two or three components.
- Move a center by dragging its numbered marker on the plot, or by typing its coordinates.
- Each component has a weight and a variance slider. The ▶ button next to a slider sweeps that
  parameter back and forth automatically.

**The sampler**

- **Method** switches between annealed and plain Langevin sampling.
- Type in the step size $\eta$ (for annealed sampling, the base step size $\delta$, which is the
  step size of the smallest level), the total number of steps and the number of samples; press
  Enter or leave the box to apply. For annealed sampling, also type the number of noise levels
  $L$ and set the largest noise $\sigma_L$ and the smallest noise $\sigma_1$ with their sliders.
- **Run / Pause**, **Step** and **Restart** control the run.
- **Start** chooses where the samples begin: from a Gaussian centred on the origin
  ($\mathcal{N}(0, \sigma_L^2 I)$ for annealed sampling, $\mathcal{N}(0, 3^2 I)$ for plain),
  uniformly at random on $[-5, 5]^2$, or all at one point, which is set by clicking on the plot.
- Below the buttons, the share of samples in each component is shown next to that component's
  weight. A sample is counted for the component it most likely came from.
  A second line keeps the outcome of the last finished run of each variant (plain, annealed,
  annealed with a fixed step), so that two of them can be compared.
- **Step size rule** (annealed only) chooses between the decreasing step size $\eta_\ell$ above
  and one fixed step size $\eta$ used at every noise level.
- Samples and their trajectories are coloured by step size: red for the large steps of the
  high-noise levels run first, fading to white for the small steps of the final level.
- With **Follow the sampler's noise level** ticked, the surface and arrows show the noise level
  the sampler is currently using during an annealed run.

## Main observations and interpretation

**1. The density plot hides the score; the energy plot shows it.**
In the $p(x)$ view the regions between and around the modes look flat, yet the arrows there are
long. In the $-\log p(x)$ view the arrows simply point downhill everywhere. The score is the
slope of the energy, not of the density, and the energy is the landscape Langevin sampling
actually moves on.

**2. Plain Langevin sampling gets the mode weights wrong; annealing recovers them.**
Make the weights unequal and run the plain sampler: each sample settles in whichever mode is
nearest to its starting point, so the share of samples per mode reflects the starting positions,
not the weights. Close to a mode the score says almost nothing about how much probability mass
that mode holds, and a sample almost never crosses the low-density barrier between modes.
Now run the annealed sampler with the display following its noise level. In the early,
high-noise levels (red) the modes are merged into one broad distribution, so the samples move
freely across it and split between the regions in proportion to their mass; as the noise drops
(fading to white) the modes separate and the samples are refined in place. In a test with two
well-separated modes weighted 0.8 / 0.2 (2000 samples, 2000 steps), plain sampling put 52 % of
the samples in the heavier mode and annealed sampling 79 %.

**3. The step size is a trade-off.**
A small step size moves the samples slowly, so a run may end before they have settled. A large
one makes the update unstable: for a Gaussian of variance $v$ the samples diverge once the step
size exceeds about $2v$, which is easy to trigger with a small variance or a large ratio
$\sigma_L / \sigma_1$. Scaling the step size with $\sigma_\ell^2$ in annealed sampling keeps it
matched to the width of the distribution at each level.

**4. The final samples still carry the smallest noise.**
Annealed sampling ends at noise level $\sigma_1$, not zero, so its samples follow
$p_{\sigma_1}$: each cluster is slightly wider than the target, with variance
$s_k^2 + \sigma_1^2$. A smaller $\sigma_1$ reduces this, at the cost of more levels or smaller
steps.

## Reference

Y. Song and S. Ermon, "Generative Modeling by Estimating Gradients of the Data Distribution,"
NeurIPS 2019.
