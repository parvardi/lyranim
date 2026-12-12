# Visual review of the 24 studies

[Download all keyframes, contact sheets, tapes and telemetry](https://github.com/parvardi/lyranim/releases/download/v1.0.0/lyranim-renders-1.0.0.zip). Run `npm run render:gallery` to reproduce them in `gallery/renders`. Each folder has four 1920 × 1080 PNGs, produced at device scale 2 with a 960 × 540 logical viewport. The 2 × 2 contact sheets show 15%, 45%, 75% and 100% in reading order.

![Four views of the spherical octant and its right angles](../docs/sphere.png)

## Inspection history

Each pass included opening and visually reviewing all 24 rendered contact sheets. The counts below are flags across the 96 images in that pass. The separate CLI audit visits additional times and controls.

| Pass | Label boxes | Overlap | Clipping | Broken math | Low text contrast |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1 | 873 | 62 | 9 | 0 | 0 |
| 2 | 948 | 9 | 0 | 0 | 0 |
| 3 | 962 | 0 | 0 | 0 | 0 |
| 4 | 970 | 0 | 0 | 0 | 0 |

### 1 · Measure the type and establish the composition

The integral tick labels had boxes about 54 px tall for 17 px type. Default display margins were influencing placement. In 03 the pole labels near y = 512 fell outside the frame. In 07 and 10 the scalar fields read as coarse squares. Several captions were only half written at 45%. In 24 the second factor crossed the plus sign and the underbrace had too little room.

Removed display margins inside the player, raised the main equations, adjusted caption size and moved the text handoff earlier. Reworked the fields using row gradients and gave the light contour a dark backing. Bound accent points to the geometry, eased the grid motion and adjusted the disk pentagon for right angles. Separated the products by colour and gave the duplicate a higher arc and more travel time.

### 2 · Place the mathematics

The remaining nine flags came from 12. Labels for the small Ford circles floated into neighbouring strokes while the larger circles had empty interiors. In 13 the nine-point centre needed an explicit label. The network drawings needed more separation between faint edges, inactive rings and the pulsing frontier. The dependency arrow in 24 took too long to reach the second line.

Centred the fractions 1/2, 1/3 and 2/3 inside their own circles at `(p/q, 1/(2q²))`. Corrected angle markings, added N, rebalanced graph strokes, reduced the arrow detour and arranged for headers to be readable by 15%. Added moving spherical angle marks.

### 3 · Inspect meaning even with clean boxes

The spherical octant in 16 was nearly edge-on. Its projected angles could be mistaken for planar angles. In 11 the phasor chain lacked a visible connection to the critical strip. The cancellation in 24 faded too far, and a glowing tip could appear before the stroke began.

Changed the sphere orbit and split arcs at the actual horizon. Drew all three angle sectors in the tangent directions. Added a moving height indicator and the reference zero near 14.134725 in the strip. The animated chain illustrates a finite alternating sum. It does not establish a zero. Kept cancelled terms at 64% opacity, delayed pen tips until the path started and kept selectable math nodes stable during playback.

### 4 · Check stability under replay

Reviewed the 24 revised sheets, including the newly visible octant, the three separate branches of 03, the filled fields, the Ford fractions and the split and cancellation in 24. The denser time sweep uncovered an intermittent stale text node when the squaring grid changed path count. Indexed text independently from path objects and added a forward and reverse slider regression test. Re-rendered after the cache fix and the KaTeX update. SHA-256 comparisons matched all 24 reviewed contact sheets.

## Release gates

`npm run audit` checked 716 states. `npm run audit -- --both-themes` checked 1,432 states across obsidian-cinema and warm-monograph. Both runs reported zero failing scenes, overlaps, clipped elements, broken KaTeX nodes, low-contrast labels and browser errors. Minimum measured text contrast was 5.64 to 1 in the default run and 5.15 to 1 across both themes. The largest tape was 23,733 bytes by default and 23,739 with an explicit theme. The gate rejects 45,000 bytes or more.

The audit measures DOM boxes in logical coordinates, includes displaced math in equation bounds, tests label pairs and stroke segments with width, checks clipping, and reports KaTeX errors. Intentional path crossings are part of the drawings. Text contrast uses WCAG AA ratios of 4.5 for normal text and 3 for large text, with sampled underlying fills and explicit token colour and cancellation opacity. The checks cover authored colours at sampled positions. They are not a pixel-by-pixel analysis of glow or transient fades, an accessibility certification of the whole application, or a proof for every possible drag or continuous time.

## Measurements by study

Each row sums label boxes over four frames. Gzip sizes use the compact JSON of the default tape.

| ID | Study | Gzip bytes | Label boxes |
| --- | --- | ---: | ---: |
| 01 | From secant to tangent | 3393 | 34 |
| 02 | A sum becomes an integral | 1371 | 54 |
| 03 | Two poles, three branches | 2476 | 42 |
| 04 | A line meets a cubic | 2544 | 40 |
| 05 | The five-petal rose | 5839 | 58 |
| 06 | Spiralling to equilibrium | 11510 | 34 |
| 07 | Contours of a dipole | 9162 | 34 |
| 08 | Squaring the complex plane | 2031 | 34 |
| 09 | Turning the plane inside out | 2059 | 34 |
| 10 | Phase around a zero | 22215 | 34 |
| 11 | The rotating Dirichlet sum | 2091 | 42 |
| 12 | Neighbours in the Farey sequence | 23733 | 69 |
| 13 | The nine-point circle | 734 | 59 |
| 14 | Inversion in a circle | 8026 | 42 |
| 15 | Reflections in the disk | 10209 | 34 |
| 16 | A triangle with three right angles | 16000 | 34 |
| 17 | The area multiplier | 933 | 34 |
| 18 | Breadth-first search | 1162 | 34 |
| 19 | Finding a maximum flow | 1089 | 62 |
| 20 | Six points force a triangle | 955 | 34 |
| 21 | A saddle at the origin | 812 | 34 |
| 22 | Winding around a torus | 809 | 34 |
| 23 | The simple cubic lattice | 819 | 34 |
| 24 | The distributive law | 751 | 26 |
