# Overnight report: PyPI distribution and Manim translator

Worktree `worktree-pypi-and-manim`, based on `ff517e8` (v2.1.1). The work touched only `python/**`, `examples/notebooks/**`, `docs/cookbook/**` and `.github/workflows/release-pypi.yml`. Nothing was pushed or published.

## Outcome

| Wave | Result |
| --- | --- |
| 1. Typed SDK | `lyranim` 2.1.1 for Python is pure, has no dependencies, ships `py.typed`, and its wheel is 95 KB. It covers models (spherical, hyperbolic, mesh/3D occlusion, ODE/RK45, crystal, matrix, Dirichlet phasors, conformal, sums, Fourier, draggable triangle, walk, TikZ), sliders and keyframed redraws, ports of `ProofGoalCard`, `CalcChainBoard`, `CaseSplitTree` and `lean_anchor`, `narrate` with `@cue` and WebVTT export, `#scene=` permalinks, standalone HTML/TikZ/`.lyranim.ts` exports, notebook MIME bundles and an offline port of `parseTape`. |
| 2. Manim translator | A bounded AST interpreter, with line- and column-numbered diagnostics, stable codes and hints. `python3 -m lyranim convert-manim` writes `.json`, `.lyranim.ts`, `.html` and `.tex` and prints a Studio link. |
| 3. Notebooks and cookbook | 20 executed notebooks, an 8-page cookbook (including Quarto and Marimo examples) and a builder script. |
| 4. Release | `release-pypi.yml` (Trusted Publishing via OIDC, opt-in) and a local packaging audit. |

## Checks that ran

All runs were local on macOS. The counts are from the final tree.

| Check | Result |
| --- | --- |
| `python3 -m unittest` (what `npm run test:python` runs) on Python 3.9.6, 3.11 and 3.13.3 | 295 tests, 0 failures, 0 skips on each |
| `pytest -q` (3.13) | 295 passed |
| Wheel installed with `--no-deps` into clean venvs (3.9 and 3.13), full suite run from a copy of the repo **without** `python/lyranim` so that only the wheel can be imported | 295 OK on each. `lyranim-py --version` works |
| sdist installed into a clean 3.13 venv | builds, imports and translates `examples/distribute.py` |
| `python -m build` (build 1.6.1) and `twine check --strict` (twine 7.0.0) | both archives PASSED. The wheel is `py3-none-any`, with no binaries, `.pyc` or tests. The sdist has 31 members (tests pruned by `MANIFEST.in`) |
| `mypy lyranim` (default settings) | no issues in 16 files |
| TypeScript oracle: `src/` bundled with esbuild into a scratch directory, nothing written to the repo | see the next table |
| Real browser (Chromium via Playwright, pages served on `127.0.0.1:3102`, hosted autoloader) | notebooks 05 (contour shift), 08 (goal card) and 17 (crystal with hidden-edge dashes) render. The only console error was a missing `favicon.ico`. The screenshot of 05 showed σ overlapping a formula, which was fixed |

Results from the TypeScript oracle:

| Comparison | Result |
| --- | --- |
| `parseTape` vs `validate_tape` | 304/304 verdicts agree in the first sweep. The frozen fixture (161 tapes, 45 valid) is pinned in `tests/test_parity.py` |
| `ProofGoalCard` (two option sets), `CalcChainBoard`, `CaseSplitTree` (cubic edges), `leanAnchor` (CRLF and astral characters) | equal, except the `highlight` field (see the limits) |
| `parseWebVTT` | identical words and cues |
| Lorenz RK45, t = 0..10 | same 511 accepted and 12 rejected steps; states agree to about 1e-14 |
| `decodeScene` on a Python-encoded `#scene=` link | decodes to the same tape |
| All 20 notebook tapes and all translator example tapes | accepted by `parseTape` |

`python/tools/ts_parity.py` regenerates the fixture from `src/` and reproduces the committed file byte for byte.

## Checks that did not run

- `npm test`, `npm run build`, `npm run audit -- --both-themes` and `npm run render:gallery` were **not run**. This worktree has no `node_modules`, `src/**` and root `package.json` belong to another worktree, and no TypeScript or rendering code changed. The npm side consumes the Python package through two contracts, which are covered by Python tests:
  - `dist/manim.py`: `python3 -I _manim.py < scene.py` reads stdin and writes JSON. On errors it exits with code 1 and writes the diagnostics to stderr.
  - `scripts/check-web.mjs`: uses `Scene.html` / `from_manim`, whose signatures are unchanged.

  Run the npm checks before merging.
