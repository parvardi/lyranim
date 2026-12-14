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
