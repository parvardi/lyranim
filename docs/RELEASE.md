# Verifying the local 2.3.0 candidate

The Wave 10 build is a local verification candidate. The `v2.3.0` tag points to the Wave 9 sources. Both builds use version `2.3.0`, so identify the local archives by the digest in `output/v2.3/release/SHA256SUMS`. A subsequent publication requires a new version. Run these checks on `main` with the locked development tools and a prepared read-only sibling checkout. The tarball must be smaller than 220,000 bytes, have KaTeX as its only runtime dependency and import safely in a Worker. The isolated consumer tests the poster before Playwright is available. The downstream harness fingerprints the sibling checkout before and after testing the archive.

```sh
npm test
npm run test:python
npm run audit:coverage
npm run check:tikz-v22 -- --require-tex
npm run check:tikz-v23
node scripts/check-tex.mjs
node scripts/check-tikz-coordinates.mjs
for engine in chromium firefox webkit; do node scripts/check-tikz-drag.mjs "$engine"; done
node scripts/lyranim.mjs audit site/hero.tex --both-themes --all-sliders --fps 24
npm run audit -- --both-themes
node scripts/lyranim.mjs audit --both-themes --all-sliders --fps 24
npm run render:gallery
node scripts/review.mjs current
node scripts/check-review.mjs
npm run build
npm run check:manuscript
npm run check:dev -- --built
npm run check:dev -- --offline
npm run check:web
npm run benchmark:web
npm run benchmark
npm run benchmark:studio
node scripts/check-templates.mjs chromium --audit
for engine in firefox webkit; do node scripts/check-templates.mjs "$engine"; done
for engine in chromium firefox webkit; do node scripts/check-browsers.mjs "$engine"; done
node scripts/check-embed.mjs
node scripts/check-contrast.mjs
node scripts/check-responsive.mjs
node scripts/check-compositor.mjs
npm run worksheets -- output/v2.3/worksheets
node scripts/check-worksheets.mjs output/v2.3/worksheets
npm run bridge
npm run review:site -- local
npm run pack:verified -- output/v2.3/release
npm run check:package -- output/v2.3/release/lyranim-2.3.0.tgz
node scripts/check-workerd.mjs output/v2.3/release/lyranim-2.3.0.tgz
node scripts/check-studies.mjs output/v2.3/release output/v2.3/lessons
for engine in chromium firefox webkit; do
  node scripts/check-input.mjs "$engine" output/v2.3/lessons output/v2.3/inputs
done
npm run verify:downstream -- --require --tarball output/v2.3/release/lyranim-2.3.0.tgz
for engine in chromium firefox webkit; do
  node scripts/check-bridge-embed.mjs "$engine" output/v2.3/release
done
SOURCE_DATE_EPOCH=$(git log -1 --format=%ct -- python/pyproject.toml) python3 -m build python --outdir output/v2.3/dist-py
python3 -m twine check --strict output/v2.3/dist-py/*
python3 -I -S scripts/check-sdk-pair.py
node scripts/release-web.mjs current local
(cd output/v2.3/release && shasum -a 256 -c SHA256SUMS)
```

Use the development server from [CONTRIBUTING.md](../CONTRIBUTING.md) to run `npm run check:dev` as well. The release assembly needs Python’s `build` and `twine` in a build environment. It copies the two checked Python archives, the offline player, the gallery, examples and the reviewed exports to `output/v2.3/release/`. Open `lyranim-theorem-stage.html` directly from disk to play the worked proof. The examples ZIP contains the lesson source, JSON, two notebooks and one `renderPosterSvg` card for each theme. To use the local Python build offline, check the archive digest, unpack it and open `lyranim.ipynb` in a fresh Jupyter kernel with that directory as its working directory. The first cell reads the included wheel and uses the matching autoloader for the sandboxed players. When distributed by itself the starter uses PyPI and the hosted player. The notebook gives a short proof and shows the selected SVG. The longer example in `09-lean-calc-chain.ipynb` shows how to attach source spans. The assembly script writes a checksum list and bundles the local review references. It performs no Git, network or registry operations.

