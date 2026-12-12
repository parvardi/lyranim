# Lyran.AI v6 compatibility

The [adapter](../src/adapters/lyran-ai-v6.ts) consumes the portable v6 vector chapter. It can run independently of the Lyran.AI application. No files from the sibling checkout are needed at runtime.

```ts
import "katex/dist/katex.min.css"
import "lyranim/style.css"
import { player, adaptTape } from "lyranim"

const input = await fetch("/chapter.json").then(r => r.json())
const tape = adaptTape(input)
const lesson = player(document.querySelector<HTMLElement>("#lesson")!, tape, {
  mode: "classroom"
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

## Read-only integration check

From a Lyranim checkout next to a working `../lyran-ai`, install the dependencies of both checkouts and Playwright Chromium, then run `npm run bridge`. This optional command reads `portable-tapes/**/[0-9]*.json`, uses the original `lib/vector-tape.ts` parser and `lib/tikz-svg.ts` compiler and renders each raw chapter in Chromium. The sibling's `components/cinema/ScrollPlayer.tsx` informed the fixed-width and local-coordinate conventions. The test imports no application UI.

The [bridge test](../scripts/bridge.mjs) compares source, continuity, cues and strokes by value. For each diagram it checks path and label counts, label math, label and path timings, effective stroke widths, dashes, opacity, fill and arrow presence, and geometry bounds against the native compiler. It repeats the comparison across the stepped slider values, then visits every block in the player to check width, overflow, overlap, clipping, math and diagram rendering. It checks the hosting configuration's SHA-256 before and after. No sibling data is written to the release.

| Release run | Count |
| --- | ---: |
| Chapters | 44 |
| Blocks | 481 |
| Diagrams | 123 |
| Primitives at defaults | 1,231 |
| Additional stepped slider states | 90 |
| Cues | 1,321 |
| Strokes | 193 |
| Reported issues | 0 |

The result covers the portable corpus available for this release. It does not promise pixel identity to the original React player, support for every TeX package or compatibility with a different tape version.

