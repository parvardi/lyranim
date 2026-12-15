# Lyranim 2.3.0 · release candidate

Animate mathematics with selectable KaTeX, draggable geometry, [statement-first proofs](docs/PROOF.md) and [TikZ](docs/TIKZ.md). Share a seekable JSON tape or export a self-contained HTML lesson.

[Open Studio](https://parvardi.github.io/lyranim/) · [Explore 36 studies](https://parvardi.github.io/lyranim/#showcase) · [Getting started and downloads](docs/GETTING_STARTED.md) · [Jupyter](python/README.md) · [API](docs/API.md) · [Coverage](docs/DIALECT_COVERAGE.md) · [Release checks](docs/RELEASE.md)

[![Spherical medians, Fourier epicycles and a hyperbolic tiling](https://raw.githubusercontent.com/parvardi/lyranim/main/docs/cover.png)](examples/cover.mjs)

Use Node 22.13+ for local authoring. KaTeX is the sole runtime dependency. Run `npm ci` and `npm run compile` in this checkout, then `node scripts/cli.mjs studio`. Paste this into the TypeScript pane and select **Run**.

```ts
const eq = L.tex("\\frac{a+b}{c}=d", [480, 240], { size: 60 })
return L.scene("Clear a nonzero denominator", function* () {
  yield L.Write(eq)
  yield L.TransformMatchingTex(eq, "a+b=c\\cdot d", { duration: 3, trail: true })
  yield L.wait(1)
})
```

With the package installed, extract a poster without a browser. Install Playwright and Chromium to measure both themes or upgrade a manuscript.

```sh
npx lyranim poster lesson.json -o hero.svg --theme warm-monograph
npm install --save-dev playwright
npx playwright install chromium
npx lyranim audit lesson.json --both-themes
npx lyranim upgrade-tex manuscript.tex
```

See [embedding](docs/EMBED.md), [live models](docs/CAPABILITIES.md), [authoring](SKILL.md) and [contributing](CONTRIBUTING.md). [MIT](LICENSE).
