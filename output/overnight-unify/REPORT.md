# Overnight unify: verification report

Branch `worktree-unify-tikz-v22` (base `ff517e8`, v2.1.1). Run 2026-12-13 23:37 – 2026-12-14 ~01:15 MST on macOS (Darwin 25.6), Node 22.23.5, pdfTeX 3.141592653-2.6-1.40.26 (TeX Live 2024), Playwright 1.63 Chromium. The machine's load average was 40+ from other sessions, so wall-clock times are inflated.

Boundaries kept:
- No tags were pushed and nothing was published.
- No edits under `python/**`, `examples/notebooks/**`, `docs/cookbook/**` or `.github/workflows/release-pypi.yml`.
- `~/dev/lyran-ai` was only read.
- No dev server was started. The browser checks use Playwright request interception, with at most 2 concurrent browser sessions.

## Commits

| Commit | Wave |
| --- | --- |
| `3ef9d77` | 1: `lyranim/capabilities` manifest and completeness tests |
| `389efed` | 2: `verify:downstream` and the `lyranim_published` release dispatch |
| `38c2259` | 3: olympiad TikZ v2.2, manuscript context and constructive geometry |
| `094ff34` | 3 (security follow-up): linear manuscript context and camera scans |
| Wave 4 commit | 4: `tests/tikz-v22` corpus, native gate, coordinate-option semantics, this report |

## Final verification summary

| Check | Result |
| --- | --- |
| `npm test` (`--test-concurrency=2`) | **1382 / 1382 passed** (baseline 1329; +53 new tests) |
| `npm run build` | passed |
| `npm run audit -- --both-themes` | 36 scenes × 2 themes, 2820 checks, 0 failed, 0 overlaps / clipped / broken / contrast, min contrast 5.15, peak gzip 26 220 B |
| `npm run render:gallery` | 36 scenes, 648 frames, 0 overlaps / clipped / broken / contrast, 0 errors. Sheet 13–15 inspected. |
| `npm run check:manuscript` | 6 documents and 32 round-trip formulas verified with pdfLaTeX |
| `node scripts/check-tikz-coordinates.mjs` (existing) | 9 pictures, 93 points, max 0.00267 cm vs PGF |
| **`npm run check:tikz-v22`** | **35 fixtures, 170 named points vs PGF, max error 0.00170 cm (tolerance 0.003 cm). 2208 browser audit checks in both themes, 0 overlaps / clipped / broken / contrast failures, min contrast 6.74 (WCAG AA ≥ 4.5). 70 `toTikzTexMeasured` exports (2 themes × 35) compiled by pdfLaTeX and re-imported with identical formulas.** |
| `npm run check:package` | clean offline install, strict consumer types (including `lyranim/capabilities` and `capabilities.json`), CLI, Studio, audit, manuscript, exports passed |
| `npm pack --dry-run` | **185 128 bytes** (< 195 000; baseline 172.8 kB), 60 files, unpacked 503.8 kB |
| Dependencies | `{"katex":"0.19.1"}` only |
| `npm run pack:verified` | passed (180 962 B at Wave 2; the capability files are now required) |
| **`npm run verify:downstream`** | **ok: Lyran.AI `tsc --noEmit` plus 11 test files (10 Lyran.AI lyranim suites and the candidate contract), 0 regressions, 0 pre-existing failures, Lyran.AI install unchanged.** Candidate 185 128 B; published 2.1.1. |
| `git diff --check` | clean |

Not run: `npm run test:python` (another worktree owns `python/**`), `check:web`, `review:site`, `benchmark:web` and `worksheets`. None of the waves touched the site, Python or worksheets.

## Wave 1: capability manifest

- `src/capabilities/index.ts` exports a typed `LYRANIM_CAPABILITIES` and `capabilityExports()`. The schema carries `schemaVersion: 1`, `engineVersion` (injected from `package.json` at build time), `permalinkCodecVersion: 1` with the codec description, `primitives`, `proofWidgets`, `scienceWidgets`, `geometryModes`, `tikzSupport` (commands, operations, libraries, coordinate systems, styles, macros, directives and manuscript environments), `narrationFeatures`, `utilities`, `linterRules`, `studioTemplates` and `mcpToolSchemas` (7 JSON-Schema input fragments).
- `dist/capabilities.json` and a dependency-free `dist/capabilities/manifest.js` hold identical JSON text. npm's file order puts them next to each other, so the second copy compresses to almost nothing. Exports: `./capabilities`, `./capabilities.json`.
- Completeness (`tests/capabilities.test.mjs`, 10 tests):
  - every runtime export of every public subpath appears in exactly one entry, with no stale names,
  - every tape item kind, effect kind and model type parsed from `src/tape.ts` and `src/models.ts` is linked,
  - constructors cannot be filed as utilities,
  - linter rules mirror `scripts/audit.mjs`,
  - templates mirror the showcase and `site/catalogue.ts`,
  - MCP schemas validate real calls,
  - the permalink codec inflates as declared,
  - every claimed TikZ feature compiles,
  - the release workflow step is gated and non-blocking.
