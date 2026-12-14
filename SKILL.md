---
name: lyranim
description: Author, inspect and extend seekable Lyranim v2 mathematical animations in the v1 tape format from equations, Lean 4 proofs, scientific data or Lyran.AI v6 chapters.
---

# Author a mathematical lesson

Use this workflow in Codex, Claude Code, Gemini or a human editing session. The deliverable is a replayable tape plus its source, verification results and any unsolved limitations.

## Start with the claim

Write the single sentence the reader should be able to defend after the scene. Identify the variable the reader can change and the quantity that should remain invariant. Pick two numeric anchors and one edge case before drawing. Keep all provenance in the authoring file and put the relevant subset in `metadata`.

### From Lean 4

1. Record the repository, immutable revision, source path, theorem, imports, exact UTF-8 source hash and inclusive line range. Use the project's pinned toolchain to check the original source if available. Record the command and result. Label unchecked snippets as illustrative.
2. Read the hypotheses, goal and proof state after each meaningful tactic. Group bookkeeping steps without losing their source range. Give each block a stable ID, `lines: {start,end}` and a matching provenance entry. For an entire file, check for missing and duplicate line intervals.
3. Make the mathematical operation visible. In `mul_add`, the same factor goes to two products. In a rewrite, move the unchanged terms and distinguish the replacement. Preserve side conditions such as positivity or nonzero denominators. Do not infer a theorem from the drawing.
4. Keep conventions stable across blocks. For v6 source material use `fromLyranV6` and preserve the original continuity, proof spans, anchors and cues. Do not send a v1 tape to a v6-only endpoint.

### From a scientific dataset

1. Check provenance, units, sampling interval, precision, missing values, uncertainty and licence. Record the input hash and transformations. Include a compact table or immutable source reference.
2. Separate observations, fitted models and illustrative extrapolation with distinct labelled marks. Break paths at missing data. Specify which units a slider changes. Show uncertainty when available.
3. Map data to the frame with `Axes`. Use `log` only for positive values. Recompute two plotted coordinates manually and test `axes.inverse(axes.point(p))`. Check extrema, singularities and sign changes against source data.
4. For ODEs compare steps `h` and `h/2` at the same physical time. For implicit curves bound the residual at returned points. For integration distinguish sampled bounds from certified extrema.

See [examples/lesson.mjs](examples/lesson.mjs) for a two-block source and synthetic-data example. Run `node examples/lesson.mjs > /tmp/lesson.json` after compilation.

## Build the tape

For a visual starting point, use [Web Studio](https://parvardi.github.io/lyranim/) and its [guide](docs/WEB_STUDIO.md). For a manuscript, run `lyranim upgrade-tex article.tex` from an installed project with Playwright. Inspect every status in `article-lyranim/manifest.json` and keep the original source for unsupported macros. In a notebook use the [Python builder](python/README.md). Manim imports are AST data only. Do not run imported programs.

To match narration, place `yield cue("expand")` before the relevant animation or add `% @cue(expand) 1.5` in TikZ. Align that marker with a WebVTT cue or an explicit word offset. Test reverse seeking and a click on each cue. Share only public material. A permalink contains the editable scene and current view.

Use the [TypeScript API](docs/API.md) for computation. Prefer [JSON](examples/first.json) for a small authored transition. Start from a 960 × 540 frame. Coordinates increase right and down. Use seconds and radians. Put derivations in separate blocks if a single equation needs to shrink below readable size.

```ts
import { scene, tex, Write, TransformMatchingTex, wait } from "lyranim"
const tape = scene("Multiply both terms", function* () {
  const x = tex("x(y+z)", [480, 260], { size: 58, color: "cyan" })
  yield Write(x)
  yield TransformMatchingTex(x, "xy+xz", { duration: 2.4, trail: true })
  yield wait(1.5)
})
```

- Keep one object reference per moving object. Start with unmarked LaTeX for automatic subtree matching. Use `{{term}}` for manual groups or explicit `\htmlId{uniqueKey}{term}` for a stable anchor. Use `String.raw` in TypeScript or double backslashes in JSON. Keep formula text selectable. Render a whole expression in one KaTeX node.
- Use semantic colours. Start with 32–60 px for hero math, 18–24 px for captions and 2–4 px strokes. Use glow on moving tips and active foci. Mark a secondary path with dashes or weight so colour is never the only cue.
- Use `label(P,"A",{prefer:"auto",normal:sub(P,centroid)})` at a vertex. For an existing label use `prefer:"avoid"` to keep the anchor unless crowded. Add room near the edge. Avoid placing labels on top of paths or arrows. Keep missing endpoints and breaks visible.
- Use `ValueTracker` and `alwaysRedraw` to bake a portable derived track. Use `model` when the mathematics must recompute continuously. Include a slider with matching name and valid range. Keep complex geometry in the math layer and quantize only screen output.
- Keep effects deterministic under backward seek. Hold the key conclusion long enough to read. In classroom mode strokes use `blockId` and local points. A focused cinema camera does not rebase those points.

## Verify and iterate

From this repository run `npm ci`, `npx playwright install chromium` and `npm run compile`. For a single tape run the following.

```sh
node scripts/lyranim.mjs audit /tmp/lesson.json --both-themes --fps 24 --all-sliders
node scripts/lyranim.mjs worksheet /tmp/lesson.json -o /tmp/lesson.pdf
```

Use [Studio](docs/STUDIO.md) for live editing and source inspection, or the gallery JSON editor for manual replay. Inspect the actual player at 15%, 45%, 75% and 100%, every action handoff and known collision risk. Drag each handle, reset each slider, select a term and seek backwards. For gallery additions run `npm run render:gallery`, open each `gallery/renders/NN/contact.png` and review `motion.png` at 10%, 30%, 50%, 70%, 90% and 100% in both themes. Inspect the individual 1920 × 1080 frames where needed.

Fix reported overlaps by moving the anchor, adjusting the exterior normal, reserving whitespace, shortening a caption or splitting the block. Verify math syntax with the same macros used for replay. Recheck the 45,000-byte gzip limit. A clean sampled audit cannot guarantee all continuous states. Report exact test counts, sampled states and any untested cases.

## Extend the engine

Add a pure constructor with a test against an independent mathematical identity. Prefer existing primitives. For a live model extend the discriminated `Model` union, validation and `expandModel`. For a new primitive update bounds, rendering, serialization, seeking, selection and worksheet export together. Keep v1 compatibility and test the bridge read-only. Run the contributor checks before publishing.