- The release workflow has not run on GitHub.

## Security fixes during the night

An automated reviewer flagged five issues and all five were fixed, each in its own commit:

1. **TikZ export used a denylist.** `\write18` slipped past a word boundary, and `\csname` / `\def` were not covered. Exported math now must use control words on an allowlist.
2. **`\begin{filecontents}` could write files when the document is compiled.** Environment names are now on an allowlist.
3. **The translator's resource caps were incomplete.** Builtin outputs now count against the step budget. The fixes also bound format widths, `num_decimal_places`, `Arc` sampling and the number of grid lines, restrict `sum` to numbers, and drop `%` formatting.
4. **Caps were checked after the allocation.** `str()`, comparisons and `sorted` now refuse nested data before doing any work.

The issues are covered by `tests/test_security.py` (35 tests).

## Bugs that the notebooks and browser exposed (fixed)

- **Version-dependent orbits:** Python 3.12+ `sum()` of floats is compensated, so RK45 orbits differed by Python version (and Lorenz amplifies the difference). Tape numerics now accumulate left to right (`lyranim._num.total`) and are bit-identical on 3.9–3.13.
- **Zero-width paths:** `Scene.path` rejected `width=0`, which the schema allows for fill-only shapes.
- **Translator `Transform` across kinds:** it dropped the source item, a re-shown object lost its first appearance, and chained `TransformMatchingTex` added a spurious move. A camera zoom on an `always_redraw` mobject used its creation-time position.
- **Notebook 05 layout:** the σ label overlapped a formula.

## Known limits (documented in the README and cookbook)

- **Proof highlights:** Python has no KaTeX, so proof `match` effects omit `highlight` term ids unless `highlight_ids` is passed. The rewrite still animates, but the changed terms are not emphasized.
- **Python TikZ export:** it renders primitives only. Models become `%` comments, and labels are not nudged by the layout solver. The npm `to-tikz` exporter is complete and measured.
- **Translator approximations:**
  - Text extents are estimated from glyph counts (about ±20%), which affects `next_to`, `arrange` and `W-collision`.
  - Color and size animations, and `FadeIn` as a fade, are reported rather than reproduced.
  - `Arrow` ignores Manim's default `buff=0.25` unless `buff=` is passed explicitly. This kept the pre-existing test `test_geometry`.
  - `ThreeDScene`, updaters, submobject indexing and `random` are diagnosed with alternatives.
- **Types:** `mypy --check-untyped-defs` still reports 16 errors inside unannotated function bodies, mostly in `_manim.py`.
- **Notebook size:** `examples/notebooks` totals about 1.8 MB, because notebook HTML stores each tape inside an escaped `srcdoc`. The largest notebook is the logistic cobweb, at 383 KB.

## Follow-ups for a maintainer

1. **Pin the publish action.** Replace `pypa/gh-action-pypi-publish@release/v1` with a full commit SHA, as the other actions in the repo are pinned. The overnight session could not look the SHA up.
2. **Set up the trusted publisher on PyPI.** Configure project `lyranim`, owner `parvardi`, repository `lyranim`, workflow `release-pypi.yml`, environment `pypi`. Then create the `pypi` environment in GitHub and set the repository variable `PYPI_TRUSTED_PUBLISH=true`. Until then, tags build and test but do not publish.
3. **Run the npm checks.** Run `npm test`, `npm run build`, `npm run audit -- --both-themes` and the optional `npm run render:gallery` after merging with the other worktree.
4. **Keep versions in step.** The workflow requires the tag, `python/pyproject.toml` and `package.json` versions to match.

## Commits

```
49ecba1 python: typed SDK with builder parity for v2.1.1
5f39f87 python: allowlist TeX control words in the TikZ exporter
eb7d5dd python: allowlist environments after \begin/\end in TikZ export
4d89837 python: AST translator for Manim Community scenes, CLI
0e36316 python: bound allocations in the Manim reader
0417bdd python: refuse deep work on nested data in the Manim reader
00b70b7 python: version-stable numerics, fill-only paths, rounded keyframes
ce892ba examples: 20 executed notebooks and a Python cookbook
(this commit) release: PyPI trusted publishing workflow, packaging audit, report
```