- The catalogue itself is written by hand in source. The completeness tests derive the sets above from the compiled modules and the TypeScript sources, so a new export or kind cannot be added without an entry.

## Wave 2: downstream verifier and dispatch

- `scripts/verify-downstream.mjs` works as follows:
  1. Packs the candidate into an OS temp directory.
  2. Copies the Lyran.AI sources into a temp harness and links `portable-tapes`, `drizzle`, `audit` and every dependency except `lyranim` read only.
  3. Extracts the candidate as `node_modules/lyranim`.
  4. Runs the type check, every Lyran.AI test that imports `lyranim`, and a generated contract test: manifest, export identity, the v6 adapter and the permalink codec on 12 portable tapes.
  5. Re-runs any failing step against the published package to classify it as a regression or pre-existing.

  Links into Lyran.AI are removed with `unlink`. The Lyran.AI install is fingerprinted before and after the run.
- `.github/workflows/release-npm.yml`: after `npm publish … --provenance`, a step gated on `LYRAN_AI_DISPATCH_TOKEN` (checked through a step output, because secrets cannot be used in `if:`) POSTs `repository_dispatch` `{event_type: "lyranim_published", client_payload: {version, tag, capabilitiesSchemaVersion}}` to `parvardi/lyran-ai`. The step is `continue-on-error` with a 2-minute timeout, and it reads the schema version from the published archive. The step has not been exercised in CI. Lyran.AI needs a `repository_dispatch` workflow to act on it.

## Wave 3: olympiad TikZ and constructive geometry

- Manuscripts: each figure gets a `context` naming its problem, solution, theorem or tcolorbox (environment, display name, index, title, `\label`, upper/lower part of `\tcblower`). It reads `\newtcolorbox`, `\newtcbtheorem`, `\newtheorem`, `\declaretheorem` and `\newenvironment`. The latest tikz-3dplot camera from the body is carried into the figure. A security review found two quadratic scans, which were fixed (`094ff34`). An adversarial test with 60 000 containers and 400 figures runs in about 7.5 s under load.
- TikZ:
  - `(x,y,z)` coordinates and `tdplot_main_coords`. The formulas were checked against the installed `tikz-3dplot.sty` and against PGF output.
  - The rotated frame with origin (z-y-z Euler).
  - xy-plane circles and arcs.
  - `barycentric cs`, `intersection of`, `intersection cs`.
  - Brace `raise`/`mirror`, and `quotes` on `to`/`edge`.
- Geometry: `olympiadTriangle`, `symmedianPoint`, `radicalCenter`, `circleInversion`, `cyclicPolygon`, `projectToCircle`, `power`, `dragVertex` (cyclic / convex invariants) and `olympiadLabels`. They are registered under `geometryModes` and as the `lyranim_olympiad_triangle` MCP schema.

## Wave 4: corpus and native gate

- `tests/tikz-v22/` has 35 fixtures. Topics: altitudes, circumcentre, nine-point circle, incircle, excircle, symmedian, medians, Euler line, radical axis, secant, tangents, inversion, Simson line, angle marks, cyclic quadrilateral, braces, H reflection, nested calc, pentagram, quoted sides, arc midpoint, polar chord, cube, tetrahedron, sphere, axes, pyramid, rotated frame, xy arc, default z, tangency triangle, common chord, two tcolorbox manuscripts and coordinate options.
- `tests/tikz-v22/native.json` stores the PGF-measured coordinates (`\pgfpointanchor`, rounded to 1e-6 cm) separately from the model. `tests/tikz-v22.test.mjs` (36 tests) checks every fixture against them without TeX, plus a two-theme export and re-import.
- Engine change from the native evidence: options on `\coordinate[...]` now behave like PGF node options. Shifts apply in unscaled canvas units, a named shift is absolute, and rotation and x/y/z vectors do not move the point. The old behaviour scaled `xshift` and applied frame styles to `at`. Fixture 35 records the measured PGF behaviour.
- Visual review: contact sheets of all 70 final frames were inspected (`output/overnight-unify/tikz-v22/sheet-*.png`, ignored by git). One fixture error was found and fixed: the arc midpoint took the first intersection, `C` itself. PGF agreed with the compiler, so the error was in the construction, not the engine.

## Known limits

- tikz-3dplot is orthographic, and so are imported 3D pictures. Perspective views remain available through the `mesh` model camera, not through TikZ import.
- PGF intersects Bézier-approximated circles, so circle intersections differ from the analytic values by up to 0.0017 cm in this corpus. The 0.003 cm tolerance applies to these fixtures only.
- `dragVertex` and `olympiadLabels` are library APIs. The built-in `tikz` and `triangle` live models do not yet call them during drags.
- `olympiadLabels` reuses the discrete `solve` placer. Zero overlap was verified on well-shaped random triangles whose centres are at least 24 px apart and inside the frame. Coincident centres, for example in an equilateral triangle, can still collide, and `collisions` reports them.
- The `lyranim_published` dispatch is untested in CI. Without the secret it is skipped.
