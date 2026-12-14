# Dynamical systems

## One integrator, two places

`science.rk45` ports the browser's Dormand–Prince 5(4) integrator step for step: the same tableau, error norm, step-size controller and Shampine dense output. On the Lorenz system from $(1,1,1)$ to $t=10$, Python and TypeScript take the same 511 accepted and 12 rejected steps and agree to about $10^{-12}$ (pinned in `python/tests/test_parity.py`).

```python
from lyranim import Scene, Axes, models, science

orbit = science.rk45(science.lorenz, [1, 1, 1], 40)
print(orbit.accepted, orbit.rejected, [round(v, 3) for v in orbit.states[-1]])
ax = Axes((-25, 25), (0, 55), at=(180, 40), size=(600, 460))
path = ax.polyline([(p[0], p[2]) for p in orbit.sample(1600)])
baked = Scene("Lorenz").add(ax.items(x_label="x", y_label="z"), advance=False).path(path, color="amber", width=1.2, duration=6)
baked.validate()
```

Use the **baked** form, a Python orbit drawn as a path, when the exact trajectory matters, for example to compare with a paper. Use the **live** form, `models.ode`, when readers should drag the initial condition:

```python
live = Scene("Live").model(models.ode("lorenz", [1, 1, 1], 30, handle="seed"), center=(480, 500), scale=8.5, duration=8)
live.validate()
```

For three-dimensional systems the live model plots the first and last coordinates, here x and z.

## Custom planar fields

`models.phase_portrait(fn, bounds, initial, horizon)` samples `fn` on a grid in Python (`resolution` cells per side). The browser interpolates the samples bilinearly. The tape holds the samples, not your function:

```python
import math
field = lambda p: (p[1], -math.sin(p[0]) - 0.25 * p[1])
spec = models.phase_portrait(field, [-3.5, 3.5, -3, 3], [2.8, 0], 20, resolution=28, handle="seed")
Scene("Pendulum").model(spec, center=(480, 270), scale=70, duration=6).validate()
```

`event=` stops an integration at the first sign change of a function, for example the time a ball hits the ground. Assert invariants in Python, such as decreasing energy, before you trust a picture (notebook 12).

## Cobwebs and bifurcations

Iterated maps fit `animate_value` (notebook 13). Each keyframe is a cobweb for one value of r, and a slider scrubs r. Avoid drawing thousands of dots for a bifurcation diagram: every item is stored in the tape. Draw summary curves instead, or bake a coarse image with a `field` item.
