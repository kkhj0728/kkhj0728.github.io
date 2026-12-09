# Annealed Langevin Sampling on a 2D Gaussian Mixture

An interactive visualization of the score function and of (annealed) Langevin sampling, on a
two-dimensional mixture of two or three Gaussians.

Course project for *Topic in System Software: Mathematical Principles of Diffusion Models*.

**Live page:** https://kkhj0728.github.io/

## Mathematical background

**Target distribution.** A mixture of $K$ isotropic Gaussians with weights $\pi_k$, centers $\mu_k$
and variances $s_k^2$:

$$p(x) = \sum_{k=1}^{K} \pi_k \mathcal{N}(x;\ \mu_k,\ s_k^2 I)$$

**Score.** The score is the gradient of the log density. For a mixture it is a weighted average of
the pulls towards each center, weighted by the posterior probability $r_k(x)$ that $x$ came from
component $k$:

$$\nabla_x \log p(x) = \sum_k r_k(x) \frac{\mu_k - x}{s_k^2},
\qquad r_k(x) = \frac{\pi_k \mathcal{N}(x;\mu_k,s_k^2 I)}{p(x)}$$

Equivalently, the score is the downhill direction of the energy $E(x) = -\log p(x)$.

**Langevin sampling.** Starting from points drawn from some initial distribution (often a
Gaussian), repeat

$$x_{n+1} = x_n + \eta \nabla_x \log p(x_n) + \sqrt{2\eta} \epsilon_n, \qquad \epsilon_n \sim \mathcal{N}(0, I)$$

For a small step size $\eta$ and many steps, the samples become distributed according to $p$.
Only the score is needed, not the density itself.

**Noised distribution.** Adding Gaussian noise of level $\sigma$ to samples of $p$ gives
$p_\sigma = p * \mathcal{N}(0, \sigma^2 I)$. For a Gaussian mixture this is again a Gaussian
mixture, with the same weights and centers and every variance increased by $\sigma^2$:

$$p_\sigma(x) = \sum_k \pi_k \mathcal{N}(x;\ \mu_k,\ (s_k^2 + \sigma^2) I)$$

so the noised density and score are available in closed form; no score network is trained here.

**Annealed Langevin sampling** (Song & Ermon, 2019). Fix a ladder of noise levels
$0 < \sigma_1 < \sigma_2 < \dots < \sigma_L$ (here a geometric sequence) and draw the starting
points from $\mathcal{N}(0, \sigma_L^2 I)$. For $\ell = L, L-1, \dots, 1$, run Langevin steps
with the score of $p_{\sigma_\ell}$ and the step size

$$\eta_\ell = \delta \frac{\sigma_\ell^2}{\sigma_1^2}, \qquad \delta > 0$$

starting each level from where the level above it finished. At the top level the modes are merged
into one broad distribution that is easy to explore; each smaller level refines the result as the
distribution sharpens back into the target.

**Why noise is added.** Noise serves two purposes (Song & Ermon, 2019):

- *Crossing between modes.* Plain Langevin converges to $p$ in theory, but separated modes are
  divided by regions of low density that it must cross by chance, so a finite run reports
  whichever mode each sample started near. The noise fills these regions in, and the annealed
  sampler reaches roughly the right weights in a few hundred steps. The result is approximate:
  each level runs a finite number of steps, and the final samples follow $p_{\sigma_1}$ rather
  than $p$.
- *A usable score everywhere.* In a real model the score is a network trained on data. Where the
  data lies on a low-dimensional manifold, the score of the data distribution is undefined off it,
  and the network gets no training signal in regions where no data was observed. The noised
  distribution $p_\sigma$ has full support, so its score is well defined everywhere and can be
  learned.

This page uses the exact score of a Gaussian mixture, so only the first purpose is visible here.

## Code

The page is plain HTML, CSS and JavaScript with no external libraries or build step.

| File | Role |
|---|---|
| `index.html` | Page markup: the panel tabs and their texts, the plot canvas and all controls |
| `css/style.css` | Styling, including light and dark themes |
| `js/mixture.js` | The mixture: density, log density and score, each with an optional noise level |
| `js/sampler.js` | Plain and annealed Langevin stepping, the noise ladder, the step size rule and the count of samples per component |
| `js/view.js` | Orthographic 3D projection and all drawing (surface, score arrows, samples, markers, colour scale) |
| `js/main.js` | Panels and presets, sliders, buttons, dragging on the plot and the animation loop |

`mixture.js` and `sampler.js` contain only the mathematics and do not touch the page. Which
controls a panel shows is declared in the markup (`data-panels`) and applied by the stylesheet. The log
density and score are computed in log space, so they stay finite far from every center where the
density itself underflows to zero.

