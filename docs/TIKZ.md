# TikZ to motion

The [dialect coverage matrix](DIALECT_COVERAGE.md) distinguishes probed syntax, mapped animations and installed TeX libraries.

## Construction packs in 2.3

`compileTikz` returns named coordinates, primitives, the stage origin and scale. `fromTikz` adds the clock, slider bindings and draggable points. Each accepts the same `TikzOptions`. To keep a construction-only Worker small, import one focused compiler from `lyranim/tikz`. No TeX installation, DOM or file API participates in compilation.

```ts
import { compileTkz, fromTikz, toTikzTex } from "lyranim/tikz"
const source = String.raw`\begin{tikzpicture}
\tkzDefPoints{0/0/A,4/0/B,1/3/C}
\tkzDefTriangleCenter[circum](A,B,C)\tkzGetPoint{O}
\tkzDrawPolygon(A,B,C)
\tkzDrawCircle[blue](O,A)
\tkzLabelPoints[below](A,B,O)
\tkzLabelPoints[above](C)
\end{tikzpicture}`
const center = compileTkz(source).coordinates.O
const tape = fromTikz(source, { duration: 4 })
const page = toTikzTex(tape, 4000, { theme: "warm-monograph" })
```

| Compiler | Accepted forms and scope |
| --- | --- |
| `compileTkz` | tkz-base and tkz-euclide points, triangle centers (including ex, Spieker, Nagel, Gergonne, Mittenpunkt and Feuerbach), midpoint, mediator, parallel, orthogonal, altitude, tangent and bisector lines, LL/LC/CC intersections and result registers, polygons, circles, segments, point labels, angle and equal-length marks. |
| `compilePlots` | Cartesian axes, `name path` and `fill between[of=a and b]` over increasing x runs, rectangular groups up to 16 panels, polar axes in degrees and explicit horizontal or vertical errors such as `(2,3) +- (0,.2)`. Use explicit axis limits and `scale only axis` for geometric comparisons. |
| `compileTrees` | Bracketed forest with common `for tree` spacing and named nodes, or tikz-qtree `\Tree`. Fixed leaf pitch and centered parents. At most 512 nodes and 48 levels below the root. |
| `compileTables` | tkz-tab `Init`, `Line` and `Var`, including signs, zeros, dividers, extrema and paired one-sided values. Young diagrams via `ytableau`, `\ytableaushort`, `\young` or `\yng`. Up to 512 cells. |
| `compileCircuits` | circuitikz two-terminal paths with R, L, C, diode, switch, battery, current and voltage sources. Quantikz rectangular gate arrays with sticks, gates, controls, targets, swaps, wires and meters. |
| `compileWeave` | Braid pics or `\braid` with signed adjacent generators. Knot strands are cut at geometric crossings with `clip width` and `flip crossing`. |
| `compileTikz` | All packs plus circular `\spy` insets for paths and dots. Shared core operations include positioned states, initial and accepting markers, loop edges, fitted frames, grid, dots and clipped hatches. |

For an excenter, tkz selects the center opposite the second vertex. For a non-equilateral triangle the Feuerbach contact is on the ray from the nine-point center through the incenter. TeX Live 2024 can interchange antipodal endpoints when ordering a diameter by a rounded angle. The [contact example](../tests/tikz-v23/22-contact.tex) disambiguates the pair with `next to=A` for that specific triangle. Lyranim computes the contact directly.

