# Lyranim 2

Animate a mathematical argument in code. Readers can select the equations, drag the geometry and replay a proof one line at a time. Use the same scene for the web, a TikZ figure or a video. The ESM package depends only on KaTeX.

[Download v2.0.0](https://github.com/parvardi/lyranim/releases/tag/v2.0.0) · [Offline gallery](https://github.com/parvardi/lyranim/releases/download/v2.0.0/lyranim-gallery-2.0.0.html) · [36 studies](https://github.com/parvardi/lyranim/blob/main/docs/GETTING_STARTED.md) · [Authoring guide](https://github.com/parvardi/lyranim/blob/main/SKILL.md) · [Visual audit](https://github.com/parvardi/lyranim/blob/main/gallery/VISUAL_AUDIT_V2.md)

[![Three spherical medians, epicycles tracing π and a hyperbolic tiling](https://raw.githubusercontent.com/parvardi/lyranim/main/docs/cover.png)](https://github.com/parvardi/lyranim/blob/main/examples/cover.mjs)

[Interactive HTML](https://github.com/parvardi/lyranim/releases/download/v2.0.0/lyranim-demo.html) · [1080p60 MP4](https://github.com/parvardi/lyranim/releases/download/v2.0.0/lyranim-demo.mp4) · [Scene source](https://github.com/parvardi/lyranim/blob/main/examples/cover.mjs)

## Try Studio

Use Node 22.13 or newer. Install the release in your project.

```sh
npm install https://github.com/parvardi/lyranim/releases/download/v2.0.0/lyranim-2.0.0.tgz
npx lyranim studio
```

Paste this into Studio’s TypeScript pane and select **Run**. Watch the denominator travel beneath the equals sign.

```ts
const eq = L.tex("\\frac{a+b}{c}=d", [480, 240], { size: 60 })
return L.scene("Clear a nonzero denominator", function* () {
  yield L.Write(eq)
  yield L.TransformMatchingTex(eq, "a+b=c\\cdot d", { duration: 3, trail: true })
  yield L.wait(1)
})
```

## Embed on a website

Host the [standalone script](https://github.com/parvardi/lyranim/releases/download/v2.0.0/lyranim-embed.global.js) alongside the JSON you exported from Studio.

```html
<script defer src="./lyranim-embed.global.js"></script>
<lyranim-player src="./lesson.json" mode="cinema" theme="obsidian-cinema"></lyranim-player>
```

## Export

```sh
npx lyranim export lesson.json -o lesson.html
npm install --save-dev playwright
npx playwright install chromium
npx lyranim audit lesson.json --both-themes
npx lyranim export lesson.json -o figure.tex --time 2
npx lyranim export lesson.json -o figure.svg --time 2
npx lyranim export lesson.json -o movie.mp4
```

Install FFmpeg to encode video. Without an encoder the CLI writes a numbered PNG sequence. The v1 tape format and Lyran.AI v6 adapter remain supported.

[Studio](https://github.com/parvardi/lyranim/blob/main/docs/STUDIO.md) · [React and web embeds](https://github.com/parvardi/lyranim/blob/main/docs/EMBED.md) · [Motion](https://github.com/parvardi/lyranim/blob/main/docs/MOTION.md) · [TikZ](https://github.com/parvardi/lyranim/blob/main/docs/TIKZ.md) · [3D geometry](https://github.com/parvardi/lyranim/blob/main/docs/SPATIAL.md) · [Science](https://github.com/parvardi/lyranim/blob/main/docs/SCIENCE.md) · [Proofs](https://github.com/parvardi/lyranim/blob/main/docs/PROOF.md) · [API](https://github.com/parvardi/lyranim/blob/main/docs/API.md) · [Contributing](https://github.com/parvardi/lyranim/blob/main/CONTRIBUTING.md) · [MIT](https://github.com/parvardi/lyranim/blob/main/LICENSE)
