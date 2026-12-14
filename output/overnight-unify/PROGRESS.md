# Overnight unify — progress

Branch `worktree-unify-tikz-v22`, started 2026-12-13 23:37 MST. No tags pushed, nothing published, no edits under `python/**`, `examples/notebooks/**`, `docs/cookbook/**` or `.github/workflows/release-pypi.yml`. `~/dev/lyran-ai` is only read.

## Wave 1 — `lyranim/capabilities` manifest ✅

- `src/capabilities/index.ts`: typed `LYRANIM_CAPABILITIES` (`schemaVersion: 1`, `engineVersion`, `permalinkCodecVersion: 1`, primitives, proof widgets, science widgets, geometry modes, TikZ support, narration, utilities, linter rules, Studio templates, MCP tool schemas) and `capabilityExports()`.
- `scripts/compile.mjs` writes `dist/capabilities.json` and a dependency-free `dist/capabilities/manifest.js` with the same JSON text. The engine version is injected from `package.json` with an esbuild define. npm orders the two files next to each other, so the duplicate compresses away.
- `package.json`: exports `./capabilities` and `./capabilities.json`. `katex` is still the only dependency.
- `tests/capabilities.test.mjs` (9 tests): every export of every public subpath is in exactly one entry. Every tape item, effect and model kind parsed from the source is linked. Constructors cannot be filed as utilities. Linter rules match `scripts/audit.mjs`, templates match the showcase and `site/catalogue.ts`, MCP schemas are well formed and validate real calls, the permalink codec inflates as declared, and every claimed TikZ feature compiles.
- `scripts/check-package.mjs` type-checks and imports both subpaths from the clean install.
- `docs/CAPABILITIES.md` (its sample is type-checked by `check:package`).

Checks run (Wave 1):
- `npm test` with `--test-concurrency=2`: 1329/1329 passed
- `npm run build`: passed
- `npm run audit -- --both-themes`: 36 scenes × 2 themes, 2820 checks, 0 failed, 0 overlaps/clipped/broken/contrast, min contrast 5.15
- `npm run check:package`: passed, tarball 180 949 bytes (baseline 172.8 kB, budget 195 000)
- `git diff --check`: clean

## Wave 2 — downstream verifier and release dispatch ✅

- `scripts/verify-downstream.mjs` (`npm run verify:downstream`):
  - Compiles and packs the candidate into an OS temp directory. Copies the Lyran.AI sources into a temp harness and links `portable-tapes`, `drizzle`, `audit` and every dependency except `lyranim` read only. Extracts the candidate as `node_modules/lyranim`.
  - Runs the Lyran.AI type check, all 10 Lyran.AI tests that import `lyranim`, and a generated candidate contract test: capability manifest, identity of every catalogued export, v6 adapter and the permalink codec on 12 portable tapes.
  - Re-runs any failing step against the published package to classify it as a regression or pre-existing.
  - Source links are removed with `unlink`. The installed package in Lyran.AI is fingerprinted before and after, and a change fails the run.
- `.github/workflows/release-npm.yml`: after `npm publish --provenance`, a gated step (`LYRAN_AI_DISPATCH_TOKEN` non-empty, checked through a step output because secrets cannot be used in `if:`) sends `repository_dispatch` `lyranim_published` with `{version, tag, capabilitiesSchemaVersion}` to `parvardi/lyran-ai`. It is `continue-on-error`, has a 2-minute timeout and reads the schema version from the published tarball.
- `scripts/pack-verified.mjs` requires the capability files and checks the manifest version.
- A static test checks the workflow order, gate, non-blocking flag, payload and that secrets appear only in `env:` mappings.
- `docs/RELEASE.md` documents both.

Checks run (Wave 2):
- `npm run verify:downstream`: ok, 0 regressions, 0 pre-existing. Typecheck plus 11 test files passed (10 Lyran.AI plus the candidate contract), and the Lyran.AI install is unchanged.
- `npm run pack:verified` (to scratch): 180 962 bytes, 60 files, katex only
- `npm test` with `--test-concurrency=2`: 1330/1330 passed

## Wave 3 — olympiad TikZ and constructive geometry ✅

