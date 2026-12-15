# Lyranim 2.3.0 (release candidate)

This checkout adds [statement-first proofs](docs/PROOF.md), [live constructions and phone audits](docs/CAPABILITIES.md), and browser-free SVG posters. Build the local candidate with `npm run pack:verified`. The download links below refer to earlier releases.

[Open Lyranim Studio](https://parvardi.github.io/lyranim/) and drag a gold point. Move **t** to see de Casteljau’s construction, select a term of the Bézier equation, then click the curve to find the TikZ command that drew it. **Share** copies a playable link. All editing runs in the browser.

[Explore 36 studies](https://parvardi.github.io/lyranim/#showcase) · [Markdown and audio](https://parvardi.github.io/lyranim/embed.html) · [Upgraded manuscript](https://parvardi.github.io/lyranim/manuscript/) · [Jupyter](https://parvardi.github.io/lyranim/lyranim.ipynb) · [Download v2.1.0](https://github.com/parvardi/lyranim/releases/tag/v2.1.0) · [Offline gallery](https://github.com/parvardi/lyranim/releases/download/v2.1.0/lyranim-gallery-2.1.0.html)

[![Three spherical medians, epicycles tracing π and a hyperbolic tiling](https://raw.githubusercontent.com/parvardi/lyranim/main/docs/cover.png)](https://github.com/parvardi/lyranim/blob/main/examples/cover.mjs)

[Interactive HTML](https://github.com/parvardi/lyranim/releases/download/v2.0.0/lyranim-demo.html) · [1080p60 MP4](https://github.com/parvardi/lyranim/releases/download/v2.0.0/lyranim-demo.mp4) · [Scene source](https://github.com/parvardi/lyranim/blob/main/examples/cover.mjs)

## Author a lesson

Use the [web editor](https://parvardi.github.io/lyranim/) directly, or install the ESM package and local Studio with Node 22.13 or newer. KaTeX is the only runtime dependency.

```sh
npm install https://github.com/parvardi/lyranim/releases/download/v2.1.0/lyranim-2.1.0.tgz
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

Add one script to the page template. It upgrades rendered Markdown fences marked `lyranim` and TikZ script blocks into selectable players. You can also host the [standalone script](https://github.com/parvardi/lyranim/releases/download/v2.1.0/lyranim-autoload.global.js) alongside your exported tapes.

```html
<script defer src="https://parvardi.github.io/lyranim/lyranim-autoload.global.js"></script>
<script type="text/tikz-lyranim">
  \begin{tikzpicture}
    \node at (0,0) {$e^{i\pi}+1=0$};
  \end{tikzpicture}
</script>
<lyranim-player src="./lesson.json" mode="cinema" theme="obsidian-cinema"></lyranim-player>
```

## Write in a notebook

Install the [pure Python wheel](https://github.com/parvardi/lyranim/releases/download/v2.1.0/lyranim-2.1.0-py3-none-any.whl) with pip, or run `python3 -m pip install ./python` from the checkout. In a trusted Jupyter or Colab cell, leave the scene as the last expression.

```python
from lyranim import Scene
(Scene("A square").tex("(x+y)^2", name="expr")
 .wait(1).cue("expand").match("expr", "x^2+2xy+y^2", duration=2).wait(1))
```

## Export and upgrade a manuscript

```sh
npx lyranim export lesson.json -o lesson.html
npm install --save-dev playwright
npx playwright install chromium
npx lyranim upgrade-tex manuscript.tex
npx lyranim poster lesson.json -o hero.svg --theme warm-monograph
npx lyranim audit lesson.json --both-themes
npx lyranim export lesson.json -o figure.tex --time 2
npx lyranim export lesson.json -o figure.svg --time 2
npx lyranim export lesson.json -o movie.mp4
```

Open `manuscript-lyranim/index.html` for an offline gallery. The [upgrader](https://github.com/parvardi/lyranim/blob/main/docs/TIKZ.md) reads a bounded TikZ, tikz-cd and PGFPlots subset, records source locations, audits both themes and reports unsupported input. Install FFmpeg to encode video. Without an encoder the CLI writes a numbered PNG sequence. The v1 tape format and Lyran.AI v6 adapter remain supported.

[Web Studio and cue sync](https://github.com/parvardi/lyranim/blob/main/docs/WEB_STUDIO.md) · [Python](https://github.com/parvardi/lyranim/blob/main/python/README.md) · [Authoring guide](https://github.com/parvardi/lyranim/blob/main/SKILL.md) · [Visual audit](https://github.com/parvardi/lyranim/blob/main/gallery/VISUAL_AUDIT_V2_1.md)

[Studio](https://github.com/parvardi/lyranim/blob/main/docs/STUDIO.md) · [React and web embeds](https://github.com/parvardi/lyranim/blob/main/docs/EMBED.md) · [Motion](https://github.com/parvardi/lyranim/blob/main/docs/MOTION.md) · [TikZ](https://github.com/parvardi/lyranim/blob/main/docs/TIKZ.md) · [3D geometry](https://github.com/parvardi/lyranim/blob/main/docs/SPATIAL.md) · [Science](https://github.com/parvardi/lyranim/blob/main/docs/SCIENCE.md) · [Proofs](https://github.com/parvardi/lyranim/blob/main/docs/PROOF.md) · [API](https://github.com/parvardi/lyranim/blob/main/docs/API.md) · [Capabilities](https://github.com/parvardi/lyranim/blob/main/docs/CAPABILITIES.md) · [Contributing](https://github.com/parvardi/lyranim/blob/main/CONTRIBUTING.md) · [MIT](https://github.com/parvardi/lyranim/blob/main/LICENSE)
