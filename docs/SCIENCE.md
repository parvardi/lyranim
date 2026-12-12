# Scientific animation

## Adaptive trajectories

```ts
import { rk45Trajectory, lorenz, samplePhaseField, model } from "lyranim"

const orbit = rk45Trajectory(lorenz, [1, 1, 1], 24, { rtol: 1e-8, atol: 1e-10 })
const atTwoSeconds = orbit.at(2)
const frames = orbit.sample(24 * 60) // includes both endpoints
const system = samplePhaseField(([x, y]) => [y, -Math.sin(x) - 0.12 * y], [-3, 3, -2, 2])
const portrait = model({
  type: "ode", system, initial: [2, 0], handle: "seed", horizon: 18,
  center: [480, 270], scale: 85, guide: true,
  timing: { start: 0, duration: 8, ease: "linear" },
})
```

A derivative receives time and a state vector. Pass an end time or a pair of start and end times in either order. `lorenz`, `pendulum`, `lotkaVolterra` and `vanDerPol` are built in. The live model accepts these names, positional `parameters`, a physical time `horizon`, and an optional draggable `handle`. The Lorenz projection uses x and z, centered at (0,25). Dragging preserves y. Other portraits use the first two coordinates, centered at (0,0). Set `origin` to change the data center. Bounds are [left, right, bottom, top] in data units. The portable custom field records values at a uniform lattice and interpolates them bilinearly. The solver integrates the sampled field, so check convergence as you refine that lattice too.

The embedded [Dormand–Prince pair](https://katana.iwr.uni-heidelberg.de/pdfs/NumODE21_notes.pdf#page=40) advances with the fifth-order estimate. It controls the RMS embedded error against `atol + rtol * max(abs(old), abs(next))` per component. The defaults are 1e−9 and 1e−7 for the numerical API. The live model uses 1e−8 and 1e−6. A [quartic continuous extension](https://mesastar.org/mesa/num/private/mod_dopri5.f.gcov.html) supplies dense samples. `times`, `states`, `accepted`, `rejected` and `evaluations` describe the solve. Sampling past the interval returns the nearest endpoint. The optional scalar `event` stops at the first bracketed sign change. Use `maxStep` to resolve repeated crossings. Tangencies or two roots within one step can be missed.

`odeStreamplot((point, time) => velocity, seeds, bounds)` uses the v1 planar field convention. It traces both time directions by default. Specify `direction: "forward"` or `"backward"` for one branch. Each branch ends at its first bracketed window exit. Local error controls do not imply a global error bound for chaotic or stiff equations. The demo systems are mathematical models. No observational measurements or formal verification are implied.