The [SDK comparison](../scripts/check-sdk-pair.py) reads the wheel directly in isolated Python and installs the npm archive offline in a temporary folder. It checks the packaged `from-manim` reader against the wheel, reconstructs every standalone Studio lesson and three examples, then compares TikZ imports and both SVG themes through the Python CLI bridge. The Python unit suite separately exercises the native, dependency-free poster renderer.

To repeat the [starter notebook check](../scripts/check-starter.mjs) after assembly, use a Python environment with `nbformat`, `nbclient`, and a Python Jupyter kernel on the path. The [Jupyter runner](../scripts/check-starter.py) compares the archived notebook, local wheel and script with the checkout and build before executing the trusted starter in a temporary directory. Pip uses no package index. The browser checks use the resulting HTML frames and native SVG, including toolbar fit at widths from 320 to 1,440 CSS pixels.

```sh
for engine in chromium firefox webkit; do node scripts/check-starter.mjs "$engine"; done
```

The [optional WebAssembly check](../scripts/check-wheel-wasm.mjs) runs 257 SDK, cookbook and notebook tests against the wheel in a separate Emscripten filesystem. Run the full native Python suite as well. Its CLI tests can launch real Python subprocesses. The following commands install Pyodide into the ignored build directory only.

```sh
mkdir -p output/v2.3/wasm
npm install --prefix output/v2.3/wasm --no-save --package-lock=false --no-audit --no-fund --ignore-scripts pyodide@0.29.3
node scripts/check-wheel-wasm.mjs
```

The isolate check uses a local `workerd` executable on `PATH` or at the absolute path set in `WORKERD`. It installs the archive offline, renders a poster at boot and tests both themes of every standalone template. It also compares the full compiler with the pdfLaTeX measurements and repeats the applicable checks with each of the six focused compilers in separate Workers. All seven isolates run locally without deployment.

Use the archive emitted by `pack:verified`. npm selects the files, creates the tar and reports its digests. The build checks those digests, uses the development-only Zopfli compressor to encode the same tar with smaller gzip blocks, compares the decompressed bytes and computes fresh integrity values for the delivered file. The intermediate gzip produced by bare `npm pack` is larger. `check:package` and `verify:downstream` use the release encoding when invoked without an explicit archive. After committing, `node scripts/check-clean.mjs output/v2.3/release --review current` compares the distribution with a fresh Git archive and offline install. The compatibility test always reads an original two-block v6 example from the repository. If the original checkout has a sibling corpus, the test also reads every chapter in place. The clean rebuild checks the chapter count and compares all corpus hashes before and after the tests. No external tapes are copied into the archive.

The CLI uses two private resources. The first contains the fixed CLI module with its five minified Studio files. The second contains the Python reader. The build verifies that the reader’s AST matches the original after removal of docstrings. Both use the lossless adaptive range coder in `scripts/text-resource.mjs` with a 256 KiB decoded limit per resource and a SHA-256 check. `pack:verified` compares the restored bytes with the uncompressed build outputs. A Node module hook in `scripts/cli.mjs` handles only the fixed URL of `dist/commands.bin` and delegates every other request to Node. CLI arguments and tapes cannot select a module. The decoder uses about 69 MiB of working memory. Web and Worker entry points are ordinary ES modules without the decoder, Node loader or Python. Only `from-manim` unpacks the AST reader and runs it with a local Python 3 interpreter and its standard library. The CLI uses `-I -S` to ignore Python environment variables, the working directory and site packages. The supplied lesson goes to the isolated reader as inert input.

See the [visual review](../gallery/VISUAL_AUDIT_V2_3.md) and [capability descriptions](CAPABILITIES.md) for rendering scopes and limits. The historical commands below refer to their own releases.

