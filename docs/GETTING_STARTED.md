# A first lesson in Lyranim

**Mathematical animation for the web.** Write a generator, publish a seekable JSON tape and let the reader move a vertex, follow an equation or annotate a proof. Equations stay selectable in the browser. KaTeX is the only runtime dependency.

[Open Studio](https://parvardi.github.io/lyranim/) · [Archived 2.1 downloads](https://github.com/parvardi/lyranim/releases/tag/v2.1.0) · [Build the 2.3 candidate](RELEASE.md) · [Authoring guide](../SKILL.md) · [API and format](API.md) · [Visual audit](../gallery/VISUAL_AUDIT_V2_3.md) · [MIT](../LICENSE)

Drag the control points in [Web Studio](WEB_STUDIO.md), select an expression and edit the source beside it. Use **Share** to send a working link or **Export** to save the HTML, JSON or a still. The [embed page](https://parvardi.github.io/lyranim/embed.html) includes a Markdown fence, a notebook and a synced audio example.

[![Spherical medians, Fourier epicycles and an isometry of the disk](cover.png)](../examples/cover.mjs)

[Download the interactive cover](https://github.com/parvardi/lyranim/releases/download/v2.0.0/lyranim-demo.html) to run it offline. The [source](../examples/cover.mjs) reuses the models from studies 25, 27 and 26. Each has a separate slider. Choose **Reset** to return the sliders to the shared clock.

## Try a proof and make a card

Open **Consecutive factors** from Studio’s scene chooser. Watch the claim shrink into a fixed header, then scrub back to see the givens. The [worked inequality](../examples/theorem-stage.mjs) uses the same [statement primitive](PROOF.md) with a calculation chain. The [starter notebook](../site/public/lyranim.ipynb) shows the Python equivalent. To extract the warm poster from the [local release](RELEASE.md), run this command in the release directory with the CLI installed.

```sh
npx lyranim poster lyranim-theorem-stage.json --theme warm-monograph -o card.svg
```

## Run the 36 studies

[Choose a study online](https://parvardi.github.io/lyranim/#showcase) or [download the archived 2.1 gallery as one HTML file](https://github.com/parvardi/lyranim/releases/download/v2.1.0/lyranim-gallery-2.1.0.html) and open it directly in a browser. All 36 studies, fonts, thumbnails and the Playground are included. You can disconnect from the network before opening it.

To share a single example, extract the [individual lessons](https://github.com/parvardi/lyranim/releases/download/v2.0.0/lyranim-lessons-2.0.0.zip). Send the HTML file on its own. Open the JSON in the `studio/` folder to change the scene in Studio. The compact copy next to each HTML file contains the same data for use in a Web Component. The [film collection](https://github.com/parvardi/lyranim/releases/download/v2.0.0/lyranim-films-2.0.0.zip) has one silent 1080p60 MP4 per study. For printed work, the [standalone figures](https://github.com/parvardi/lyranim/releases/download/v2.0.0/lyranim-figures-2.0.0.zip) pair each TikZ source with a compiled PDF.

To work from source, use Node 22.13 or later and npm. Use Python 3.9 or later to build the bundled Manim reader and run the Python tests.

```sh
git clone https://github.com/parvardi/lyranim.git
cd lyranim
npm ci
npx playwright install chromium
npm run dev
```

Open the local URL Vite prints. Start with study 13 and drag a cyan vertex. Orbit study 22, then scrub study 24 slowly through the split of the common factor. Switch to **Classroom** to read the whole sequence at a fixed 960 CSS pixels. Wheel or touch input detaches the page. **↓ Back to live explanation** resumes following.

Search by title, number or topic. For example, type `mobius`, `tikz-cd` or `Lean inequality`. To link to a specific study append its number to the URL, as in `/#34`. Choose a theme to keep it across studies. **JSON ↓** downloads the current study with that theme.

Open **Playground** and run with ⌘/Ctrl + Enter. The editor keeps a draft per study and language until you reset the study or leave the page. Run a draft before downloading it.

- **TypeScript** provides `L` and a private copy of `tape`. Choose **New example** to start a fresh derivation. A time-limited worker runs explicit previews. Only run code you trust.
- **TikZ** starts with [a projection](../examples/projection.tex). Run it, then drag the upper vertex and watch the foot of the perpendicular move. See [supported syntax](TIKZ.md).
- **JSON** accepts v1 and portable Lyran.AI v6 input. After running a new scene, open a fresh JSON view to inspect its tape.

For a site you can host, [download the archived 2.1 Studio ZIP](https://github.com/parvardi/lyranim/releases/download/v2.1.0/lyranim-site-2.1.0.zip), extract it and run `python3 -m http.server 8000 --bind 127.0.0.1` from the directory containing `index.html`. Open [the local gallery](http://127.0.0.1:8000). The [36-page worksheet PDF](https://github.com/parvardi/lyranim/releases/download/v2.1.0/lyranim-worksheets-2.1.0.pdf) and [editable TeX and SVG sources](https://github.com/parvardi/lyranim/releases/download/v2.1.0/lyranim-worksheets-2.1.0.zip) can be used offline.

## Embed a scene

Install the package in a bundler project and import both stylesheets. The command below selects the registry version. To test this checkout’s Wave 10 build, pass the path to its verified `.tgz` to `npm install` instead. See the [release notes](RELEASE.md) for the difference.

```sh
npm install lyranim@2.3.0
```

```ts
import "katex/dist/katex.min.css"
import "lyranim/style.css"
import { scene, play, Write, tex, TransformMatchingTex, Indicate, wait, player } from "lyranim"

const tape = scene("Distribution", function* () {
  const eq = tex("x(y+z)", [480, 270], { size: 64, color: "cyan" })
  yield play(Write(eq))
  yield wait(0.5)
  yield TransformMatchingTex(eq, "xy+xz", { duration: 2.5 })
  yield Indicate(eq)
})

const view = player(document.querySelector<HTMLElement>("#lesson")!, tape, {
  mode: "cinema", autoplay: true
})
await view.ready
// Call view.destroy() when the host unmounts.
```

Prefer data? Pass the object in [first.json](../examples/first.json) directly to `player`. The [two-block example](../examples/lesson.mjs) associates a Lean source excerpt and a synthetic dataset with their own blocks. Both authoring paths converge on [LyranimTapeV1](../src/tape.ts). There is no code execution in JSON playback.

## Explore by subject

| Studies | What to look for | Source |
| --- | --- | --- |
| 01–07 | Secants, quadrature, poles, implicit cubics, polar petals, RK4 and contours | [Graphing](../src/graphing) |
| 08–12 | Complex homotopies, domain colour, a finite eta sum and Ford circles | [Complex plane](../src/complex) |
| 13–16 | Nine points, inversion, hyperbolic reflections and spherical excess | [Geometry](../src/geometry) |
| 17–20 | Determinant and eigenlines, BFS, maximum flow and Ramsey colouring | [Discrete structures](../src/discrete) |
| 21–23 | A saddle, toroidal winding and a crystal lattice | [3D stage](../src/spatial3d) |
| 24 | Token splitting, dependency arrows, cancellation and underbraces | [Math typography](../src/tex) |
| 25–27 | Spherical medians, a hyperbolic walk and a Fourier outline | [Spatial](SPATIAL.md) and [Science](SCIENCE.md) |
| 28–30 | Algebraic transfer, the Snake Lemma and the Riemann sphere | [Motion](MOTION.md) and [TikZ](TIKZ.md) |
| 31–33 | Lorenz dynamics, an ideal perovskite cell and attention weights | [Science](SCIENCE.md) |
| 34–36 | A lower bound, wave propagation and aligned closed curves | [Proof](PROOF.md), [Science](SCIENCE.md) and [Motion](MOTION.md) |

Every [study](../src/showcase/index.ts) uses the same [player](../src/player) and [label solver](../src/layout). Import numerical modules directly, for example `import { plot } from "lyranim/graphing"`. The showcase is a separate export at `lyranim/showcase`.

See [Studio](STUDIO.md) for live source inspection, [web embedding](EMBED.md) for the custom element and React wrapper, and [motion](MOTION.md) for numerical tolerances and playback conventions.

## Command line

From the checkout, run `npm run compile` and use `node scripts/lyranim.mjs`. Installed projects can use `npx lyranim`. Install `playwright@1.63.0` as a development dependency and its Chromium browser for audit and export.

```sh
node examples/cover.mjs > /tmp/cover.json
node scripts/lyranim.mjs bundle-html /tmp/cover.json -o /tmp/cover.html
node scripts/lyranim.mjs render-video /tmp/cover.json -o /tmp/cover.mp4
node scripts/lyranim.mjs from-tikz examples/projection.tex -o /tmp/projection.json
node scripts/lyranim.mjs upgrade-tex examples/manuscript.tex -o output/v2.1/manuscript
node scripts/lyranim.mjs autoload -o output/v2.1/lyranim-autoload.global.js
node scripts/lyranim.mjs export /tmp/projection.json -o /tmp/projection.html
node scripts/lyranim.mjs from-manim examples/distribute.py -o /tmp/distribute.json
node scripts/lyranim.mjs audit /tmp/distribute.json --both-themes
node scripts/lyranim.mjs worksheet /tmp/distribute.json -o /tmp/distribute.pdf
node examples/lesson.mjs > /tmp/lesson.json
node scripts/lyranim.mjs worksheet /tmp/lesson.json -o /tmp/lesson.svg
```

The importer reads a [literal ManimCE subset](API.md#manimce-import) through Python's AST. Unsupported statements fail with a source line. Browser export offers TeX/TikZ, SVG with embedded math and the system print dialog. CLI PDF output goes straight to a file.

## Verify a checkout

```sh
npm run build
npm run test:python
npm run check:manuscript
npm run check:web
npm run benchmark:web
npm run review:site -- local
npm run check:dev -- --built
npm run check:dev -- --offline
npm test
npm run render:gallery
node scripts/check-embed.mjs       # compare the standalone script with the captured frames
npm run audit -- --both-themes
npm run audit -- --both-themes --fps 24 --all-sliders
npm run worksheets
node scripts/check-worksheets.mjs  # LuaLaTeX and Poppler
node scripts/check-tex.mjs         # pdfLaTeX
node scripts/check-contrast.mjs
mkdir -p output/v2
npm pack lyranim@1.0.0 --ignore-scripts --pack-destination output/v2
node scripts/check-v1.mjs
npm run benchmark
npm run benchmark -- --gallery --both-themes
npm run benchmark:studio
npm run check:package
npm run bridge  # optional, requires ../lyran-ai with its dependencies installed
```

The build writes the public Studio to `site/dist/`, the original gallery to `gallery/dist/` and the single HTML file to `dist/lyranim-gallery-2.3.0.html`. The offline check opens that file with network access disabled, selects and scrubs each study, runs editor examples and checks phone navigation.

See the [2.3 inspection log](../gallery/VISUAL_AUDIT_V2_3.md) for measured scope, visual revisions and limitations. Each full render captures 648 high-DPI frames across both themes. The [read-only bridge](BRIDGE.md) checks all available chapters against the sibling's own v6 parser and TikZ compiler. No sibling files are distributed.

## Design boundaries

Lyranim uses floating-point analytic constructions and adaptive numerical plots. Use explicit breaks for known singularities and supply extrema for certified Darboux bounds. Use analytic occlusion for the supported shapes and a depth buffer for sampled patches. Intersecting meshes may need subdivision. The audit samples specified times and controls, so check additional states for your lesson. A mathematical claim still requires its own evidence.

The MIT licence covers Lyranim code. The gallery build carries dependency notices in `NOTICES.txt` and the [KaTeX font licence](../licenses/KaTeX-FONTS.txt).

See [CONTRIBUTING.md](../CONTRIBUTING.md) for the development workflow, [AGENTS.md](../AGENTS.md) for repository conventions and [SKILL.md](../SKILL.md) for a reusable authoring workflow.
