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

## Fourier drawing

```ts
import { fourierEpicycles, glyphContours, model } from "lyranim"

const wave = fourierEpicycles("M-1,0 A1,1 0 1,0 1,0 A1,1 0 1,0 -1,0Z", {
  harmonics: 24, samples: 512,
})
const pen = wave.at(0.3)
const radii = wave.chain(0.3)

// Run once in a browser after loading KaTeX and the player styles.
const contours = await glyphContours("\\pi")
const ink = model({
  type: "fourier", contours, harmonics: 48, circles: 18, guide: true,
  center: [480, 270], scale: 172, timing: { start: 0, duration: 8, ease: "linear" },
})
```

An XY pair represents x + iy. A plain array supplies uniform time samples, omitting one repeated endpoint. Pass `samples` to redistribute by arc length before the transform. Cubic chains, path geometry and SVG path data default to 512 equidistant samples. The path closes with a straight segment if necessary. Supply raw path data to `parseSvgPath`, including relative commands and [elliptical arcs](https://www.w3.org/TR/SVG/implnote.html#ArcConversionEndpointToCenter). Transform units and the y direction explicitly when moving from SVG screen space to a y-up model.

`fourierTransform(points)` uses forward normalization by N. Pass `true` as the second argument for the unscaled inverse. The radix-two FFT and a chirp convolution handle arbitrary lengths up to 65,536. `harmonics` counts non-DC coefficients in descending amplitude. The center is the DC term. `rmsError` is the root mean square residual on the signal samples by Parseval's identity. It is independent of the display limit on `circles`.

Use `fourierContours` for multiple paths. `glyphContours` traces a trusted KaTeX rendering at 384 pixels by default. This samples visible ink, including inner loops, with marching squares. It normalizes the longer side to 2, y up. Increase `resolution` up to 1024 for finer strokes. Check tiny details, font availability and complex stretchy accents when capturing new symbols. Serialize the resulting arrays into the scene to keep playback deterministic.
