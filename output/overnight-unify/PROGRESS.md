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
