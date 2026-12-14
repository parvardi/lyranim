# Analytic number theory

## Dirichlet phasors

`models.phasors(sigma, n)` draws the partial sum $\sum_{n\le N} n^{-s}$ at $s=\sigma+it$ head to tail. `alternating=True` gives the eta function, which converges for $\sigma>0$. Bind $t$ to a slider so readers can search near a zero:

```python
from lyranim import Scene, models

scene = (Scene("Phasors")
         .slider("t", 0, 30, value=14.1347, step=0.0001, label="t")
         .model(models.phasors(0.5, 120, alternating=True, trail=True, readout=(720, 500)),
                center=(420, 300), scale=160, duration=10, slider="t", range=(0, 30)))
scene.validate()
```

**Be explicit about what the picture is.** A chain that ends near the origin illustrates a small partial sum. It does not verify a zero. Notebook 04 adds a numerical check: averaging consecutive partial sums, $|\eta(\tfrac12+14.134725i)| < 10^{-3}$ with 4000 terms.

## Contour shifts

To move a contour, draw it as a path and `morph` it into the shifted contour. The number of points may change, from 2 to 4 here. Narrate each step and export the narration as WebVTT:

```python
from lyranim import Axes

ax = Axes((-2.5, 3), (-4, 4), at=(90, 70), size=(560, 420))
perron = (Scene("Contour").add(ax.items(x_label=r"\sigma", y_label="t"), advance=False)
          .dot(ax.c2p(1, 0), name="pole", color="coral", radius=7)
          .narrate("Start on the line sigma equals two.", 2.2, cue="line")
          .path([ax.c2p(2, -3.5), ax.c2p(2, 3.5)], name="contour", color="cyan", arrow=True, duration=1.5)
          .wait(1)
          .narrate("Shift left past the pole.", 2.0, cue="shift"))
perron.morph("contour", [[ax.c2p(2, -3.5), ax.c2p(-0.5, -3.5), ax.c2p(-0.5, 3.5), ax.c2p(2, 3.5)]], duration=2.5)
perron.indicate("pole")
print(perron.to_webvtt())
```

`narrate` does not advance the clock, and segments may not overlap: here `wait(1)` lets the first one finish. `narrate(..., cue=...)` also adds a timeline cue. When the WebVTT track is loaded with `syncNarration`, clicking a word in the transcript seeks the scene to that cue.

## Data, models and illustrations

```python
import math

N = 1000
sieve = [True] * (N + 1); sieve[0] = sieve[1] = False
for p in range(2, 32):
    if sieve[p]:
        sieve[p * p :: p] = [False] * len(range(p * p, N + 1, p))
pi_1000 = sum(sieve)
assert pi_1000 == 168            # exact count
```

Plot exact counts, such as the sieve's π(x), in `ink`. Plot asymptotic models, such as li(x) and x/log x, in other colours and label them "model" (notebook 06). When you use a constant you did not compute, such as the first zeta zero, cite where it comes from.

## Calculation chains with reasons

`CalcChainBoard` writes the reason next to each equality. Use the `by=` text to cite a theorem, for example `by="unique factorisation"` or `by="Basel problem (Euler, 1734)"`, as in notebook 07.
