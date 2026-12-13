# Lyranim Studio

```sh
npx lyranim studio
npx lyranim studio examples/projection.tex --port 4477 --no-open
```

Use Node 22.13 or newer and a current Chromium browser. Open the printed loopback URL. The terminal stays attached until you press Control-C. The folder button reads one local file. Studio keeps independent drafts in the three tabs until the page closes. Click the save icon or press Command-S or Control-S to download the source before leaving. Studio never writes over the file you opened.

## Write and inspect

- Paste a [supported TikZ picture](TIKZ.md) or a v1 or v6 JSON tape for a live preview. The initial preview shows the final frame. Syntax errors leave the last valid frame in place for that draft.
- TypeScript accepts the generator DSL through the preloaded `L` namespace. Return a tape or use `export default`. Use erasable type annotations. Imports, JSX, top-level await, enums and Node APIs are unavailable. Run or Command/Control-Enter opts the current draft into live preview. Switching drafts ends the session.
- Click a rendered label or curve to select its statement. Dragging a text selection still works. Click in a statement to outline its visible item. JSON maps to its containing item or legacy block. Each instance of a TikZ loop maps to the original statement in the loop body, including nested loops and draggable coordinates. TypeScript primitives map to their constructor calls. A match switches the source span at its cue. Custom helpers can provide an explicit `sourceSpan: {start,end}` using zero-based UTF-16 offsets with an exclusive end. Arbitrary object literals in a custom program may lack positions.
- Choose **API** or press Command-K or Control-K to look up signatures in your installed version. Select a name such as `L.TransformMatchingTex` first to search for it. Enter a referenced type such as `Options` in full to see its fields. “Internal” identifies a helper type or declaration local to the package. Search works offline and leaves the draft and playback time alone.
- Drag the pane divider or focus it and use the arrow keys. Inside the editor, Tab inserts two spaces. Shift-Tab leaves the editor.

```ts
const n: number = 50
const eq = L.tex("x^2-1=0", [480, 270], { size: n })
return L.scene("Factorization", function* () {
  yield L.Write(eq)
  yield L.TransformMatchingTex(eq, "(x-1)(x+1)=0", { duration: 2, pathArc: 1 })
  yield L.wait(1)
})
```

The server only strips types, using Node's built-in transformer. Some Node versions log an experimental API notice the first time it runs. The user-initiated preview runs in a worker inside an opaque-origin sandbox. A separate content policy blocks network access. The worker is terminated if an edit exceeds three seconds. Large allocations can still exhaust browser resources. Review unfamiliar programs before selecting Run. Tapes and TikZ are parsed as data.

## Read the timeline

The transport advances by 1/60 second using comma and period outside the editor and form controls. Use Space to play or pause, select a rate, drag the playhead or click a diamond for a cue boundary. The graph displays the maximum absolute derivative of normalized cue progress, including easing. The readout accounts for playback rate. Two simultaneous movements with the same timing have the same progress speed even when their travels differ in pixels.

The FPS display samples browser animation frames. Every 220 ms during changes, the badge checks the active frame for overlaps, clipping, broken math and text contrast. Hover for details. Run `lyranim audit tape.json --both-themes --fps 24 --all-sliders` to sample beyond the current frame.

## Export

HTML includes the interactive scene and selected time. SVG and TeX capture the current camera, theme and live values. JSON downloads the declarative v1 tape with the selected theme. A temporary drag is viewer state. Change base coordinates in the source to persist it in a JSON tape.

## Edit latency

After **Run**, Studio keeps one type-erased TypeScript program. When edits change only the contents of ordinary single- or double-quoted strings, Studio can reuse its type erasure and substitute the new literals. It checks that the original literal stream survived type erasure and that the intervening code, delimiters and comments still agree. A template, regular expression, block comment, erased string type, structural change or source longer than 100,000 UTF-16 code units sends the program back through Node. The sandbox runs the updated program on each change. The optimization never caches a rendered tape.

Run `npm run benchmark:studio` from the checkout for the latency check. Each scenario gets ten warm-up edits and 100 measured changes to actual geometry or equations. TikZ and JSON get one run each. TypeScript gets one run that changes a formula and a second that changes the font size in code 110 times, requiring all 110 loopback requests. Time runs from the input event through font-ready player mount and a forced geometry read. It excludes initial page and worker startup, browser scan-out and the separate HUD sample. The gate is p95 below 25 ms per scenario on these fixtures. Complex proofs or large field grids can take longer.