# Checking a Lyranim 2.1 release

[Open the Studio](https://parvardi.github.io/lyranim/) · [All v2.1.0 downloads](https://github.com/parvardi/lyranim/releases/tag/v2.1.0) · [Visual review](../gallery/VISUAL_AUDIT_V2_1.md)

| Download | Use |
| --- | --- |
| [npm package](https://github.com/parvardi/lyranim/releases/download/v2.1.0/lyranim-2.1.0.tgz) and [reference](https://github.com/parvardi/lyranim/releases/download/v2.1.0/lyranim-reference-2.1.0.txt) | Install with Node 22.13 or newer. The README has the direct install command. |
| [Web Studio](https://github.com/parvardi/lyranim/releases/download/v2.1.0/lyranim-site-2.1.0.zip) | Extract the archive and serve the folder containing `index.html` over HTTP. |
| [Offline gallery](https://github.com/parvardi/lyranim/releases/download/v2.1.0/lyranim-gallery-2.1.0.html) | Explore all 36 studies directly from disk. |
| [Autoloader](https://github.com/parvardi/lyranim/releases/download/v2.1.0/lyranim-autoload.global.js) and [player](https://github.com/parvardi/lyranim/releases/download/v2.1.0/lyranim-embed.global.js) | Use one script for automatic fence conversion or explicit Web Components. Both include KaTeX and fonts. |
| [Python wheel](https://github.com/parvardi/lyranim/releases/download/v2.1.0/lyranim-2.1.0-py3-none-any.whl) and [notebook](https://github.com/parvardi/lyranim/releases/download/v2.1.0/lyranim.ipynb) | Install with pip and open the notebook in a trusted environment. |
| [Manuscript](https://github.com/parvardi/lyranim/releases/download/v2.1.0/lyranim-manuscript-2.1.0.zip) | Compare the original TeX, player gallery, tapes, exported TeX and compiled PDFs. |
| [Worksheets](https://github.com/parvardi/lyranim/releases/download/v2.1.0/lyranim-worksheets-2.1.0.pdf) and [sources](https://github.com/parvardi/lyranim/releases/download/v2.1.0/lyranim-worksheets-2.1.0.zip) | Print one page per study, or edit the corresponding TeX and SVG. |
| [Visual review](https://github.com/parvardi/lyranim/releases/download/v2.1.0/lyranim-visual-review-2.1.0.zip) | Inspect the responsive screenshots, audit reports and gallery review sheets. |

Download all release assets into a fresh directory and run `shasum -a 256 -c SHA256SUMS`. GitHub’s automatically generated source archives are outside the checksum list.

## Reproduce the release

Start with [the checkout checks](https://github.com/parvardi/lyranim/blob/v2.1.0/docs/GETTING_STARTED.md#verify-a-checkout) and the native PDF tools listed below. Then run these commands from the release commit.

```sh
npm run pack:verified
npm run check:package -- output/v2.1/release/lyranim-2.1.0.tgz
python3 -m pip wheel --no-deps --wheel-dir output/v2.1/wheels ./python
LYRANIM_PASS=current npm run render:gallery
node scripts/check-embed.mjs
node scripts/check-contrast.mjs
npm run review:site -- local
node scripts/check-responsive.mjs
npm run worksheets -- output/v2.1/worksheets
node scripts/check-worksheets.mjs output/v2.1/worksheets
npm run check:manuscript
node scripts/check-clean.mjs output/v2.1/release --review current
node scripts/release-web.mjs current local
```

The clean check exports Git HEAD into an isolated temporary directory. It uses the local npm cache and checks the tests, manifest stability, rebuilt package, HTML, both scripts, reference and public routes. Use a previously populated cache for `npm ci`, KaTeX and the matching Chromium executable. The `--review current` option compares all gallery masters byte for byte. The last command builds the downloads and `SHA256SUMS` in `output/v2.1/release/`. Its first argument names the gallery render pass. The rest name one or more Studio screenshot passes in chronological order. The final pass must be clean.

To test the old public type surface, download [the 2.0.0 tarball](https://github.com/parvardi/lyranim/releases/download/v2.0.0/lyranim-2.0.0.tgz), compile this checkout and run `node scripts/check-v1.mjs --v2 /path/to/lyranim-2.0.0.tgz`. This verifies its published digest before extraction. The check type-checks each release in isolation, compares their public shapes, imports every entry point and exercises the archived studies in both directions. The comparison keeps the two HTML tag registrations separate and omits nominal private brands when assigning public types across installations.

## Deployment and publishing

The [Pages workflow](../.github/workflows/ci-and-pages.yml) verifies pull requests and branch pushes. Select **GitHub Actions** as the [Pages source](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages). Only a verified main build uploads `site/dist/` for deployment. Check the actual site with `LYRANIM_SITE=https://parvardi.github.io/lyranim/ npm run check:web`.

The [tag workflow](../.github/workflows/release-npm.yml) packs a version-matched candidate on `v*` tags. The pack job has read-only repository access. The separate publish job has `id-token: write` and is opt-in. First configure [npm Trusted Publishing](https://docs.npmjs.com/trusted-publishers/) for owner `parvardi`, repository `lyranim` and workflow `release-npm.yml`. Allow direct publishing if using `npm publish`. Enable the repository variable `NPM_TRUSTED_PUBLISH=true` only when registry publication is intended. The publish job checks the SHA-512 integrity of the downloaded tarball before publishing it with provenance. No long-lived npm token is required.

## Archived 2.0.0 media and reproduction commands

The remaining downloads and commands refer to the `v2.0.0` checkout.

The [release files](https://github.com/parvardi/lyranim/releases/tag/v2.0.0) work independently. The gallery, worksheets, review masters and examples do not ship inside the npm package. Download the release files into one directory and run `shasum -a 256 -c SHA256SUMS` there. The list covers all uploaded assets except the list itself. GitHub's automatically generated source archives have separate contents.

| Download | Use |
| --- | --- |
| [Gallery HTML](https://github.com/parvardi/lyranim/releases/download/v2.0.0/lyranim-gallery-2.0.0.html) | Double-click the file to explore all 36 studies offline. |
| [Gallery ZIP](https://github.com/parvardi/lyranim/releases/download/v2.0.0/lyranim-gallery-2.0.0.zip) | Serve the extracted folder over HTTP. |
| [Individual lessons](https://github.com/parvardi/lyranim/releases/download/v2.0.0/lyranim-lessons-2.0.0.zip) | Open one HTML file by itself, use its compact JSON on the web or open the formatted copy in `studio/` for editing. |
| [Study films](https://github.com/parvardi/lyranim/releases/download/v2.0.0/lyranim-films-2.0.0.zip) | Play 36 silent H.264 movies at 1920 × 1080 and 60 fps. |
| [Worksheet book](https://github.com/parvardi/lyranim/releases/download/v2.0.0/lyranim-worksheets-2.0.0.pdf) and [source files](https://github.com/parvardi/lyranim/releases/download/v2.0.0/lyranim-worksheets-2.0.0.zip) | Print landscape pages or edit individual SVG and LuaLaTeX worksheets. |
| [Standalone figures](https://github.com/parvardi/lyranim/releases/download/v2.0.0/lyranim-figures-2.0.0.zip) | Edit 41 TikZ pictures and compare the compiled PDFs. |
| [Render evidence](https://github.com/parvardi/lyranim/releases/download/v2.0.0/lyranim-renders-2.0.0.zip) | Inspect 648 full-resolution PNGs, motion strips, successive contact sheets and reports. |
| [Web Component](https://github.com/parvardi/lyranim/releases/download/v2.0.0/lyranim-embed.global.js) | Host this one script and the chosen JSON file. See [Embedding](EMBED.md). |
| [npm package](https://github.com/parvardi/lyranim/releases/download/v2.0.0/lyranim-2.0.0.tgz) and [type reference](https://github.com/parvardi/lyranim/releases/download/v2.0.0/lyranim-reference-2.0.0.txt) | Install locally and search the unabridged declarations. |

The [cover example](../examples/cover.mjs) produces four small downloads with a common scene clock. Compare [HTML](https://github.com/parvardi/lyranim/releases/download/v2.0.0/lyranim-demo.html), [editable data](https://github.com/parvardi/lyranim/releases/download/v2.0.0/lyranim-demo.json), [MP4](https://github.com/parvardi/lyranim/releases/download/v2.0.0/lyranim-demo.mp4) and [WebM](https://github.com/parvardi/lyranim/releases/download/v2.0.0/lyranim-demo.webm). Only the interactive version has sliders and selectable equations.

## Inspect the animation frames

Extract the render archive and open `index.html` directly. Search by study number or title, use the arrow keys to change time or study and press T to switch themes. Choose **Label boxes** for the measured text rectangles. Open the full-resolution image to inspect individual strokes.

**Compare passes** places two frames from the six-column strips side by side. Choose the left and right passes separately. **Next change** jumps to a difference in the master image hash, label count, minimum text contrast or issue count. **Stills** links to the extra four-column sheet in the study's original theme. Data links open the original measurements for all nine positions in both themes. Pass 4 and its correction 4b in study 02 illustrate why a pixel comparison alone would have missed a contrast problem.

**Film** shows three neighboring decoded frames at each of three review points. Choose **Largest change**, **Local spike** or **Lowest similarity**, then click a thumbnail or press ← or → to step through that triplet. The chart marks the selected frame in gold. Two review points can coincide. The numbers refer to the full 1920 × 1080 movie. Each preview is 640 × 360. Press Escape to return to the regular keyframes.

The archive also includes the guides, examples and test sources linked from the review. To run the scripts, use the full Git checkout and install the development tools below.

## Rebuild locally

Use a fresh checkout with Node 22.13 or newer. In addition to the [development tools](../CONTRIBUTING.md), the complete export checks use FFmpeg with libx264 and libvpx-vp9, ffprobe, pdfLaTeX, LuaLaTeX, Poppler, zip and unzip. Install the three matching browser engines via Playwright. Google Chrome adds a second, independent media playback check. The clean installation checks use the npm cache populated by `npm ci`.

```sh
npm ci
npx playwright install chromium firefox webkit
npm pkg fix
npm test
LYRANIM_PASS=current npm run render:gallery
node scripts/review.mjs current
node scripts/check-review.mjs
npm run build
npm run audit -- --both-themes
npm run audit -- --both-themes --fps 24 --all-sliders
npm run audit -- --both-themes --fps 120 --all-sliders
npm run benchmark
npm run benchmark -- --gallery --both-themes
npm run benchmark:studio
node scripts/check-ink.mjs
node scripts/check-compositor.mjs
node scripts/check-tikz-coordinates.mjs
node scripts/check-tikz-drag.mjs chromium
node scripts/check-tikz-drag.mjs firefox
node scripts/check-tikz-drag.mjs webkit
npm run check:dev -- --built
npm run check:dev -- --offline
node scripts/check-contrast.mjs
node scripts/check-embed.mjs
node scripts/check-browsers.mjs chromium
node scripts/check-browsers.mjs firefox
node scripts/check-browsers.mjs webkit
npm run worksheets
node scripts/check-worksheets.mjs
node scripts/check-tex.mjs
```

The executable at `scripts/cli.mjs` lets npm check the `bin` field on a fresh clone. The package exposes `lyranim/style.css` from the whitespace-compacted build in `dist/`. The browser suite compares every CSS rule with the source in cascade order. Run `npm run compile` before using the CLI directly from source. `npm test` and `npm pack` each include that compilation step.

The [projection check](../scripts/check-tikz-drag.mjs) reads a complete TikZ document into the offline Web Component. In each theme it drags a point through a tilted diameter and back in 128 steps. It measures the rendered SVG endpoints, the distance of the foot from the diameter and the component of the dashed segment parallel to the diameter. The tolerance is 0.003 CSS px after coordinate rounding. Reports and contact sheets go to `output/v2/diameter/`.

Run the [development server check](../CONTRIBUTING.md) separately. Run performance tests one at a time. The [motion guide](MOTION.md) explains callback timing and the continuous solver's assumptions. A fresh render establishes reference PNGs for the same machine. Different font installations, browser builds and graphics backends can change them.

To check the published v1 baseline, run `mkdir -p output/v2`, `npm pack lyranim@1.0.0 --ignore-scripts --pack-destination output/v2` and `node scripts/check-v1.mjs` after compilation. The script verifies the archive against its pinned SHA-512 digest. The [v6 bridge](BRIDGE.md) uses an optional, read-only sibling checkout. Run `npm run bridge` to compare against its parser and compiler. After packing, the additional `scripts/check-bridge-embed.mjs` checks use only JSON from that checkout. They compare the installed package to the standalone Web Component in Chromium, Firefox and WebKit. The release archives include no chapter data from that checkout.

## Exercise the installed CLI

Begin with an empty output directory. The demonstration check compares interactive HTML, PNG, MP4 and WebM, including every frame timestamp. Omit `--chrome` only when Google Chrome is unavailable. The FFmpeg checks are always required by this script.

```sh
mkdir -p output/v2/release
npm pack --dry-run
npm pack --pack-destination output/v2/release
npm run check:package -- output/v2/release/lyranim-2.0.0.tgz
node scripts/check-clean.mjs output/v2/release --review current
node scripts/check-studies.mjs output/v2/release
node scripts/check-input.mjs chromium
node scripts/check-input.mjs firefox
node scripts/check-input.mjs webkit
node scripts/check-inspector.mjs output/v2/release --benchmark
node scripts/check-inspector.mjs output/v2/release --formatted
node scripts/check-demo.mjs output/v2/release --chrome
node scripts/check-replay.mjs output/v2/release
node scripts/check-raster-ink.mjs output/v2/release
node scripts/check-raster-ink.mjs output/v2/release --video
node scripts/release-assets.mjs output/v2/release current --preflight
node scripts/check-films.mjs output/v2/release
node scripts/check-playback.mjs output/v2/release
node scripts/check-transitions.mjs
node scripts/check-tiles.mjs
node scripts/release-assets.mjs output/v2/release current
(cd output/v2/release && shasum -a 256 -c SHA256SUMS)
node scripts/check-site.mjs chromium output/v2/release
node scripts/check-site.mjs firefox output/v2/release
node scripts/check-site.mjs webkit output/v2/release
```

The [static site check](../scripts/check-site.mjs) serves the release's two-line embed in a nested directory on loopback. Use your own build or a verified download. The browser requests only the page, `lyranim-embed.global.js` and `lyranim-demo.json`. The test exercises forward and reverse seeks, slider input and reset at 960, 390 and 320 CSS pixels. In Chromium it also compares frame 492 with the cover.

The clean rebuild checks the committed Git tree with the offline npm cache. It regenerates the package, global script, standalone gallery and reference. Run it from a clean checkout of the release on the same platform and toolchain. It compares all four files by SHA-256. The optional `--review current` also regenerates and compares 1,178 render and measurement files, verifies the thumbnail sheet, exercises the offline review and checks the positions of strokes against independent arc-length bounds. Use the same name as in `LYRANIM_PASS` above.

I repeated the offline rebuild without `--review` under three other Node versions on macOS arm64. Each ran `npm pkg fix` before and after the tests with no changes, ran both pack commands with no npm warnings, reproduced the four files above and passed the installed browser and CLI checks. The optional v6 checkout was absent in these isolated source directories.

| Node | npm | Tests passed | Failed or skipped | Tarball bytes |
| --- | --- | ---: | ---: | ---: |
| 22.13.0 | 10.9.2 | 1,092 | 0 | 159,613 |
| 24.24.0 | 11.21.3 | 1,092 | 0 | 159,613 |
| 26.15.0 | 11.21.3 | 1,092 | 0 | 159,613 |

The [input check](../scripts/check-input.mjs) uses five generated HTML lessons at 960, 390 and 320 CSS pixels in each browser. It sends keyboard events to the rectangle slider, drags a triangle vertex and the initial point of the Lorenz system during playback, orbits the torus and opens each visible proof reason. It records the final pointer event separately because some browser drivers round its position to an integer pixel. To repeat the check on a trusted extraction of the signed-off lesson set, pass its directory after the engine name.

The inspector check installs the package in a separate project. It loads the compact JSON files from the previous step, seeks forward and back, and checks the two directions of the source map. `--benchmark` also measures the four [editor workloads](STUDIO.md#edit-latency) in the installed Studio. Run it before starting the video renders. The second invocation with `--formatted` writes multiline JSON under `output/v2/lessons/studio/` using the development copy of Prettier. It opens every file through Studio's file picker, checks the text selection, line number and highlighted artwork, then records each digest in a separate report. It also measures 40 native changes to the fixed number label per study after six warm-ups. The archive builder checks the original measurements and requires all 36 formatted files to round-trip to their exact compact originals.

The [ruler check](../scripts/check-raster-ink.mjs) generates PNGs at 120 and 60 fps in both themes. The render archive includes all 960 marker positions at the higher rate in `ink/report.json`. Its `ink/` subdirectories hold 42 full-size frames. They include the three frames centred on each turn, every tick crossing that falls within the half-open video interval and the last frame of each sequence. The second invocation exports the same drawing as editable JSON, offline HTML, H.264 on dark paper and VP9 on light paper. Both movies run at 1920 × 1080 and 120 fps. Open `ink/uniform.html` in a browser or `ink/uniform.json` in Studio. The decoded measurements and presentation timestamps go in `ink/video.json`. See [the construction](MOTION.md#a-ruler-for-the-pen) and [the measurements](../gallery/performance/README.md#positions-in-the-exported-images).

The replay check captures all 600 frames twice in separate Chromium sessions, first through the explicit PNG option and then through the automatic fallback when the encoder is unavailable. It compares the SHA-256 hashes, the eight interactive screenshots and the [cover frame](cover.png) at 8.2 seconds. It also compares both movies against every lossless frame by index. The two PNG sequences matched in full on the release machine. The minimum decoded RGB SSIM over the ten seconds was 0.995761 for H.264 and 0.995216 for VP9. The render archive includes the frame hashes and both score sequences in `demo-replay.json`.

Reproducibility here refers to captures with the same inputs, engine and browser environment. Lossy encoders can change pixels even for similar inputs. During development, two different builds had equal sampled PNGs and equal decoded WebM frames, while their last 51 decoded H.264 frames differed. For file identity, use the release checksums.

The optional `--preflight` command checks that the tarball, browser bundle, lessons, editor measurements, examples and render inputs agree before the long film export starts. It leaves the output directory unchanged. The full archive command repeats these checks and also verifies every movie. If you kept several review passes, supply their names in chronological order in place of `current` in both commands. Only the last pass must match the published gallery. Earlier reviews retain their original results.

The film check renders one scene at a time. A completed film can be reused only when the package, tape, telemetry and movie digests agree. Every rerun checks the video streams and decoded frames again. After a package change, use a fresh output tree.

The playback check opens each standalone lesson offline and seeks from frame 599 down to frame 0. It checks the layout and captures the full image at every step. It then compares the decoded H.264 file with those captures in frame order. The `--follow` option can run this second check while the CLI renders subsequent movies. It waits for each completed movie and checks the file digest before comparing it. The render archive's `playback/` folder contains the frame hashes, box counts, minimum text contrast and RGB similarity measurements. Frame numbers are zero-based. Frame 300 occurs at exactly 5 seconds.

The transition check decodes each movie to 480 × 270 grayscale images. For each frame after the first it sums the absolute pixel differences from the previous frame. It picks the highest sum, the largest excess above the mean of the two neighboring sums and the lowest RGB SSIM score from the playback check. It chooses the earliest frame in a tie. Each triplet is centred on the chosen frame where possible, with the interval shifted inwards at a boundary. The check accepts `--follow` while the playback check runs. Start with fresh output folders when using the two follow modes.

The tile check decodes each distinct selected frame directly from the film and compares its RGB bytes with the corresponding rectangle in the nine-frame sheet. To verify trusted extractions of the release archives with the development tools installed, run these commands from the checkout.

```sh
node scripts/check-tiles.mjs /path/to/films /path/to/renders
node scripts/check-review.mjs /path/to/renders --films
```

The initial viewer generated by `scripts/review.mjs` only requires a gallery render. The archive builder adds the Film view and includes its source measurements and images in the ZIP.

The Chromium checks for the global bundle and individual lessons compare complete PNGs and boxes at all nine sample times in each theme. The [three-engine check](../scripts/check-browsers.mjs) additionally measures the player in Chromium, Firefox and WebKit, checks the selected tokens, the visible highlight and the LaTeX copy payload and opens local files with HTTP blocked. It compares label counts and checks the layout in each engine independently. The first film check compares the eight gallery samples before the excluded end of each movie. The second covers all 21,600 video frames. It uses RGB structural similarity (SSIM) after decoding with accurate rounding. The threshold of 0.96 is a project regression check. Scores depend on the source material and are no substitute for viewing the animation.

The archive builder checks the reports, the source tapes, the final PNG hashes and the membership and integrity of every ZIP. To include older review folders, list their names in chronological order in place of `current`. The last folder must match the final masters and pass all numerical checks. Earlier reports preserve the problems found during review. See the [visual review](../gallery/VISUAL_AUDIT_V2.md) for the changes prompted by the images. None of these commands publish a package or create a tag.

## Check Lyran.AI before publishing

`npm run verify:downstream` packs this checkout into a temporary directory and runs Lyran.AI against the candidate. It reads `~/dev/lyran-ai` (or `--lyran-ai <dir>`, or `LYRAN_AI_DIR`) and never writes to it. The sources are copied into a temporary harness. `portable-tapes`, `drizzle` and `audit` are linked read only, and so is every installed dependency except `lyranim`, which is the extracted candidate. The script then runs:

1. the Lyran.AI type check (`tsc --noEmit`),
2. every Lyran.AI test that imports `lyranim`,
3. a candidate contract test. It checks the capability manifest and that every catalogued export resolves with the same identity as the root entry. It also round-trips up to 12 v6 portable tapes through `adaptTape`, `encodeScene` and `decodeScene`, and checks the declared permalink codec.

A failing step is run again against the published `lyranim` installed in Lyran.AI. The report then classifies it as a regression or as pre-existing. The run fails on any regression, or if the installed package in Lyran.AI changed during the run. The report is written to `output/verify-downstream/report.json`. Use `--tarball <file>` to test a downloaded archive, `--keep` to keep the harness and `--require` to fail when Lyran.AI is absent. Without `--require`, a missing Lyran.AI checkout makes the run a no-op.

After a successful trusted publish, `release-npm.yml` sends a `repository_dispatch` event, `lyranim_published`, to `parvardi/lyran-ai`. Its `client_payload` is `{ version, tag, capabilitiesSchemaVersion }`, and the schema version is read from the published archive. The step runs only when the `LYRAN_AI_DISPATCH_TOKEN` secret is set. It is `continue-on-error`, so a failed notification never fails the release.
