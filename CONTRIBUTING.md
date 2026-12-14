# Contributing to Lyranim

Use Node 22.13+, Python 3.9+ and the Chromium revision installed by the locked Playwright.

```sh
npm ci
npx playwright install chromium
npm run dev
```

Keep one mathematical idea per change. Include an executable example and the failure it fixes. Explain the convention for signs, units, handedness and degenerate input. Preserve v1 JSON playback when adding fields. Add an explicit version adapter if an existing meaning must change.

## Choose the right layer

1. Put pure calculations in the relevant subject folder. A math module must load in Node without a DOM. Prefer analytic invariants, known solutions and error estimates in tests.
2. Use primitives and generator effects for a one-off scene. Add a typed model only for a reusable live construction. Implement validation, expansion, seeking, slider handling and export together.
3. Keep browser work in `src/player` or `src/tex`. Use scoped DOM references, safe text insertion and bounded KaTeX expansion. Every added rendering primitive needs a collision representation.
4. Keep gallery, Python and Playwright code outside the browser package entry point. Keep the dependency surface small. Include licensing information for third-party assets.

## Review a change

```sh
npm run format
npm run build
npm test
npm run test:python
npm run check:manuscript
npm run check:tikz-v22
npm run verify:downstream
npm run check:web
npm run review:site -- local
npm run benchmark:web
npm run audit -- --both-themes
npm run render:gallery
npm run worksheets
git diff --check
```

The public Studio is under `site/`. Use `npm run dev:site` for editing and `npm run build:site` for a static build. Run the web checks on a production build. They exercise both `/` and `/lyranim/`. `check:manuscript` compiles the reviewed example with pdfLaTeX. Keep the [2.1 inspection log](gallery/VISUAL_AUDIT_V2_1.md) current and review the PNGs under `output/v2.1/visual/`. See the [release guide](docs/RELEASE.md) for the clean checkout and packaging gates.

For visual changes inspect the actual four frames and contact sheet for each affected scene. Review intermediate times around poles, crossings and handoffs. Look for moving labels, clipping, unreadable fractions, abrupt cuts, low contrast and misleading interpolation. Include a small before/after image or a reproducible tape with the pull request. Keep generated masters under ignored `gallery/renders/`. Update `gallery/VISUAL_AUDIT.md` when changing release evidence.

Use `npm run benchmark` after changing projection, DOM measurement or placement. For end-to-end checks start `npm run dev -- --port 5194 --strictPort` and run `npm run check:dev` in a second terminal. Override the test URL with `LYRANIM_URL`. After a production build, `npm run check:dev -- --built` serves the static files briefly under a nested URL and checks the same interactions. Run `npm run check:dev -- --offline` to open the single HTML file from disk, test all 36 studies and the sandbox with browser networking disabled, and check for resource requests. Bridge contributors with a sibling checkout should also run `npm run bridge`. A clean open-source checkout can run all standard tests independently.

`npm run check:package` tests a clean, offline installation of the tarball. It type checks the TypeScript, TSX and JavaScript examples in the README, skill and guides as separate modules. Keep imports and setup in each example. The two Studio examples get the editor’s `L` namespace and a function body. The test never executes code from Markdown.

Submit a focused pull request explaining behavior, tests and known numerical limits. Keep credentials, private proofs and unpublished datasets out of examples, logs, screenshots and generated tapes.

