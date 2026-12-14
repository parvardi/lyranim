# Lyranim 2.1.0 visual audit

[Studio](https://parvardi.github.io/lyranim/) · [36 studies](https://parvardi.github.io/lyranim/#showcase) · [Embeds](https://parvardi.github.io/lyranim/embed.html) · [Manuscript](https://parvardi.github.io/lyranim/manuscript/) · [PNG evidence](https://github.com/parvardi/lyranim/releases/download/v2.1.0/lyranim-visual-review-2.1.0.zip) · [2.0 gallery audit](VISUAL_AUDIT_V2.md)

## What was inspected

The public editor opens on a draggable cubic Bézier construction. I examined Playwright PNGs on macOS with Chromium from Playwright 1.63.0. Desktop, tablet and phone viewports were 1440 × 980, 768 × 1024 and 375 × 812 CSS pixels. I used full-page captures for long pages and inspected the code and player panes, filters, dialogs, both themes, classroom scroll and the bottoms of the embed and manuscript pages. Each capture has a SHA-256 in its pass report. The [review runner](../scripts/review-site.mjs) writes its PNGs and `audit.json` under `output/v2.1/visual/<pass>/`.

| Pass | PNGs | Observation and action |
| --- | ---: | --- |
| 1 | 21 | The initial curve occupied too little of the frame. Its equation was hard to read at phone width. A magnifier inherited the search field border. Audio metadata loading was canceled once per width. I enlarged the control polygon, increased the equation to 32 logical px, scoped the search icon and loaded the short audio sample in full. |
| 2 | 21 | The hero and audio worked at all widths. The original 204 × 186 gallery thumbnails looked soft and a stretched circular construction looked elliptical. I replaced the sprite in the public site with 36 independently cropped 640 × 560 WebP illustrations. The renderer now scales both axes uniformly and pads wide boards with the scene paper. I adjusted the crop of study 14 and inspected the complete poster set. |
| 3 | 27 | Added chooser and detached classroom captures. The geometry check flagged 2 desktop, 2 tablet and 3 phone intersections between scrolling chooser rows and the fixed example entry. Pressing Enter could also reopen the dialog. I moved the example into the list and fixed keyboard submission. The phone classroom hid both sides of the board. I added a fitted outer viewer and an explicit native-width control. |
| 4 | 27 | The chooser was clear. The fitted classroom image showed the starter instead of the selected nine-point circle. Moving the viewport into a wrapper had reset its scroll position. I restored the original offset and added assertions for study 13 at 7,020 logical px, return to live and the round trip through 100% scale. |
| 5 | 27 | Inspected both themes and the classroom again. The previous board is readable while detached. The active board and the live button are distinct, and the border of the paper stays inside the phone. The export choices and TypeScript source remain accessible with the preview first on narrow screens. |
| 6 | 27 | Inspected direct downloads of the complete TeX manifest and audit JSON in the offline manuscript. Source formatting had introduced a blank line inside the embed snippet on phones. I kept the script on one source line with natural display wrapping, linked the wheel and added a command-copy button. |
| 7 | 27 | Rebuilt and inspected the final Studio, showcase, warm paper, export drawer, chooser, classroom, TypeScript example, embeds and manuscript at all three widths. Rechecked all five copied examples and both offline manifest downloads against their sources. No overlap, clipping, formula, contrast or resource errors were reported. |
| 8 | 27 | Extended the layout checks below 375 px. At 320–364 px, Inspect and Expand shared 2 px of their hit areas. I removed the excess margin and shortened the preview label to “Live” at the narrowest widths. I rechecked the full set of screenshots, the 320 px phone and four fully loaded poster grids. |
| 9 | 27 | A full-page capture taken after scrolling could show the offscreen “Skip to preview” link over a diagram. I hid the link until keyboard focus and made it focus the preview without replacing the scene fragment. I checked Tab and Enter on both local base paths, repeated the capture set and compared it with pass 8. |
| 10 | 27 | On an emulated 375 px touch screen a 24 px drag stopped after 13.33 px. Chromium started a native pan on the SVG path. I confined pan cancellation to draggable handles and kept Classroom following during a drag. I rechecked the screenshots at all three widths, the two themes, the 320 px layout and the distinction between dragging a point and scrolling a board. |
| Switch diagnostic | 27 | The screenshots were clear after each theme change. A check during the click itself found 72 low-contrast captions in each direction at each width. The card background faded for 120 ms while the text changed immediately. The ZIP retains this run in `switch-repro`. |
| 11 | 27 | I removed the card transition and made the text and background switch together. I rechecked the full pages, dialogs, light and dark editor, classroom and gallery. All 432 caption checks passed at the moment of switching. CI repeats them in addition to the settled captures. |

## Final measurements

| Check | Scope | Result |
| --- | --- | --- |
| Public layout | 27 captures, both themes, normal and shadow DOM | 0 overlapping controls, 0 clipped controls or formulas, 0 horizontal page overflows |
| All scenes | 36 studies × 2 themes × 2 modes × 4 widths (320, 375, 768 and 1440 px) | 576 layouts, 0 issues |
| Studio divider | 36 viewport widths from 320 to 1920 px, with source width set to 27%, 37% and 60% | 108 toolbar checks, 0 issues |
| WCAG AA text contrast | axe-core and composite foreground/background measurements on 6,724 text elements across captures | 0 failures, lowest measured ratio 5.66 to 1 |
| Theme changes | 36 cards × 2 labels × 2 directions × 3 widths | 432 checks, 0 failures |
| Classroom | 37 consecutive 960 × 540 blocks including the starter | Wheel and touch detachment, return to live and narrow-screen fit passed |
| Keyframes | 36 studies × 2 themes × 9 times | 648 frames, 0 collisions, clipping, contrast or broken-math errors, minimum text ratio 5.1497 to 1 |
| Offline Web Component | 648 frames inside a page with conflicting host styles | 7,262 text boxes measured and all screenshots identical to the reference renders |
| Painted backgrounds | 477,990 samples behind 18,966 visible text fragments | 0 samples below 4.5 to 1, minimum 5.1497 to 1 |
| Standard tape audit | All 36 studies in both themes | 2,820 frame checks, 0 failures |
| Dense tape audit | 24 fps and all stepped slider values in both themes | 33,844 frame checks, 0 failures |
| Bézier starter | Both themes and every step of `t` | 490 checks, 0 failures, minimum text ratio 6.36 to 1 |
| Manuscript | 4 figures in both themes and every slider step | 1,076 checks, 0 failures, 32 round-tripped formula labels |
| Relative deployment | `/lyranim/` and `/` | 144 scene, theme and mode combinations per base, 134 resources with HTTP 200 per base and 0 console or network errors |

Axe returned 2,364 passing text targets and 1,641 targets for further review. Transformed KaTeX and syntax highlighting behind a transparent editor complicate its background inference. The complementary check reads computed foregrounds and recursively composites CSS backgrounds through shadow hosts. The thresholds are 4.5 to 1 for ordinary text and 3 to 1 for large text. The engine separately measures rendered formula bounds and math contrast. These checks cover the sampled layouts and text contrast. They do not certify every accessibility criterion or arbitrary user-authored geometry.

I also examined all 24 gallery review sheets in `gallery/renders/reviews/v21/`. The original sheets show 15%, 45%, 75% and 100% in each study’s authored theme. The two-theme strips show 10%, 30%, 50%, 70%, 90% and 100%. The full set has nine distinct times per theme. Check the animated studies themselves for intermediate behavior. Scrollable source panes and the explicitly detached viewport have intentionally offscreen content.

## Interaction and timing

The [touch check](../scripts/check-touch.mjs) sends a contact through nine positions in mobile Chromium at 2× device scale. At 320, 375 and 768 px I measured the final position of the Bézier handle within 0.001 CSS px of its target in both modes. The test also scrubs a slider, reloads the shared state, swipes away from the nine-point circle and returns to the live board. These measurements use emulated touch input.

The [route check](../scripts/check-web.mjs) clicks real handles, drags the cubic, adjusts the slider, mouse-selects part of a formula, locates source statements, runs the isolated TypeScript example and reloads shared state. A shared TypeScript draft stays inert until Run. The check exercises five exports, each study’s link and its TeX, standalone HTML and element export. It opens a standalone lesson with networking disabled, renders both Python display paths, seeks the audio by clicking words in both directions and visits each upgraded figure.

The [live-edit benchmark](../scripts/benchmark-web.mjs) changes text inside the Bézier equation, verifies that the new label reached the preview and forces layout of that formula. It measures from dispatch of the input event. Each language has 10 warm-up edits and 100 timed edits. The initial download, worker start after the first explicit Run and display refresh interval are outside edit latency.

| Language | Median | 95th percentile | Maximum |
| --- | ---: | ---: | ---: |
| TikZ | 5.7 ms | 6.6 ms | 7.7 ms |
| DSL | 5.6 ms | 6.1 ms | 6.8 ms |
| TypeScript | 7.9 ms | 8.6 ms | 11.8 ms |

These are local measurements on the release build. Device load, source size, worker startup and the number of mathematical objects affect timing. Scene changes load complete lessons and are measured separately by the route check.

## Notebook follow-up

After publication I executed the unmodified [release notebook](https://github.com/parvardi/lyranim/releases/download/v2.1.0/lyranim.ipynb) in an isolated Jupyter kernel with its own wheel install. The equations passed their bounds checks, but a separate screenshot of both outputs showed part of the playback bar below the fold in a 944 × 560 cell. The [hosted autoloader](https://parvardi.github.io/lyranim/lyranim-autoload.global.js) now reserves space for the controls and fits the picture into the remaining height in single-player notebook frames. This keeps the original logical coordinates.

I checked the same two cell outputs across nine resizes in Chromium, WebKit and Firefox. All 54 measurements kept the controls visible, the 16:9 aspect ratio intact and the board within one CSS pixel of its intended dimensions. The [route check](../scripts/check-web.mjs) also measures each notebook output after five width changes. For offline use the [Python guide](../python/README.md) describes both the hosted script and the original versioned archive.

## Reproduce

```sh
npm ci
npx playwright install chromium
npm test
npm run test:python
npm run build
npm run review:site -- local
node scripts/check-responsive.mjs
npm run benchmark:web
npm run check:web
npm run audit -- --both-themes
node scripts/lyranim.mjs audit --both-themes --all-sliders --fps 24
node scripts/lyranim.mjs audit site/hero.tex --both-themes --all-sliders --fps 24
LYRANIM_PASS=v21 npm run render:gallery
node scripts/check-embed.mjs
node scripts/check-contrast.mjs
npm run check:manuscript
node scripts/check-tex.mjs
```

The final two checks use pdfLaTeX on reviewed project material. The manuscript check compiles the source, four exported figures and the four-page manifest with shell escape disabled. The TeX sweep covers 42 cases. I also compiled all 36 actual browser downloads at the selected study frames and the modified Bézier diagram. The [optional read-only bridge](../docs/BRIDGE.md) rechecked 3,032 portable chapters against the adjacent checkout and verified unchanged input and hosting hashes.
