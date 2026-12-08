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

**Langevin sampling.** Starting from arbitrary points, repeat

$$x \leftarrow x + \epsilon\,\nabla_x \log p(x) + \sqrt{2\epsilon}\;z, \qquad z \sim \mathcal{N}(0, I)$$

For a small step size $\epsilon$ and many steps, the samples become distributed according to $p$.
Only the score is needed, not the density itself. (Some texts write the same update with
$\epsilon/2$ and $\sqrt{\epsilon}$.)

**Noised distribution.** Adding Gaussian noise of level $\sigma$ to samples of $p$ gives
$p_\sigma = p * \mathcal{N}(0, \sigma^2 I)$. For a Gaussian mixture this is again a Gaussian
mixture, with the same weights and centers and every variance increased by $\sigma^2$:

$$p_\sigma(x) = \sum_k \pi_k\,\mathcal{N}(x;\ \mu_k,\ (s_k^2 + \sigma^2) I)$$

so the noised density and score are available in closed form; no score network is trained here.

**Annealed Langevin sampling** (Song & Ermon, 2019). Choose noise levels
$\sigma_1 > \sigma_2 > \dots > \sigma_L$ (a geometric sequence). For each level in turn, run
Langevin steps with the score of $p_{\sigma_i}$ and the step size

$$\alpha_i = \epsilon\,\frac{\sigma_i^2}{\sigma_L^2}$$

starting each level from where the previous one ended. At high noise the modes merge into one
broad distribution that is easy to explore; lowering the noise gradually sharpens it back into
the target.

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

**The plot**

- The surface shows the density $p(x)$ or the energy $-\log p(x)$; choose with **Surface**.
  The colour always means density: yellow is likely, purple is unlikely.
- White arrows show the score. Their length increases with the magnitude of the score but
  saturates, since the score grows without bound far from the modes.
- Drag the plot to tilt and rotate it.
  **Top view** looks straight down, like a heat map.
- **Noise level σ** shows the noised distribution $p_\sigma$ in place of the clean one.

**The mixture**

- Choose two or three components.
- Move a center by dragging its numbered marker on the plot, or by typing its coordinates.
- Each component has a weight and a variance slider. The ▶ button next to a slider sweeps that
  parameter back and forth automatically.

**The sampler**

- **Method** switches between annealed and plain Langevin sampling.
- Type in the step size $\epsilon$ (for annealed sampling, the step size of the final level), the
  total number of steps and the number of samples; press Enter or leave the box to apply. For
  annealed sampling, also type the number of noise levels and set the largest and smallest
  noise with their sliders.
- **Run / Pause**, **Step** and **Restart** control the run. Samples start uniformly at random
  on $[-5, 5]^2$.
- Samples and their trajectories are coloured by step size: red for the large steps of the early
  levels, fading to white for the small steps of the final level.
- With **Follow the sampler's noise level** ticked, the surface and arrows show the noise level
  the sampler is currently using during an annealed run.

## Main observations and interpretation

**1. The density plot hides the score; the energy plot shows it.**
In the $p(x)$ view the regions between and around the modes look flat, yet the arrows there are
long. In the $-\log p(x)$ view the arrows simply point downhill everywhere. The score is the
slope of the energy, not of the density, and the energy is the landscape Langevin sampling
actually moves on.

**2. Weights barely change the score near a mode.**
Sweep one component's weight: its peak in the $p(x)$ view rises and falls strongly, but in the
energy view its well only shifts up or down by the constant $-\log \pi_k$ and keeps its shape, and
the arrows inside it hardly move. Close to a mode the score carries almost no information about
how much probability mass that mode holds.

**3. Plain Langevin sampling gets the mode weights wrong.**
Make the weights unequal and run the plain sampler: each sample settles in whichever mode is
nearest to its starting point, so the share of samples per mode reflects the starting positions,
not the weights. This follows from observation 2, and from the low-density barrier between
modes, which a sample almost never crosses. In a test with two well-separated modes weighted
0.8 / 0.2 (2000 samples, 2000 steps), plain sampling put 52 % of the samples in the heavier
mode.

**4. Noise connects the modes.**
Raise the noise level: the components widen together, overlap and finally merge into a single
broad hump, and the arrows far from the centers now point towards the whole mixture with a
strength that depends on the weights. In the energy view, the barriers between the wells
disappear.

**5. Annealing recovers the weights.**
Run the annealed sampler with the display following its noise level. In the early, high-noise
levels (red) the samples move freely across the merged distribution and split between the
regions in proportion to their mass; as the noise drops (fading to white) the modes separate and
the samples are refined in place. In the same 0.8 / 0.2 test, annealed sampling put 79 % of the
samples in the heavier mode.

**6. The step size is a trade-off.**
A small step size moves the samples slowly, so a run may end before they have settled. A large
one makes the update unstable: for a Gaussian of variance $v$ the samples diverge once the step
size exceeds about $2v$, which is easy to trigger with a small variance or a large ratio
$\sigma_1 / \sigma_L$. Scaling the step size with $\sigma_i^2$ in annealed sampling keeps it
matched to the width of the distribution at each level.

**7. The final samples still carry the smallest noise.**
Annealed sampling ends at noise level $\sigma_L$, not zero, so its samples follow
$p_{\sigma_L}$: each cluster is slightly wider than the target, with variance
$s_k^2 + \sigma_L^2$. A smaller $\sigma_L$ reduces this, at the cost of more levels or smaller
steps.

## Reference

Y. Song and S. Ermon, "Generative Modeling by Estimating Gradients of the Data Distribution,"
NeurIPS 2019.
