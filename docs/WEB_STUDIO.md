# Web Studio

[Open the editor](https://parvardi.github.io/lyranim/) · [Choose a study](https://parvardi.github.io/lyranim/#showcase) · [Try the embeds](https://parvardi.github.io/lyranim/embed.html) · [Inspect a manuscript](https://parvardi.github.io/lyranim/manuscript/)

## A first experiment

The orange point on the cubic is the last point in de Casteljau’s construction. Drag a gold vertex to change the control polygon. Scrub `t` through 0, 0.5 and 1. At each step the green segment joins the two interpolated points on the violet polygon. The highlighted point divides that segment in the same ratio. At the endpoints it coincides with the corresponding endpoint of the cubic.

Drag across part of the equation to select its mathematics. With **Inspect** on, click a handle, stroke or label to find its source. Click inside the editor statement for the reverse direction. The source and preview panes share a draggable divider on large screens. The preview comes first on phones.

Select the scene title to switch instantly or search the 36 studies by domain in **Showcase**. Choose **Classroom Scroll** to play the whole sequence on a continuous board. Each study keeps its own 960 × 540 coordinate system. The narrow-screen viewer fits the outer window and offers **100%** for native scale and panning. Scroll to detach. **↓ Back to live explanation** follows the active block again. Your own imported or edited scene plays as its own lesson.

| Control | Action |
| --- | --- |
| Space outside controls | Toggle playback |
| Comma or period | Step backward or forward by 1/60 s |
| ⌘/Ctrl + K | Search the bundled declarations |
| ⌘/Ctrl + S | Save the active source |
| ⌘/Ctrl + Enter | Run the current TypeScript draft |
| Reset beside a parameter | Resume that parameter’s authored motion |
| Reset scene | Restore initial geometry and playhead |
| Sun or moon | Switch between `warm-monograph` and `obsidian-cinema` |

## Three editable representations

**TikZ** opens with the [source of the Bézier construction](../site/hero.tex). A line such as `% @slider t 0 1 0.01 0.32` defines a scalar. Use `\t` in calculations. For gallery studies the first TikZ view freezes the measured frame. Editing it starts an independent diagram. [Read the supported subset](TIKZ.md).

**DSL** contains editable, declarative JSON. It accepts a `LyranimTapeV1` or portable v6 chapter. Durations, block starts and effects in v1 are seconds. Angles in v1 camera and arc APIs are radians.

**TypeScript** provides the `L` namespace. Choose the distributive law from the scene switcher for a compact generator, or edit a study’s generated tape. Press **Run** once to opt into automatic updates for that draft. A sandboxed, opaque-origin iframe runs a worker with a three-second execution limit. Imports, network access and access to the parent DOM are unavailable. Review code before running it. A shared draft is always inert on load.

The editor retains separate drafts per tab for the current study. Save before switching studies or reloading. An invalid edit leaves the last valid frame available. The timing is measured through synchronous layout of the changed preview. The FPS counter samples browser animation frames. The badge audits the current frame, including text bounds, clipping, contrast and invalid mathematics. Check a whole animation with `lyranim audit lesson.json --both-themes --fps 24 --all-sliders`.

## Links and portable files

**Share** copies a URL whose `#scene=` fragment holds UTF-8 JSON compressed with zlib deflate and encoded as unpadded base64url. It carries the current tape, local playback position, speed, theme, mode, interactive geometry, notes and matching source draft. In the shared classroom the link addresses the active study. Recipients start paused and can edit immediately. The fragment is readable by anyone with the link. Do not include private notes, source or data. The decoder limits inflated JSON to 8 MiB. Browsers and messengers can impose shorter URL limits. Send the standalone file for large scenes.

```ts
import { decodeScene, encodeScene, fromTikz } from "lyranim"

const tape = fromTikz(String.raw`\begin{tikzpicture}
  \node at (0,0) {$x^2+y^2=1$};
\end{tikzpicture}`)
const hash = await encodeScene(tape, { time: 2, theme: "warm-monograph" })
const restored = await decodeScene(hash)
console.log(restored.tape.title, restored.time)
```

| Export | Contents |
| --- | --- |
| Copy `<lyranim-player>` HTML | A script URL, inline tape and starting view, including draggable state and notes |
| Standalone HTML | Interactive player, data, fonts and rendering code in a single offline file |
| TeX | Measured TikZ snapshot with the current parameters and view |
| SVG | A vector snapshot with KaTeX in HTML foreign objects. Use a browser to preserve selection. |
| JSON tape | The underlying editable animation and current theme. Use HTML or Share for transient drag and playback state. |

## Cue-synced narration

[Play four notes and click the transcript](https://parvardi.github.io/lyranim/embed.html#narration) or read the [WebVTT track](../site/public/octave.vtt). Use `yield cue("expand")` in a generator, `.cue("expand")` in Python, or `% @cue(expand) 1.5` in TikZ. Without an explicit time, a TikZ cue follows the next drawable statement. Supply increasing, unique cue names starting with a letter and containing letters, digits, hyphens or underscores.

The following example expects `#stage`, `#transcript` and an audio element with ID `voice`. Supply your own recording. The chosen example places the word “Expand” at 1.8 seconds of media and 1.5 seconds of animation.

```ts
import "katex/dist/katex.min.css"
import "lyranim/style.css"
import { scene, tex, Write, wait, cue, TransformMatchingTex, player, syncNarration, wordOffsets } from "lyranim"

const tape = scene("Expand", function* () {
  const expression = tex("a(b+c)", [480, 250])
  yield cue("start")
  yield Write(expression, { duration: 1 })
  yield wait(0.5)
  yield cue("expand")
  yield TransformMatchingTex(expression, "ab+ac", { duration: 1.5 })
  yield wait(1)
})
const p = player(document.querySelector<HTMLElement>("#stage")!, tape)
await p.ready
const words = [
  ...wordOffsets("Find the factor", [0, 0.45, 0.8], 1.5, "start"),
  ...wordOffsets("Expand both products", [1.8, 2.45, 2.9], 3.5, "expand")
]
const control = syncNarration(p, words, {
  audio: document.querySelector<HTMLAudioElement>("#voice")!,
  transcript: document.querySelector<HTMLElement>("#transcript")!
})
control.seekCue("expand")
```

Alternatively pass the text of this WebVTT file as the second argument to `syncNarration`.

```vtt
WEBVTT

@cue(start)
00:00.000 --> 00:01.500
Find <00:00.450>the <00:00.800>factor

@cue(expand)
00:01.800 --> 00:03.500
Expand <00:02.450>both <00:02.900>products
```

Give one absolute offset in seconds per whitespace-delimited word. `parseWebVTT` divides unmarked intervals evenly and honors inline timestamps. Named anchors must advance together in scene and media time. The map interpolates linearly between them and the two endpoints. The controller rejects overlaps, malformed times and missing cue references. Use `duration` to specify the media length when metadata is unavailable. Omitting `audio` uses the scene clock. A v6 adapter can call `legacyWords(cue)` to convert local millisecond offsets at the boundary.

Transcript buttons use `aria-current="true"` on the active word. Style that attribute in the host page. Use `control.seekWord(0)` to seek programmatically, `control.activeWord` to read the active index and `control.destroy()` to remove listeners. The player keeps ordinary DOM math selectable throughout.

## Run or host a copy

Use Node 22.13+, npm, Python 3.9+ and the checkout's version of Chromium.

```sh
npm ci
npx playwright install chromium
npm run dev:site
```

`npm run build:site` produces `site/dist/` with relative asset URLs. Serve this directory over HTTP at `/` or at a nested base such as `/lyranim/`. The public site has no application server or write API. The single-file HTML exports and the [archived 2.1 gallery](https://github.com/parvardi/lyranim/releases/download/v2.1.0/lyranim-gallery-2.1.0.html) work directly from disk.

```sh
npm run build
npm run check:web
npm run benchmark:web
npm run review:site -- local
LYRANIM_SITE=https://parvardi.github.io/lyranim/ npm run check:web
```

The local check exercises both bases. The deployed check uses the live site and its own assets. The [2.3 audit log](../gallery/VISUAL_AUDIT_V2_3.md) and the [archived 2.1 audit log](../gallery/VISUAL_AUDIT_V2_1.md) document the screenshot matrices for their respective builds. See the [release guide](RELEASE.md) for CI, Pages and package verification.
