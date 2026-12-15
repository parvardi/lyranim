# Embed a lesson

## Markdown, Quarto, Astro and PreTeXt

[Try the rendered examples](https://parvardi.github.io/lyranim/embed.html). Add this script once to your HTML template, including a Quarto `include-in-header` or Astro layout.

```html
<script defer src="https://parvardi.github.io/lyranim/lyranim-autoload.global.js"></script>
```

Write an ordinary Markdown fence marked `lyranim`.

````markdown
```lyranim
\begin{tikzpicture}
  \coordinate (A) at (0,0);
  \coordinate (B) at (3,1);
  \draw[thick] (A)--(B);
  \node[above] at (B) {$B$};
\end{tikzpicture}
```
````

The rendered HTML can contain `<pre><code class="language-lyranim">` or a `pre` marked `lyranim` or `language-lyranim` with a child `code`. Supply a TikZ picture, v1 tape JSON or portable v6 JSON. For HTML output that retains raw script blocks, use the following equivalent.

```html
<script type="text/tikz-lyranim" data-theme="warm-monograph">
  \begin{tikzpicture}
    \node at (0,0) {$\sum_{k=1}^n k=n(n+1)/2$};
  \end{tikzpicture}
</script>
```

The autoloader replaces each eligible block with one `<lyranim-player>`, including dynamically inserted content. The initial frame is the last frame unless `data-time` in seconds or `data-autoplay` is present. Set `data-mode="classroom"`, `data-rate="1.5"`, `data-loop` or `data-controls="false"` on the source. A `code` attribute takes precedence over its parent. Put `data-lyranim-ignore` on examples that should stay literal. Invalid input remains readable with an inline diagnostic. Only data and the supported TikZ subset are parsed.

For a self-hosted copy, use the [archived 2.1 script](https://github.com/parvardi/lyranim/releases/download/v2.1.0/lyranim-autoload.global.js) or `dist/lyranim-autoload.global.js` from `npm run compile`. The small installed npm package also provides `npx lyranim autoload -o lyranim-autoload.global.js`. That offline build uses a data-URL module and needs a page policy that permits it. For the bundled script, omit the CLI step. Both include the fonts. `Lyranim.autoload(root)` scopes a scan to a subtree or an open shadow root and returns a function to disconnect the observer.

For narration and transcripts see [cue sync](WEB_STUDIO.md#cue-synced-narration). For an inline Jupyter or Colab scene, start with the [Python package](../python/README.md) and [example notebook](../site/public/lyranim.ipynb).

### Keep the language marker in the published page

When a fence stays visible, inspect its rendered HTML. The autoloader needs a language marker to distinguish an animation from an ordinary listing. These settings preserve that marker and leave other code available for highlighting.

For **Quarto**, add the following to the YAML header of an HTML article. Quarto 1.11.9 puts the language on `pre`. The same Markdown fence shown above works in the body of the article.

```yaml
format:
  html:
    include-in-header:
      text: |
        <script defer src="https://parvardi.github.io/lyranim/lyranim-autoload.global.js"></script>
```

In **Astro**, put the script in the layout. Use `is:inline` to keep the external script tag intact.

```astro
<script is:inline defer src="https://parvardi.github.io/lyranim/lyranim-autoload.global.js"></script>
```

Astro 7.5.1 with Shiki classified an unknown fence as plaintext. Add `"lyranim"` to the languages excluded from highlighting in `astro.config.mjs`, keeping your existing exclusions. This preserves `<code class="language-lyranim">`.

```mjs
import { defineConfig } from "astro/config"
export default defineConfig({
  markdown: { syntaxHighlight: { type: "shiki", excludeLangs: ["math", "lyranim"] } },
})
```

In **PreTeXt**, write a `program` whose `code` holds a TikZ picture or JSON tape. CDATA keeps the source literal.

```xml
<program language="lyranim"><code><![CDATA[
\begin{tikzpicture}
  \node at (0,0) {$x^2+y^2=1$};
\end{tikzpicture}
]]></code></program>
```

In a custom HTML stylesheet, place these declarations after the import of `pretext-html.xsl`. The first adds the script at the end of the page. Omit it if your template already loads the script. The second marks just these programs on `pre`, so Prism does not try to fetch a Lyranim syntax grammar. This was tested with the stylesheet distributed in PreTeXt 2.59.0.

```xml
<xsl:param name="html.js.extra" select="'https://parvardi.github.io/lyranim/lyranim-autoload.global.js'"/>
<xsl:template match="program[@language='lyranim']" mode="code-inclusion">
  <pre class="lyranim"><code><xsl:value-of select="code"/></code></pre>
</xsl:template>
```

## Web Component

Upload the standalone script and your JSON tape to your own static site. A standards-mode HTML page needs two lines. The script includes the engine, KaTeX, styles and WOFF2 fonts. It registers one custom element, exposes the engine on `window.Lyranim` and isolates player styles in an open shadow root. A second embed reuses the same font faces. Lyranim lays out the mathematics from left to right even inside a right-to-left article. Inherited casing, italics and word spacing stay outside the player. The standalone script also measures vector exports and glyph outlines in an isolated root so other math styles on your site stay in place.

```html
<script defer src="./lyranim-embed.global.js"></script>
<lyranim-player src="./lesson.json" mode="cinema" theme="obsidian-cinema"></lyranim-player>
```

Download [the v2.1 script](https://github.com/parvardi/lyranim/releases/download/v2.1.0/lyranim-embed.global.js) or build it with `npm run compile`. It lives in `dist/` in a source checkout. Keep the script and tape on the same origin or configure CORS on the tape host. The browser can also load supported TikZ source with a .tex or .tikz extension. For a standalone local file, run the command below. It works offline without a web server.

```sh
npx lyranim bundle-html lesson.json -o lesson.html --mode scroll
npx lyranim export lesson.tex -o lesson.html --time 1.5 --theme warm-monograph
```

Use `mode="cinema"` for a responsive 16:9 aperture and `mode="scroll"` for a classroom replay at fixed logical scale. `classroom` is an alias. The player shows controls by default. Use `controls="false"` to drive it externally. Other attributes include `autoplay`, `loop`, `captions`, initial `time` in seconds, and a positive `rate`. Changing controls or captions keeps the same player, classroom annotations, slider values and playhead. Use `player.setControls(visible, showCaptions)` for the same change on a plain player. Hiding the toolbar exits pen mode. Captions appear below the stage while the controls are visible. Prefer opt-in playback for readers sensitive to motion. An inline `<script type="application/json">` child can carry a tape instead of a URL. Encode literal less-than signs as JSON Unicode escapes inside HTML. The CLI handles this automatically.

```js
await customElements.whenDefined("lyranim-player")
const el = document.querySelector("lyranim-player")
if (!el) throw Error("Missing lesson element")
el.addEventListener("lyranim-error", event => {
  if (event instanceof CustomEvent) console.error(event.detail)
})
const player = await el.ready
el.currentTime = 2
el.playbackRate = 0.5
el.theme = "warm-monograph"
player.setSlider("angle", 1)
await el.play()
```

Assigning a new `el.tape` accepts a v1 object, a Lyran.AI v6 tape, or a JSON string. Each load supplies a new `ready` promise. Calling `pause()` while a request is pending cancels autoplay and any queued `play()` for that load. Scrubbing the timeline also pauses playback, including during font loading. The underlying replay is available as `el.player`. Listen for `lyranim-ready`, `lyranim-timeupdate`, `lyranim-ended` and `lyranim-error`. Their detail values are respectively the player, time in seconds, the player and the error. Removing the element aborts an active fetch and stops playback. A source without JavaScript cannot register an element. Markdown hosts that strip custom HTML or scripts should link to the standalone HTML file.

### Tracing a locus

In v2.3, a direct `<locus>` child supplies a sampled curve as JSON. The lesson starts at the first point. Play, seek or drag the handle. Here the endpoints of both chords lie on the unit circle. The radius drops below one along either chord.

```html
<script defer src="./lyranim-embed.global.js"></script>
<lyranim-player mode="cinema" theme="warm-monograph">
  <locus>
    {
      "title": "Radius along a chord",
      "points": [[-1, 0], [0, 1], [1, 0]],
      "label": "P",
      "meter": { "target": 1, "tolerance": 0.1 },
      "duration": 8
    }
  </locus>
</lyranim-player>
```

Points use mathematical coordinates with positive y up. `center` and `meter.at` use screen coordinates with positive y down. The defaults are `[480,240]`, 150 logical pixels per unit and `[480,490]` for the readout. A supplied tape, `src` or inline JSON tape takes priority. If assembling markup programmatically, set the child’s `textContent` to `JSON.stringify(options)`. The player never evaluates an expression from the JSON.

## ESM and React

When bundling your site, import the two stylesheets and `lyranim/element` for a light-DOM player. You can also call `defineLyranim()` from the root module. The React entry point is a factory. Pass the host's React instance once at module scope. The package imports no second React runtime.

```tsx
import * as React from "react"
import { createLyranimPlayer } from "lyranim/react"
import "katex/dist/katex.min.css"
import "lyranim/style.css"

const Lesson = createLyranimPlayer(React)

export default function Example() {
  return <Lesson src="/lesson.json" theme="warm-monograph" mode="scroll"
    onReady={p => p.seek(1.5)} />
}
```

This wrapper also accepts a tape object, `className`, `style`, a forwarded element ref and `onTimeUpdate` or `onError` handlers. Use a client component when your framework separates server and browser code. Server rendering emits a placeholder. Supply React and the corresponding types in that app.

The HTML export contains inline styles, scripts, font data and a module import map. On hosts enforcing a restrictive content security policy, bundle the ESM entry with your own assets and policy. Always review author-provided formulas and prose before publishing a lesson.

## Video and stills

```sh
npm install --save-dev playwright
npx playwright install chromium
npx lyranim export lesson.json -o still.svg --time 2.4
npx lyranim export lesson.json -o print.tex --time 2.4 --theme warm-monograph
npx lyranim export lesson.json -o lesson.mp4
npx lyranim render-video lesson.json -o detail.webm --from 2 --to 5
npx lyranim render-video lesson.json -o sequence.mp4 --png --fps 120
```

The CLI accepts v1 or v6 JSON, or a .tex or .tikz file in the [supported dialect](TIKZ.md). Pipe JSON to `lyranim export - -o film.mp4` from an existing authoring script. The CLI parses data without evaluating its contents. Install Playwright in your project to capture measured stills, audit tapes and export video. The pure Node `to-tikz --portable` path estimates label metrics.

Both video commands seek to `from + frame / fps` in seconds, starting at frame zero and excluding the end time. They use one cinema viewport at 2× pixel density and preload KaTeX faces. The default is 1920×1080 at 60 fps. Choose an integer between 1 and 240. Source tapes may carry audio metadata, and the encoded video is silent. FFmpeg receives lossless PNGs through a pipe. It converts the RGB samples to limited-range YUV 4:2:0 using the BT.709 matrix. The frames carry BT.709 primaries and the original [sRGB transfer curve](https://www.w3.org/TR/css-color-4/#predefined-sRGB), marked with [FFmpeg setparams](https://ffmpeg.org/ffmpeg-filters.html#setparams). This keeps dark shades closer to the browser presentation. Chroma subsampling and compression can still change fine coloured details. The encoding targets are 20 Mbit/s for H.264 MP4 and 16 Mbit/s for VP9 WebM. Simple scenes can use fewer bits.

Set `LYRANIM_FFMPEG` to the FFmpeg executable if it is outside PATH. Without the requested encoder, or with `--png`, look for a sibling `.frames` folder with numbered frames and a JSON manifest. An existing nonempty folder is preserved. Check the path reported on stdout. The final file is moved into place only after a successful render. Pixel-level comparisons should use the same Chromium build, fonts, viewport, operating system and hardware.