The compiler uses bounded data grammars. The [coverage matrix](DIALECT_COVERAGE.md#ctan-packages-and-extensions) links to tested inputs that illustrate supported spellings. Arbitrary package macros, TeX box layout, the full forest packing algorithm and electrical or quantum simulation are outside their scope. An unsupported style can fall back to the theme. Export produces a standalone, editable vector snapshot of the selected frame. Retain the source or tape for controls, semantic construction history and re-editing the original macros.

`npm run check:tikz-v23` runs pdfLaTeX with shell escape disabled on the trusted fixtures, compares named PGF coordinates in centimetres, and runs both themes through Chromium, measured export, a second pdfLaTeX pass and re-import. The strict `< 0.003 cm` bound concerns the measured anchors and dimensions in [native.json](../tests/tikz-v23/native.json). It does not describe glyph metrics or equivalence of arbitrary rendered figures. The references include Young box extents and positions relative to the first quantum cell. The ordinary test suite replays these references without TeX.

## Upgrade a book or article

[Inspect the example gallery](https://parvardi.github.io/lyranim/manuscript/) and [read its source](../examples/manuscript.tex). The four figures exercise a perpendicular foot and angle marks, a moving point constructed from a circle and a chord, a commuting square and a Gaussian graph.

After installing the [package](RELEASE.md), add Playwright to the project that will run the audit.

```sh
npm install -D playwright
npx playwright install chromium
npx lyranim upgrade-tex manuscript.tex
npx lyranim upgrade-tex chapter.tex -o chapter-gallery
```

The first command on a manuscript creates `manuscript-lyranim/` beside the source. Use an empty directory or an existing upgrader directory. The original file stays intact. The CLI reads text and never invokes TeX on it.

| Output | What it preserves |
| --- | --- |
| `index.html` | Self-contained preview, switchable themes, original figure text, selectable formulas and data downloads |
| `manifest.json` | SHA-256 of the input, figure IDs and hashes, locations, status, diagnostics and measured audits |
| `manifest.tex` | Standalone document containing the round-tripped snapshots |
| `figure-001.source.tex` | Exact environment from the manuscript, including comments |
| `figure-001.json` | Seekable scene with source lines and expanded input in `metadata.manuscript` |
| `figure-001.tex` | Measured, editable TikZ for the final frame on warm paper |

The extractor follows document order. It recognizes `tikzpicture`, `tikzcd` and PGFPlots `axis` environments. A picture wrapping one axis counts once. Ordinary comments, `\verb`, verbatim examples, listings, minted examples and simple `\iffalse` sections stay outside the figure list. A preceding `% @title` or enclosing figure caption names the study. Line ranges are one-based and inclusive. String offsets count UTF-16 code units with an exclusive end.

Put constant definitions and reusable styles above their first use. For example, `\newcommand{\lengthAB}{5}`, `\newcommand{\accentcolor}{teal}`, `\definecolor{ink}{HTML}{007568}` and `\tikzset{side/.style={draw=ink,thick}}` are supported. A scalar with a matching `@slider` name keeps the TeX definition as the print default and becomes adjustable in the player. Simple `\providecommand` and `\renewcommand` definitions work too. Literal expansion is bounded. Parameterized macros, arbitrary TeX programs, file inclusion, complex scoping, nested pictures and multi-axis compositions are outside the reader’s scope. Expand those constructions into explicit figures first. Use `extractFigures(source)` from `lyranim/tikz` to inspect candidates without a browser.

Geometry includes `($(A)!0.4!60:(B)$)` for a scaled, rotated segment and `($(A)!(P)!(B)$)` for the foot of a perpendicular. Named paths allow segment and circle intersections. The example combines `\foreach`, `pic` angle and right-angle marks, quoted arc labels and custom styles. See the [fixture](../examples/manuscript.tex) for syntax.

Every compiled figure is audited at 24 fps in both themes and at each slider step. A failed figure carries diagnostics in the gallery and manifest. Other figures still run. Check the exit code, per-figure `status` and source references before using the result. A snapshot preserves the measured drawing and formulas. The original macros, loops and live controls remain in the source and tape. For a trusted fixture, `npm run check:manuscript` compares formula multisets and numerical anchors and compiles both directions with `pdflatex -no-shell-escape`.

## Import one picture

```sh
npm run compile
node scripts/lyranim.mjs from-tikz examples/projection.tex -o /tmp/projection.json
node scripts/lyranim.mjs audit /tmp/projection.json --both-themes
```

`fromTikz(source, { duration: 5 })` returns a seekable tape. By default numeric base coordinates get draggable handles and dependent geometry recomputes in the original view. Set `draggable: false` (`--static`) to bake geometry without handles. Set `animate: false` (`--still`) to suppress the staggered ink sequence. A line like `% @slider x 0 3 0.1 1` supplies a live scalar. The portable v6 parser remains a separate API with its own pixel and time conventions.

`compileTikz(source)` returns the primitive items, origin, scale and named coordinates. Coordinates in a picture are in mathematical units, y up. The origin and item geometry are screen pixels, y down. Override `origin` and `scale` to fix the mapping. A unitless distance means a centimetre in the input coordinate system. The fitted illustration uses semantic colours and screen weights. Source ranges are zero-based UTF-16 offsets with an exclusive end. Loop expansion retains the original statement range even when substituting names of different lengths.

The bounded reader covers these constructs.

- [TikZ coordinates and calc](https://tikz.dev/tikz-coordinates) including polar, relative `+` and `++`, orthogonal elbows, vector sums, distance, rotation and perpendicular projection. Angles in TikZ are degrees. PGF expressions support parentheses, arithmetic, powers, trigonometry, radicals, logarithms and exponentials. A postfix `r` converts radians to degrees.
- Picture, scope and local path transformations, `every path`, `every node`, local named styles, multi-variable `\foreach` lists and numeric ranges, names and intersections, polygonal paths, cubic controls, bends, circles, ellipses, rectangles, arcs and TeX nodes. Line segments and circles intersect analytically. The separate `pathIntersections` API also accepts infinite `Line` and one-sided `Ray` inputs. Curved paths use their tessellated segments. Brace, zigzag, snake and coil decorations follow arc length.
- [Commutative diagrams](https://tikz.dev/tikz-cd/getting-started) in [chase.tex](../examples/chase.tex) use direction strings or explicit cell indices, quoted labels, dashed, bent or S-shaped connecting arrows. `snake` is a shortcut for the connecting map. The player measures node boxes to dock the arrows. Stealth, latex, mapsto, hook and two-head tips shrink to fit short shafts.
- A single scientific axis in [bell.tex](../examples/bell.tex) accepts `\addplot` expressions and coordinate lists with marks. Specify axis limits for poles and extrema. Expression curves use adaptive subdivision in screen coordinates. When omitted, limits are estimated from data and a coarse scan.

This is a data compiler for one picture, grid or axis per input. Arbitrary TeX commands, external tables, general macro expansion and library loading are outside the grammar. It rejects unknown drawing commands. Some options such as legend layout and low-level TeX hooks have no screen equivalent. Review the imported result when porting package-specific styles. Use the [projection example](../examples/projection.tex) to test a live construction.

## Olympiad manuscripts and 3D frames

`upgrade-tex` records the innermost problem, solution, theorem or box around each figure as `context`. It keeps the environment, printed name, occurrence number, title, `\label` and, for a tcolorbox, whether the figure is below `\tcblower`. It recognises `tcolorbox` and the usual theorem-like names. It also recognises environments declared with `\newtcolorbox` (including a mandatory title argument), `\newtcbtheorem` (title and `prefix:label`), `\newtheorem`, `\declaretheorem` and `\newenvironment`. A figure without a caption or `% @title` takes its title from that context, for example `Problem: IMO 2023/2`.

The compiler reads these additions:

- `(barycentric cs:A=1,B=2,C=3)`, `(intersection of A--B and C--D)` and `(intersection cs:first line={(A)--(B)},second line={(C)--(D)})`. Calc chains nest, for example `($($(A)!.5!(B)$)!(C)!90:(B)$)`.
- Three-component coordinates `(x,y,z)`. TikZ's default z vector is (−3.85 mm, −3.85 mm). `\tdplotsetmaincoords{θ}{φ}` with the `tdplot_main_coords` style uses tikz-3dplot's display rotation: x ↦ (cos φ, −cos θ sin φ), y ↦ (sin φ, cos θ cos φ), z ↦ (0, sin θ). `\tdplotsetrotatedcoords{α}{β}{γ}` multiplies it by the z-y-z Euler matrix, and `\tdplotsetrotatedcoordsorigin` sets the origin for `tdplot_rotated_coords`. Circles and arcs with dimensionless radii lie in the frame's xy plane, as in TikZ. The camera may be set in the document body before the picture, and the manuscript extractor carries the latest setting into the figure. tikz-3dplot is orthographic, so imported pictures are orthographic. Use a `mesh` model camera for perspective views.
- `decoration={brace,mirror,raise=4pt}` for under and over braces.
- `quotes` labels on `to` and `edge`: `to["$a$"]`, `'` or `swap`, `pos=`, `near start` and `near end`. Labels sit on the left of the direction of travel, as with TikZ's default `auto`.

Options on `\coordinate[...]` behave like node options, as PGF applies them. The `at` point is read in the enclosing frame. Shifts are then applied in unscaled canvas units, so `xshift=1cm` is one centimetre even inside `scale=1.5`. A named `shift`, including the tikz-3dplot rotated origin, is absolute. Rotations and `x=`, `y=` and `z=` vectors in those options do not move the point. Put a frame style on a scope or a path, as in `\path[tdplot_rotated_coords] (1,1,0) coordinate (P);`.

`npm run check:tikz-v22` runs the corpus in `tests/tikz-v22`: 35 olympiad, 3D and manuscript pictures. For every fixture it:

- compares the named points listed in `% @points` with `\pgfpointanchor` from pdfLaTeX, allowing 0.03 mm,
- audits the live tape in Chromium in both themes, requiring no label overlap, clipping or KaTeX failure and WCAG AA contrast,
- exports the final frame in both themes, compiles each export with pdfLaTeX and re-imports it with the same formulas.

The measured PGF coordinates are stored in `tests/tikz-v22/native.json`, kept apart from the compiler's model, so `npm test` checks them without TeX. Use `-- --update` after adding a fixture.

The constructive helpers in `lyranim/geometry` cover `olympiadTriangle` (G, O, H, I, N and the symmedian point K with the three circles), `symmedianPoint`, `radicalCenter`, `circleInversion` for points, circles and lines, `cyclicPolygon`, `projectToCircle`, `power` and `dragVertex`. `dragVertex` keeps a dragged vertex on its circle in cyclic order, or rejects a move that would make the polygon degenerate or non-convex. `olympiadLabels` places point labels away from the centroid of the configuration, clear of each other, of every point marker and of the supplied ink. All of them are listed in `lyranim/capabilities` under `geometryModes`.

## Reuse a construction in another coordinate system

Names refer to positions in the picture. Inside a transformed scope, the compiler converts them back to the local axes for arithmetic, distances, angles, projections and elbows. The drawing transform then applies once. For example, this places two labels in order along the diameter even when the axis is reflected. Drag the gold point `P` across the diameter. The green dashed segment should stay perpendicular as its foot `H` follows the line.

![Before and after moving P across the diameter, shown on light and dark paper](diameter.png)

Paste this into Studio's TikZ pane, or compile the [standalone example](../examples/diameter.tex) with pdfLaTeX. The LaTeX version loads the `calc` and `intersections` libraries.

```tex
\begin{tikzpicture}
  \begin{scope}[shift={(1,-2)},rotate=30,xscale=-1]
    \coordinate (P) at (1,1);
    \coordinate (A) at (-3,0);
    \coordinate (B) at (3,0);
    \coordinate (H) at ($(A)!(P)!(B)$);
    \draw[name path=diameter] (A) -- (B);
    \draw[name path=rim] (0,0) circle (2);
    \path[name intersections={of=rim and diameter,sort by=diameter,by={U,V}}];
    \draw[teal,thick,dashed] (P) -- (H);
    \node[above left] at (P) {$P$};
    \node[teal,below right] at (H) {$H$};
    \node[above] at ($(U)!-3mm!(V)$) {$u$};
    \node[below] at ($(V)!-3mm!(U)$) {$v$};
  \end{scope}
\end{tikzpicture}
```

Use `sort by` when assigning names to several intersections. Without it PGF does not guarantee an order. A line follows its written direction, even with a reverse arrowhead. A circle starts on its local positive x axis. A stretched or skewed circle uses the tessellated ellipse. A `name path` belongs to its scope or loop iteration. Use `name path global` to keep it for the rest of the picture.

For bends between coordinates, `bend left` and `bend right` use angles relative to the chord. `out` and `in` set absolute directions in the current axes. The default control length is 0.3915 times the chord, scaled by `looseness` or the separate `out looseness` and `in looseness` values. Each `edge` leaves the current pen position unchanged. A `node` or `coordinate` with `pos` uses the segment parameter. On an elbow, `pos=.5` is the corner. On a cubic it is the Bézier midpoint, which may differ from the pen position halfway through a constant-speed draw.

The [native comparison](../scripts/check-tikz-coordinates.mjs) checks 93 named points in nine fixed pictures against the PGF coordinates extracted by pdfLaTeX. It allows 0.03 mm of input-space difference in these fixtures. PGF uses fixed-point dimensions and intersects approximate circles. The compiler uses floating point. The tolerance is specific to these examples and does not bound errors for arbitrary near-tangent intersections.

## Docking and moving endpoints

A named math node reserves its measured rectangle. An arrow between two draggable coordinates reserves both handle radii. Ordinary triangle sides still reach their vertices. In the lower-level API, give the items IDs and use a path with `dock: { from: "A", to: "B", pad: 8 }`. The path must already connect the two anchors. A generated TikZ model recomputes those anchors after dragging.

`dockPath` clips each end at the first exit from its pad, starting at that end. A grazing contact that returns inside does not count. For a Bézier the calculation isolates the roots of a cubic on each rectangle edge or of a degree-six squared distance on a circular rim. When the two pads cover the entire connection the result has an empty point array. The shaft grows again when the anchors separate. The calculation does not reroute interior parts of the path around other obstacles. Check the audit for those crossings.

The arrow tip follows the original length clock all the way to that docking point. The round shaft ends inside the head. For a head of length *L* the cut lies on a circle of radius 0.70 *L* around the tip. This keeps the point sharp even when the line is thick. A short span reduces the head length and, if necessary, the shaft width. The [arrow tests](../tests/arrows.test.mjs) exercise a double-headed cubic at 600 positions and compare the live paths with SVG and reimported TikZ.

## Freeze one scene for publication

```sh
node scripts/lyranim.mjs export examples/chase.tex -o chase.svg --time 5
node scripts/lyranim.mjs to-tikz examples/first.json --ms 2700 --theme warm-monograph -o terms.tex
pdflatex -no-shell-escape -halt-on-error terms.tex
```

`toTikzTex(scene, timestampMs, options)` returns a standalone document, defaulting to the last frame. Supply `{theme, state, notes, background}` to freeze a live player's state or omit the paper with `background: false`. Only this timestamp and CLI `--ms` take milliseconds. CLI `--time` and the animation API use seconds.

The measured CLI path uses Playwright Chromium. In a web page with Lyranim and KaTeX styles loaded, use `await toTikzTexMeasured(scene, ms)` or `await toSVG(scene, ms)` to wait for fonts. The SVG includes paths, an HTML math layer and embedded KaTeX fonts from readable stylesheets. Open it in a browser with SVG foreignObject support. Serve styles from the same origin or inline them for a portable result.

The TikZ picture uses three quarters of a big point per CSS pixel. It retains cubic controls, partial strokes, arrows, camera position, sampled RGB fields and font sizes. At rest a formula remains one editable math node. During a match the browser places measured tokens and fraction rules separately. A growing cancellation stroke uses the measured position, length and angle of the mark on screen. A complete stroke becomes an editable `\cancel{...}` in the scene’s coral ink. TeX fonts, accents, complex radicals and TeX line breaking can differ from browser typography. Glows are display effects. Reimporting the picture reads the frozen vector geometry, color definitions and PGF field stops. It does not reconstruct the original cues, clipping masks or drag dependencies.

In Node without a DOM the synchronous API and CLI `--portable` estimate label and connection metrics. For an in-progress formula or strike they select the nearer complete expression or mark. Prefer measured export for evolving formulas and precise docking. Review foreign TeX sources before compiling them. The CLI only **writes** source. The separate repository check `node scripts/check-tex.mjs` runs pdfLaTeX with shell escape disabled on the project's own gallery and examples.
