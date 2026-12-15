# Lyran.AI v6 compatibility

The [adapter](../src/adapters/lyran-ai-v6.ts) consumes the portable v6 vector chapter. It can run independently of the Lyran.AI application. No files from the sibling checkout are needed at runtime.

```ts
import "katex/dist/katex.min.css"
import "lyranim/style.css"
import { player, adaptTape } from "lyranim"

const input = await fetch("/chapter.json").then(r => r.json())
const tape = adaptTape(input)
const lesson = player(document.querySelector<HTMLElement>("#lesson")!, tape, {
  mode: "classroom",
  captions: true
})
await lesson.ready
```

You can also pass the raw chapter to `player`. Use `fromLyranV6` to require v6 or paste the JSON into the gallery editor. Classroom is the native fit for chapters that contain tall blocks. The bridge operates in one direction.

## Mapping

| v6 | v1 |
| --- | --- |
| `viewport.width` | Fixed 960 CSS pixels |
| `durationMs` and `reveal_block.tStartMs` | Duration and block start in seconds |
| `timeline` | Ordered `cues`, retaining original millisecond times, term IDs, subtitle and audio metadata |
| `blocks` | Same ID, title, height and lines, with original content in a `legacy` item |
| `strokes` | Same local points, widths, colours and block IDs |
| `source` | Original source URL |
| Other chapter fields | `metadata`, including continuity, anchors, grounding and Lean references when present |

The diagram reader handles the portable catalogue's `\draw`, `\fill`, `\filldraw` and `\node` syntax, including polylines, rectangles, circles, portable style tokens, `@beat` timing and numeric `@slider` expressions. Unsupported commands throw. The bridge does not execute arbitrary TikZ or retrieve narration from private storage. It preserves narration references for a host application. KaTeX and the label solver can change text metrics and placement.

Captions use the last active captioned cue in timeline order. A short math subtitle can interrupt a longer narration and return to it on completion. Narration in v6 supports inline `$...$` math. Text outside those spans remains literal. Highlight and caption intervals are half-open. For example, a cue from 1001 to 2002 ms is active at `player.seek(1.001)` and finished at `player.seek(2.002)`. A zero-duration stroke appears in full at the boundary.

## Named colors on light and dark paper

A chapter supplies one set of named colors in `continuity.colors`. The adapter keeps that palette in the tape and `portableTikz` returns its original paint. The player and TikZ exporter use a separate rendering palette for each theme. They compare each swatch against the paper in ordinary vision and in the deuteranopia and protanopia simulations. They mix in the theme's ink in sixteenth steps until all three ratios reach 4.5 to 1. They use the result for every occurrence of that name, so a label can still identify its corresponding curve. Literal hex colors in the drawing and authored annotation strokes stay unchanged. Translucency and colored backgrounds can affect contrast. The auditor checks the result.

![The original pale colors of a sample vector sum on cream paper, the corrected print palette and the same sum on dark paper](palette.png)

In this independent example the minimum text contrast rose from 1.635 to 4.800 on light paper. The two dark-theme captures matched pixel for pixel at a minimum contrast of 8.456. The [regression tests](../tests/portable-paint.test.mjs) also cover a dark swatch on dark paper, changing themes twice, measured and unmeasured TeX output and a deliberately low-contrast literal.

## Read-only integration check

With an existing working `../lyran-ai` checkout and Playwright Chromium, run `npm run bridge` from Lyranim. This optional command [classifies every JSON file](../scripts/portable-files.mjs) under `portable-tapes/` by content and checks every catalogue reference against a chapter in the same directory. It uses the original `lib/vector-tape.ts` parser and `lib/tikz-svg.ts` compiler and renders each raw chapter in Chromium. The sibling's `components/cinema/ScrollPlayer.tsx` informed the fixed-width and local-coordinate conventions. The test imports no application UI.

The [bridge test](../scripts/bridge.mjs) compares source, continuity, cues and strokes by value. For each diagram it checks path and label counts, label math, label and path timings, effective stroke widths, dashes, opacity, fill and arrow presence, and geometry bounds against the native compiler. It repeats the comparison across the stepped slider values, then visits every block in the player to check width, overflow, overlap, clipping, math and diagram rendering. The suite also seeks to the start, midpoint and end of every cue in both directions. It compares caption text, math and highlighted terms with the authored timeline, checks connector endpoints against the rendered terms within 0.05 CSS px, and compares SVG length with the expected partial stroke length within 0.002 px per input point for coordinate rounding. Returning to each time must reproduce label boxes to 0.001 px, stroke and arrow paths, highlights and caption text. The check compares SHA-256 digests of every JSON file and the hosting configuration before and after. No sibling data is written to the release.

