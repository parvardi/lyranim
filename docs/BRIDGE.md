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

## Read-only integration check

With an existing working `../lyran-ai` checkout and Playwright Chromium, run `npm run bridge` from Lyranim. This optional command [classifies every JSON file](../scripts/portable-files.mjs) under `portable-tapes/` by content and checks every catalogue reference against a chapter in the same directory. It uses the original `lib/vector-tape.ts` parser and `lib/tikz-svg.ts` compiler and renders each raw chapter in Chromium. The sibling's `components/cinema/ScrollPlayer.tsx` informed the fixed-width and local-coordinate conventions. The test imports no application UI.

The [bridge test](../scripts/bridge.mjs) compares source, continuity, cues and strokes by value. For each diagram it checks path and label counts, label math, label and path timings, effective stroke widths, dashes, opacity, fill and arrow presence, and geometry bounds against the native compiler. It repeats the comparison across the stepped slider values, then visits every block in the player to check width, overflow, overlap, clipping, math and diagram rendering. The suite also seeks to the start, midpoint and end of every cue in both directions. It compares caption text, math and highlighted terms with the authored timeline, checks connector endpoints against the rendered terms within 0.05 CSS px, and compares SVG length with the expected partial stroke length within 0.002 px per input point for coordinate rounding. Returning to each time must reproduce label boxes to 0.001 px, stroke and arrow paths, highlights and caption text. The check compares SHA-256 digests of every JSON file and the hosting configuration before and after. No sibling data is written to the release.

### Endpoint regression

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