- `extractFigures` / `upgrade-tex`: a `context` field holds the innermost problem/solution/theorem/tcolorbox (environment, display name, index, title, `\label`, `upper`/`lower` part of `\tcblower`). It reads `\newtcolorbox` (with mandatory title arguments), `\newtcbtheorem` (title and `prefix:label`), `\newtheorem`, `\declaretheorem` and `\newenvironment`. A figure with no caption takes its title from the context. The latest tikz-3dplot camera set in the body is carried into the figure. `upgrade-tex` writes the context to the manifest and the tape metadata.
- TikZ compiler:
  - `(x,y,z)` coordinates with TikZ's default z vector.
  - `\tdplotsetmaincoords` / `tdplot_main_coords`, with formulas taken from the installed `tikz-3dplot.sty`, and `\tdplotsetrotatedcoords` / `\tdplotsetrotatedcoordsorigin` / `tdplot_rotated_coords` (z-y-z Euler).
  - Circles and arcs lie in the frame's xy plane, as in TikZ.
  - `barycentric cs`, `intersection of`, `intersection cs`.
  - Brace `raise` with `mirror` (underbraces).
  - `quotes` labels on `to`/`edge` (auto side, `'`/`swap`, `pos`, `near start/end`, edge-level placement keys).
- `src/geometry/olympiad.ts`: `olympiadTriangle`, `symmedianPoint`, `radicalCenter`, `circleInversion` (point/circle/line), `cyclicPolygon`, `projectToCircle`, `power`, `dragVertex` (`cyclic`: stays on the circle in cyclic order; `convex`: rejects degenerate or reflex moves) and `olympiadLabels` (built on the existing `solve`, with markers as barriers). `incenter`, `orthocenter`, `ninePointCircle` and `radicalAxis` already existed and are catalogued.
- Capabilities: the `euclidean:olympiad` geometry mode, the `tikz-3dplot` library, the three tdplot commands, `coordinateSystems`, `styles`, manuscript environments and an `lyranim_olympiad_triangle` MCP schema. Each claim has a compile fixture.
- `tests/olympiad.test.mjs` (15 tests):
  - tdplot formulas at 5 cameras, the θ=90° side view, ellipse-in-plane and Euler frames.
  - Nested calc chains, line/circle intersections, braces and quotes.
  - 200 random triangles (Euler line, nine points, symmedian distance ratios, incentre).
  - Inversion involution and line→circle.
  - 600 random cyclic drags (concyclic, ordered, oriented) and convex rejection.
  - Zero label overlaps across admissible random configurations.
  - Manuscript context.
- `docs/TIKZ.md` documents all of the above.

Checks run (Wave 3):
- `npm test` with `--test-concurrency=2`: 1345/1345 passed
- `npm run build`: passed
- `npm run audit -- --both-themes`: 2820 checks, 0 failed, min contrast 5.15
- `npm run check:manuscript`: 6 documents and 32 round-trip formulas verified with pdfLaTeX
- Package: 184 985 bytes (budget 195 000)

## Wave 4 — pdfLaTeX round trips and the visual gate ✅

- `tests/tikz-v22/`: 35 olympiad, 3D and manuscript fixtures. Each has a `% @title` and a `% @points` list. `native.json` holds the PGF-measured coordinates.
- `scripts/check-tikz-v22.mjs` (`npm run check:tikz-v22`) checks each fixture in four ways:
  - native coordinates against pdfLaTeX (`\pgfpointanchor`, 0.003 cm),
  - a two-theme Chromium audit (overlaps, clipping, KaTeX, WCAG AA),
  - final-frame screenshots for review,
  - `toTikzTexMeasured` in both themes, compiled with pdfLaTeX and re-imported.
- `tests/tikz-v22.test.mjs` (36 tests) repeats the native comparison and the export round trip without TeX.
- Engine fix from native evidence: `\coordinate[...]` options behave like PGF node options (unscaled shifts, absolute named shifts, no frame change for `at`).
- CONTRIBUTING lists `check:tikz-v22` and `verify:downstream`. `docs/TIKZ.md` documents the gate and the semantics.

Checks run (Wave 4, final):
- `npm test` with `--test-concurrency=2`: 1382/1382 passed
- `npm run check:tikz-v22`: 35 fixtures, 170 points (max 0.0017 cm), 2208 audit checks, 0 overlaps, min contrast 6.74, 70 pdfLaTeX exports
- `npm run build`, `npm run audit -- --both-themes` (2820 checks, 0 failed), `npm run check:manuscript`, `npm run render:gallery` (648 frames, 0 issues), `check-tikz-coordinates` (93 points)
- `npm run check:package`: 185 128 bytes, katex only
- `npm run verify:downstream`: ok, 0 regressions

The full summary is in `REPORT.md`.