### 2.1 compatibility run

The 2.1 run checked 3,032 chapters with 55,037 blocks and 88,509 cues. All 181,321 forward and 181,321 reverse samples passed, including 16,478 frames with docked endpoints. The 90 slider states also passed. The source inventory included 160 catalogues and 157 compiler traces. A trace must have the expected fields and match the associated module, version and digest. Every input contributes to the before and after hash check.

The classroom keeps the referenced source block alive when a continuity link spans many blocks. Long titles wrap above formulas and reserve space for the summary controls. Cue starts are compared in seconds without a second rounding step. For narration, `legacyWords` translates a cue’s word offsets to absolute seconds for the [sync controller](WEB_STUDIO.md#cue-synced-narration).

### 2.0 endpoint regression

The connector starts 7 px below its source and its visible point is 7 px above the target. After the round-cap change, the earlier test compared the shaft end with the intended point and reported 962 discrepancies. The exposed tip and the end of the shaft are now separate. For a full 9 px head the latter belongs 6.3 px behind the tip.

The check reads the first path's endpoints and the filled triangle's actual SVG bounds. It compares both term positions, all three triangle vertices, the shaft inset, width and colour, and tests whether the shaft end is inside the head. It retains the original 0.05 CSS px tolerance. The same 962 arrow frames passed on the rerun. In a separate two-block fixture, moving the tip, shaft or origin by 0.06 px failed the corresponding check. A width of 2.1 px instead of 2 px and a missing fill each failed as well.

| Release run | Count |
| --- | ---: |
| Catalogues | 3 |
| Chapters | 44 |
| Blocks | 481 |
| Diagrams | 123 |
| Primitives at defaults | 1,231 |
| Additional stepped slider states | 90 |
| Cues | 1,321 |
| Dependency arrows | 210 |
| Arrow frames including reverse seeks | 962 |
| Highlights | 314 |
| Math subtitles | 195 |
| Strokes | 193 |
| Distinct cue instants per direction | 3,097 |
| Reported issues | 0 |

The result covers the portable corpus available for this release. It does not promise pixel identity to the original React player, support for every TeX package or compatibility with a different tape version.


### Check both distributable players

When the optional corpus is available, run the following after compiling and packing. The first argument chooses the installed Playwright engine. The next two arguments are optional and specify the directory containing the npm tarball and the path to a trusted copy of the global script.

```sh
node scripts/check-bridge-embed.mjs chromium output/v2/release dist/lyranim-embed.global.js
node scripts/check-bridge-embed.mjs firefox
node scripts/check-bridge-embed.mjs webkit
```

The [distribution check](../scripts/check-bridge-embed.mjs) installs the package from disk in a temporary project with npm offline. It imports all three public spellings of the v6 adapter and passes the raw chapter to the standalone script as an in-memory Blob URL. External requests are blocked. The check reads the JSON files again at the end to confirm their digests. It writes no chapter content to disk.

Each raw chapter goes through both themes. After the players agree on the complete adapted tape, the check compares forward and reverse snapshots of the boxes, arrows, block-local ink, highlighted terms and captions. It also measures every end-of-block layout and slider step. This covers 88 loads, 6,194 instants in each direction and 180 stepped values per browser.

The first light-theme run flagged low contrast 97 times across nine chapters. Nineteen diagram labels used named swatches intended for dark paper. The rendering palette above resolves this without changing the raw chapters. A separate Firefox comparison found that 178 arrow paths differed between forward and reverse seeks. The greatest coordinate difference was 0.00006104 CSS px. Measuring a block before and after scrolling had changed the last digits of a vertical coordinate. The player now rounds both docking heights to the same 0.001 px precision as the arrowhead. The test still requires identical path strings.

The release artifacts passed in Chromium 153.0.8010.12, Firefox 155.0 and WebKit 26.6. Together they completed 264 chapter loads, 37,164 forward and reverse cue snapshots and 540 slider steps. There were no reverse differences, overlaps, clipped elements, broken math, contrast failures or external requests. This is an additional check of classroom mode in the standalone script. The native compiler comparison above remains separate.