To run it locally, serve the folder and open http://localhost:8000 (opening `index.html` directly
as a file does not work, because browsers block JavaScript modules loaded from a file):

```
python3 -m http.server
```

## How to use

The tabs above the plot split the page into four panels. Each shows only the controls it needs,
with a short text on what to try, what to observe and why. Opening one of the first three resets
the page to that panel's starting configuration.

| Panel | Starting configuration | Controls |
|---|---|---|
| Energy, score and noise | Three equal components, no sampler | Surface, score field, noise level, the mixture |
| Plain vs annealed | Two modes weighted 80 % / 20 %, plain sampling, 200 samples | Method, noise ladder, start, run controls |
| Fixed vs decreasing step | The same two modes, annealed sampling with a fixed step size of 0.01 | Step size rule, step size, run controls |
| Free exploration | Whatever the previous panel left | Everything, plus presets and parameter sweeps |

What is not evident from the labels on the page:

- **Plot.** Drag it to tilt and rotate. The colour always means density, also on the energy
  surface. The arrow length saturates, since the score grows without bound far from the modes.
- **Mixture.** Move a center by dragging its numbered marker or by typing its coordinates.
- **Noise level.** During an annealed run the plot shows the noise level the sampler is currently
  using, and the slider is locked until **Restart**.
- **Sample colours.** Samples and trajectories are coloured by step size: red for the large steps
  of the first, high-noise levels, fading to white for the small steps of the last level.
- **Shares.** Below the run buttons, the share of samples in each component is shown next to
  that component's weight. A sample is counted for the component whose density is highest at its
  position, so the shares match the weights only for well-separated modes. A second line keeps
  the result of the last finished run of each variant for comparison.
- **Start.** With "one point", click on the plot to set where all samples begin.
- **Step size.** The box holds $\delta$ under the decreasing rule
  $\eta_\ell = \delta \sigma_\ell^2/\sigma_1^2$, and $\eta$ itself under the fixed rule or with
  plain sampling.

## Main observations and interpretation

The first three observations are the subjects of the first three panels. The figures quoted are
averages over 4000 samples, computed with the page's own sampler code in the corresponding
panel's starting configuration (two modes at $(\pm 3, 0)$ with variance 0.5 and weights
0.8 / 0.2, 500 steps, $L = 10$, $\sigma_L = 3$, $\sigma_1 = 0.3$); a single run on the page uses
200 samples and varies by a few percent.

**1. The density plot hides the score; the energy plot shows it.** *(Energy, score and noise)*
In the $p(x)$ view the regions between and around the modes look flat, yet the arrows there are
long. In the $-\log p(x)$ view the arrows simply point downhill everywhere. The score is the
slope of the energy, not of the density, and the energy is the landscape Langevin sampling
actually moves on.

**2. Plain Langevin sampling gets the mode weights wrong; annealing recovers them.**
*(Plain vs annealed)*
With plain sampling each sample settles in whichever mode is nearest to its starting point, so
the share of samples per mode reflects the starting positions, not the weights. Close to a mode
the score says almost nothing about how much probability mass that mode holds, and a sample
almost never crosses the low-density barrier between modes. With annealed sampling, the first,
high-noise levels (red) see the modes merged into one broad distribution, so the samples move
freely across it and split between the regions in proportion to their mass; as the noise drops
(fading to white) the modes separate and the samples are refined in place. Plain sampling put
52 % of the samples in the mode of weight 0.8, annealed sampling about 78 %.

**3. With decreasing noise, the step size has to decrease too.** *(Fixed vs decreasing step)*
The noised distribution is wide at the first levels and narrow at the last, and no single step
size suits both. Annealed sampling with a small fixed step (0.01) ends with tight clusters but
only 60 % of the samples in the heavier mode: the step is too short to move samples across the
wide early distribution. A large fixed step (1) explores, but is too coarse for the narrow final
level: the clusters come out with a variance of about 3.0 where 0.59 is expected. An intermediate
value is a compromise (0.3 reaches the right split, with clusters about 40 % too wide). The decreasing step
$\eta_\ell = \delta \sigma_\ell^2/\sigma_1^2$ with $\delta = 0.01$ gives both: about 78 % and a
variance of 0.59. For a single Gaussian of variance $v$ the update even diverges once the step
size exceeds $2v$, which the "Unstable step size" preset shows.

**4. The final samples still carry the smallest noise.**
Annealed sampling ends at noise level $\sigma_1$, not zero, so its samples follow
$p_{\sigma_1}$: each cluster is slightly wider than the target, with variance
$s_k^2 + \sigma_1^2$ (0.59 in place of 0.5 above). A smaller $\sigma_1$ reduces this, at the
cost of more levels or smaller steps.

## Reference

Y. Song and S. Ermon, "Generative Modeling by Estimating Gradients of the Data Distribution,"
NeurIPS 2019.
