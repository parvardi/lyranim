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

In 2.3 the TypeScript and Python step controllers compute the inverse fifth root using the same power-of-two normalization, five literal seeds and six Newton iterations. This removes the sensitivity to platform power functions. In the 40-second Lorenz regression with initial state `[1,1,1]`, the two SDKs check the bits of all 2,581 time and state records and 2,401 samples at 60 Hz. An orbit can differ from a 2.2 browser result after many steps. Matching bits across implementations does not establish accuracy over long chaotic trajectories. Derivatives that use platform-specific transcendental functions can still differ.

The live trace includes every accepted step boundary and the time grid requested by `samples`. It bisects a segment when the projected trajectory at the midpoint differs from the chord midpoint by more than 0.105 CSS pixel. This visual refinement helps resolve tight turns. The head and the trailing highlights follow integration time. They speed up when the system speeds up.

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

## Wave, heat and quantum fields

```ts
import { seq, pdeField, model, quantumPacket } from "lyranim"

const timing = { start: 0, duration: 10, ease: "linear" } as const
const initial = seq(64, y => seq(64, x => Math.exp(-((x-24)**2 + (y-32)**2)/14)))
const field = pdeField({
  initial, equation: "wave", speed: 1, horizon: 2.5, limits: [-0.4, 0.4], timing,
}, [60, 70], 400, 400)
const signal = model({
  type: "signal", equation: "heat", initial: [initial[32]], diffusivity: 0.1,
  center: [720, 382], scale: 225, span: 375, shade: true, horizon: 2.5, timing,
})
const { psi, density, deviation } = quantumPacket(0.5, 2, { sigma: 0.5, waveNumber: 3 })
```

`waveField1D`, `waveField2D`, `heatDiffusion1D`, `heatDiffusion2D`, `schrodinger1D` and `schrodinger2D` take initial samples, physical time, and optional coefficients. Schrödinger samples are complex pairs. For repeated queries, `periodicField(complexGrid, options)` caches the initial transform and returns a sampler. Rows advance in y and columns in x. The first sample represents the start of each interval. Omit repeated endpoints. Default physical lengths are 2π. Use `size: [lx,ly]` for grids and `length` for 1D convenience functions. The live model takes a one-row grid for a signal and an optional imaginary grid. Its horizon is the simulated duration, independent of playback. A slider may address the normalized interval [0,1].

The [periodic Fourier expansion](https://ocw.mit.edu/courses/18-311-principles-of-applied-mathematics-spring-2014/4767efbf0b7409f65b7bd12a6db09233_MIT18_311S14_Lecture33.pdf#page=1) evolves each retained mode directly. Wave modes oscillate at c|k| with optional initial velocity. The constant mode follows its initial velocity. Heat modes decay by exp(−D|k|²t). Free Schrödinger modes rotate by −ℏ|k|²t/(2m). All three use periodic boundaries. For nearest-neighbor diffusion choose `laplacian: "lattice"` to preserve nonnegative data up to roundoff. Spectral truncation can ring around sharp features. The sampler rejects negative diffusion time. Reverse scrubbing always samples from the original state.

For an unbounded domain use `quantumPacket` or `quantumPacket2D`. Each [free Gaussian](https://www2.oberlin.edu/physics/dstyer/ThePhysicsOfQM/PhysicsQM.pdf#page=254) spreads from an initial probability standard deviation σ to σ√(1+(ℏt/(2mσ²))²). The 2D packet uses independent axes. These models assume zero potential.

Scalar colors interpolate between hex palette stops and clamp at the specified limits. The player updates one pixel buffer per moving field and the vector exporters interpolate the same samples with horizontal gradients. Displays repeat the first samples at the far edges. Signals interpolate to at least 512 points by padding the spectrum, splitting an even Nyquist coefficient equally between positive and negative frequencies. Keep portable grids within 256×256 and signals within 8,192 samples.

## Probability and Markov chains

`probabilityDensity(x, law)` takes a normal (default), Laplace, uniform or exponential law, or a Gaussian kernel estimate from samples and a positive bandwidth. A normal scale is its standard deviation. `densityCurve(law, [left, right])` samples a plotting window. `probabilityMass(k, law)` accepts binomial and Poisson laws, with log factorials to avoid intermediate overflow.

```ts
import { stationaryDistribution, markovDistribution, model } from "lyranim"

const timing = { start: 0, duration: 10, ease: "linear" } as const
const transition = [[0.75,0.25],[0.5,0.5]]
const pi = stationaryDistribution(transition) // [2/3, 1/3]
const after = markovDistribution([1,0], transition, 8)
const bars = model({
  type: "markov", initial: [1,0], transition, steps: 8, labels: ["A", "B"],
  span: 300, center: [240,420], scale: 300, timing,
})
const estimate = model({
  type: "density", law: { type: "samples", data: [-2,-1,0,0.7,1.2], bandwidth: 0.58 },
  domain: [-4,4], span: 345, center: [700,420], scale: 700, timing,
})
```

Rows hold probabilities leaving one state. Input mass must sum to one within 1e−10. An integer step uses matrix powers, so periodic chains remain periodic. The animation interpolates bar heights between those steps. Dots illustrate the transported mass. Equilibrium uses a pivoted linear solve and rejects non-unique or poorly conditioned systems at a pivot tolerance of 1e−13. A unique stationary law need not be a limiting law.

## Attention and tensor routing

```ts
import { scaledDotProductAttention, model, tensorFlow } from "lyranim"

const timing = { start: 0, duration: 10, ease: "linear" } as const
const queries = [[1,0], [0,1]]
const keys = [[2,0], [0,2]]
const values = [[1,-1,0], [0,1,1]]
const { weights, output } = scaledDotProductAttention(queries, keys, values)
const attention = model({
  type: "attention", queries, keys, values, center: [480,270], scale: 60, timing,
})
const stages = [{ label: "V", values }, { label: "AV", values: output }]
const still = tensorFlow(stages, { routes: [weights], progress: 0.5 })
```

`attentionMatrix(Q,K,options)` returns the row-wise weights of [scaled dot-product attention](https://arxiv.org/pdf/1706.03762#page=4). Each logit is a dot product divided by √d. A stable softmax subtracts the row maximum. A positive temperature divides the shifted scores. An optional boolean mask allows true entries, and `causal` blocks later columns. A fully masked row is invalid. `scaledDotProductAttention` also returns raw scores and AV. The display rounds small weights and uses dashes for masked entries.

A tensor stage accepts a matrix or equal-size stacked slices. Specify routes in destination-by-source order between successive stages. Cyan and red cells represent positive and negative values on one common magnitude scale. A single arrowhead marks each connected destination. `model({type:"tensor", stages, routes, center, scale, timing})` sends pulses through successive transitions. The stages contain author-supplied values. The attention model computes its output from Q, K and V.

## Molecular projections and Miller planes

Serve the two example data files alongside the page running this code. Pass the file contents directly if the text is already available in your application.

```ts
import { parseCIF, parsePDB, crystalUnitCell, millerPlane, model } from "lyranim"

const timing = { start: 0, duration: 10, ease: "linear" } as const
const cifText = await fetch("./perovskite.cif").then(r => r.text())
const pdbText = await fetch("./water.pdb").then(r => r.text())
const cell = crystalUnitCell(parseCIF(cifText), { cutoff: 2.04 })
const section = millerPlane(cell.basis!, [1,1,0])
const orbit = model({
  type: "crystal", structure: cell, plane: [1,1,0], center: [480,270], scale: 54,
  camera: { projection: "perspective", focal: 13, theta: -0.25 },
  end: { theta: 1.8 }, timing,
})
const molecule = model({
  type: "molecule", structure: parsePDB(pdbText), center: [480,270], scale: 170, timing,
})
```

The example files [perovskite.cif](../examples/perovskite.cif) and [water.pdb](../examples/water.pdb) contain illustrative coordinates. `cubicPerovskite()` places an [ideal cubic ABO₃ motif](https://aflow.org/p/QUKL/) in a 4 Å box. Its six B–O connections use a length cutoff of 0.51 times the cell edge. The ball sizes and colors are visual conventions. Override `radii` in model units and `colors` by element.

* The [CIF 1.1](https://www.iucr.org/what-we-do/digital-standards/cif/cif1/file-syntax) reader supports conventional looped fractional and Cartesian site columns, quoted values, comments, multiline fields and numerical uncertainty suffixes. It reads the first data block or a named `block`. Listed [symmetry operations](https://www.iucr.org/__data/iucr/cifdic_html/1/cif_core.dic/Ispace_group_symop_operation_xyz.html) expand fractional positions by default. Set `symmetry: false` to keep the listed sites. Space group names alone do not expand a cell. Explicit geometry bonds support identity site codes. Cross-cell symmetry codes, refinement statistics, disorder ensembles and arbitrary dictionary categories are outside the importer.
* The [PDB reader](https://www.wwpdb.org/documentation/file-format-content/format33/sect9.html) reads fixed columns for ATOM, HETATM, TITLE and CRYST1. It selects the first model unless you specify `model`. The highest occupancy wins among alternate sites unless you supply an `alternate` letter. [CONECT](https://www.wwpdb.org/documentation/file-format-content/format33/sect10.html) pairs are de-duplicated. Repeated pairs carry no bond order here.
* `bondSource` records explicit pairs, estimates or none. By default the presence of explicit pairs disables inference. Use `bonds: "explicit"`, `"estimate"` or `"none"` to override. The distance estimate uses a supplied `cutoff` or 1.16 times the sum of [approximate covalent radii](https://uspex-team.org/online_utilities/uspex_manual/appendix_radii.html) in Å, with a 0.8 Å fallback. It searches only the Cartesian positions displayed. This is a drawing heuristic. Preserve your original files for chemical interpretation.
* `latticeBasis(lengths, angles)` takes the crystallographic α, β, γ angles in degrees. `crystalUnitCell` wraps fractional coordinates and shows adjacent boundary copies unless `boundary: false`. The [Miller polygon](https://dictionary.iucr.org/Miller_indices) intersects h·f = level with the fractional unit cube. The default integer level is nearest its center. Spacing uses the reciprocal basis without a factor of 2π. The translucent section is a reference layer behind the atoms.
* `molecularProjection` returns back-to-front balls, visible line segments, the section and renderable items. Perspective silhouettes sample the off-axis conic at 48 angles. Up to 96 visible atoms, all spheres participate in analytic bond occlusion. Larger structures clip bonds at their endpoints and interleave by depth, which can approximate crossings with unrelated atoms. A tape allows up to 4,096 atoms and 8,192 bonds per model. Choose a focal distance that keeps the camera outside the structure.
