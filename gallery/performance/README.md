# Timing measurements for 2.0.0

I ran the three commands below separately on macOS 26.6.2 arm64 with Node 22.23.5 and Playwright 1.63.0's Chromium headless shell 153.0.8010.12. The files in this directory contain the original command output. For benchmark definitions and limitations see [Motion](../../docs/MOTION.md#timing-protocol) and [Studio](../../docs/STUDIO.md#edit-latency).

```sh
npm run benchmark
npm run benchmark -- --gallery --both-themes
npm run benchmark:studio
```

See the release measurements for the [player](#pass-17-on-the-release-package) and [Studio](#pass-17-in-studio). Earlier results below show how timings changed during development.

## Player

The tests keep 240 callbacks per workload after 20 warm-ups. They measure the time between successive animation callbacks and the synchronous handler cost. The default run is paced at about 60 Hz. The uncapped run disables frame pacing to measure available computation and compositing time on this host. Neither run measures the refresh rate of another screen.

| Workload | Default p95 interval | Uncapped p95 interval | Uncapped p95 handler |
| --- | ---: | ---: | ---: |
| Triangle redraw | 17.2 ms | 2.6 ms | 1.2 ms |
| Drag during playback | 17.4 ms | 1.7 ms | 0.2 ms |
| Slider during playback | 17.8 ms | 0.4 ms | 0.1 ms |
| Fraction transform | 17.8 ms | 0.3 ms | 0.1 ms |

See [all eight runs](interactions.txt). Values round to 0.1 ms. The slider handler was below the browser timer's resolution in most samples. The maximum p95 interval among these four uncapped runs was 2.6 ms.

I measured all [72 study and theme pairs](studies.txt) on engine commit `037fec2`. The lowest mean throughput was 219.92 callbacks per second (22, Obsidian Cinema). The highest p95 interval was 5.7 ms (31, Warm Monograph). The highest p95 handler cost was 2.8 ms (22, Obsidian Cinema). The full sweep contains 17,280 measured intervals. All 72 runs met both timing tests and the throughput test. I took this measurement alongside the expanded editor benchmark below. The one-minute system load average on the ten-core host was 10.40 shortly before the first command and 6.29 when the last one finished.

### Pass 14 after the compositing change

I measured [the four interactions](pass-14-interactions.txt) on `39acf20` after the compositing change. The paced runs averaged 60.0 callbacks per second. Each uncapped run passed the 60 callbacks per second and 8 ms p95 tests.

| Workload | Default p95 interval | Uncapped p95 interval | Uncapped p95 handler |
| --- | ---: | ---: | ---: |
| Triangle redraw | 16.8 ms | 4.3 ms | 2.3 ms |
| Drag during playback | 18.4 ms | 3.7 ms | 0.5 ms |
| Slider during playback | 18.3 ms | 0.9 ms | 0.1 ms |
| Fraction transform | 18.2 ms | 0.5 ms | 0.1 ms |

I ran the complete study sweep three times on this build. Each measurement below covers all 17,280 intervals. The one-minute load averages recorded shortly after each sweep on this ten-core host were 16.11, 16.69 and 16.39.

| Sweep | Lowest mean rate | Highest p95 interval | Highest p95 handler | Pairs meeting all three targets |
| --- | ---: | ---: | ---: | ---: |
| [First](pass-14-load-a.txt) | 190.28/s | 8.1 ms | 4.4 ms | 71 of 72 |
| [Second](pass-14-load-b.txt) | 157.09/s | 10.4 ms | 5.6 ms | 69 of 72 |
| [Third](pass-14-studies.txt) | 201.06/s | 7.8 ms | 4.0 ms | 72 of 72 |

The first miss was the torus in Warm Monograph. On the second sweep the dark saddle and both tori exceeded the interval target. Between the second and third sweeps I timed the mesh scenes separately in Chromium. Inside a callback, 100 synchronous seeks averaged 0.927 ms for the saddle and 2.093 ms for the torus. This excludes paint and the wait for the next callback. In the third sweep the slowest interval p95 was the Lorenz attractor in Warm Monograph. The code and test settings stayed the same throughout. These measurements show a full passing run and how much frame delivery can vary on a shared machine.

### Pass 15 after changing the stroke lighting

I measured engine `eb6192f` after changing the pen and edge lighting. I stopped the video jobs before testing. In the [full sweep](pass-15-studies.txt), all 72 pairs passed. The slowest average was 232.04 callbacks per second for the torus in Obsidian Cinema. The highest p95 interval was 5.4 ms for the Lorenz attractor in Warm Monograph. The highest handler p95 was 2.6 ms for the dark torus. This covers 17,280 uncapped callback intervals. The one-minute system load average shortly after the sweep was 5.67.

The [interaction runs](pass-15-interactions.txt) used the same pacing settings as pass 14. The four display-paced rates were between 59.98 and 60.03 callbacks per second. Uncapped throughput ranged from 530 to 6,916 callbacks per second on these smaller scenes.

| Workload | Default p95 interval | Uncapped p95 interval | Uncapped p95 handler |
| --- | ---: | ---: | ---: |
| Triangle redraw | 18.2 ms | 2.3 ms | 1.2 ms |
| Drag during playback | 17.6 ms | 1.6 ms | 0.2 ms |
| Slider during playback | 16.9 ms | 0.4 ms | Below timer resolution |
| Fraction transform | 18.3 ms | 0.3 ms | 0.1 ms |

### Pass 16 after changing the v6 palette

The engine in this pass is `383ea83`. I ran the [interactions](pass-16-interactions-a.txt) and [all studies](pass-16-studies-a.txt), checked the editor and profiled the two heaviest surfaces. I then repeated the [interactions](pass-16-interactions-b.txt) and the [full gallery sweep](pass-16-studies-b.txt). Both sweeps used the same player bytes, warm-ups, controls and sample counts, with the movie jobs stopped. Each contains 17,280 uncapped intervals.

| 72 study and theme pairs | Lowest mean rate | Highest p95 interval | Highest p95 handler | Pairs meeting all three targets |
| --- | ---: | ---: | ---: | ---: |
| First | 185.50 per second | 9.4 ms | 5.1 ms | 69 |
| Repeat | 199.22 per second | 6.4 ms | 3.3 ms | 72 |

On the first run the interval p95 exceeded 8 ms for the torus in Obsidian Cinema (8.6 ms) and for the saddle (8.7 ms) and torus (9.4 ms) in Warm Monograph. On the repeat the light torus had the longest p95 interval. The largest handler p95 was for the light wave field. The one-minute load averages near the end of the two runs were 16.14 and 17.15. The measurements establish variability on the same machine. They do not isolate its cause.

Both sets of interaction tests passed. On the repeat the display-paced rates were between 59.98 and 60.01 callbacks per second.

| Interaction | First uncapped p95 | Repeat uncapped p95 | Repeat handler p95, uncapped | Repeat p95 at default pacing |
| --- | ---: | ---: | ---: | ---: |
| Triangle redraw | 5.3 ms | 3.0 ms | 1.4 ms | 18.5 ms |
| Drag during playback | 3.5 ms | 2.3 ms | 0.3 ms | 18.5 ms |
| Slider during playback | 1.0 ms | 0.6 ms | 0.1 ms | 17.3 ms |
| Fraction transform | 0.5 ms | 0.3 ms | 0.1 ms | 18.2 ms |

To investigate those three long p95 intervals, I used the [surface diagnostic](../../scripts/check-surface-cost.mjs) on 21 and 22 with 31 for comparison. It collects Chrome timeline events over 240 seeks, then stops tracing and measures six blocks of 60 calls to each function. The timed functions overlap. For example, seeking to a new torus pose includes computing the visibility of the winding. Adding their times would count some work twice.

The [first trace](pass-16-surfaces.txt) ended with 628 path elements for the saddle and 508 for the torus. In Warm Monograph the mean time attributed to Paint events was 0.365 and 0.330 ms per frame, respectively. In the separate function timings, the median of the last five blocks for the light torus was 2.045 ms per seek, 0.278 ms to project and sort the mesh and 0.898 ms for the winding. The [second trace](pass-16-encoding.txt) ran while exporting movies. Its largest p95 interval was 7.7 ms on the dark torus. The traces include instrumentation overhead. The two complete sweeps above are the measurements for pass 16.

### Pass 17 on the release package

I tested the engine from `c548ead` after the changes to TikZ coordinates and the package layout. I ran the [interactions](pass-17-interactions.txt), [full gallery](pass-17-studies.txt) and [editor](#pass-17-in-studio) in succession, before starting the video renders. The 72 study and theme runs covered 17,280 measured intervals. All 72 met the 60 callbacks per second and both 8 ms p95 targets.

The lowest mean rate was 214.73 callbacks per second for the torus (22). The largest p95 interval was 5.6 ms for the saddle (21). The largest p95 handler time was 3.2 ms for the Möbius walk (26). These three measurements were all in Warm Monograph.

| Interaction | Default average per second | Default p95 | Uncapped p95 | Uncapped handler p95 |
| --- | ---: | ---: | ---: | ---: |
| Triangle redraw | 60.00 | 18.1 ms | 2.5 ms | 1.2 ms |
| Drag during playback | 60.02 | 18.4 ms | 1.7 ms | 0.2 ms |
| Slider during playback | 60.00 | 17.6 ms | 0.4 ms | below timer resolution |
| Fraction transform | 60.03 | 18.0 ms | 0.2 ms | 0.1 ms |

The default intervals include the wait for the next display tick. A fast handler can still give a long interval when the display, browser or host delays the next callback.

### Effect of host load

On the [earlier build under load](pass-10-loaded.txt) eight runs in 21, 22, 26 and 31 failed the 8 ms interval test, with a worst p95 of 12.4 ms. A [second run on that same build](pass-10.txt) passed with a maximum p95 of 5.4 ms. CPU availability and power management can affect callback timing. I ran the new optimizations after both measurements. See the [visual comparison](../VISUAL_AUDIT_V2.md#pass-11--geometry-and-rendering-cost) for geometry and image checks.

For pass 11, engine commit `b170f14`, the 72 study runs had a maximum p95 interval of 5.2 ms and a minimum average throughput of 229.75 callbacks per second. See [interactions](pass-11-interactions.txt), [studies](pass-11-studies.txt) and [Studio](pass-11-studio.txt).

On pass 12, four study runs missed the p95 interval target, both themes of 21 and 22. The maximum p95 was 9.8 ms. See [interactions](pass-12-interactions.txt), [studies](pass-12-studies.txt) and [Studio](pass-12-studio.txt). After that run I reduced the degree of the torus visibility polynomial and removed temporary allocations for complete paths and curve subdivisions.

I also compared the two builds in the same Chromium process, alternating which build ran first. Each block sought 100 positions from 0 through 10 seconds. The lower median of eight timed blocks after two warm-ups went from 2.237 to 2.052 ms per seek for the torus and from 0.960 to 0.941 ms for the saddle. These are synchronous times within a single callback. They exclude paint. Variation in machine load is larger than these differences, so I use the complete callback sweeps as the release test.

With those changes in place I ran the same pass 13 renderer twice. The [first interaction run](pass-13-interactions.txt) and [first study sweep](pass-13-studies.txt) also passed. That sweep had a maximum p95 interval of 7.9 ms, a slowest average of 187.51 callbacks per second and a maximum p95 handler of 4.3 ms. The one-minute load average was 20.29 before those tests and 17.76 during the [first Studio run](pass-13-studio.txt). The second measurement in the first table on this page used the same player bytes. The editor changed between runs.

### Compositing selectable math

The [layer check](../../scripts/check-compositor.mjs) uses a 960 × 540 page at device scale two, without visible controls. It runs a fraction, distribution, substitution, matrix row exchange, scripts, nested fractions, marked terms and a highlighted rewrite. The clock stays within the match during measurement. It samples 240 interior times in both directions per example. The check measures layout independently of the JavaScript geometry-read counters.

The [previous bundle](compositor-before.txt) had all 39 moving terms on separate compositor layers. It still triggered 19 layouts and 217 paint events in 3,840 updates. The fraction trace showed a partial layout of the line containing the arriving operator when its opacity reached one. Keeping fading spans composited for the whole cue eliminated the layout. The [updated trace](compositor.txt) shows all 39 terms on layers, with zero layouts, zero paint events and only style mutations to the formula. Style recalculation still occurs. I repeated the trace on [pass 15](pass-15-compositor.txt), [pass 16](pass-16-compositor.txt) and [pass 17](pass-17-compositor.txt). Each covered 3,840 updates with 39 composited terms and zero layout and paint events.

## Editor

The [400 measured editor changes](studio.txt) start at the input event and end after a font-ready mount and a forced geometry read. Each scenario gets 10 warm-up edits before the 100 timed edits. The reported latency excludes startup and display scan-out. Node prints a development notice when Studio first uses its built-in TypeScript transformer.

| Language | Median | p95 | Maximum |
| --- | ---: | ---: | ---: |
| TikZ | 3.1 ms | 3.7 ms | 3.9 ms |
| TypeScript, change a formula | 3.3 ms | 4.7 ms | 5.2 ms |
| JSON | 6.3 ms | 6.8 ms | 7.2 ms |
| TypeScript, change a declaration | 4.8 ms | 5.6 ms | 7.2 ms |

The first Studio run on pass 13 had a TypeScript p95 of 21.7 ms and a maximum of 50.9 ms. A separate instrumented run with 400 changes timed the transform request, the sandbox worker and the player mount. The two edits at or above 25 ms spent 21.9 and 27.2 ms on the loopback transform. Studio can now reuse a matching type erasure for ordinary string edits. I repeated the trace with 200 alternating edits and 200 distinct formula values. The maximum was 4.7 ms. These runs took place under different system loads. The expanded benchmark therefore counts actual transform requests as well. It saw zero extra requests during the formula test and all 110 expected requests during the declaration test. Every edit still ran the program in the sandbox and required a change on screen.

### Checking the packaged editor

At commit `af1a441` Studio began bringing the selected source into view on long lines. I measured both the [installed package](installed-studio.txt) and the [source checkout](release-studio.txt) after that change. They use the [same four edits](../../scripts/measure-edits.mjs) and a fresh editor in each run. The table covers 400 timed changes in each environment. The slowest edit across both runs took 20.7 ms. These are observations on the release machine.

| Edit | Installed p95 | Installed maximum | Source p95 | Source maximum |
| --- | ---: | ---: | ---: | ---: |
| TikZ | 6.5 ms | 8.5 ms | 7.0 ms | 8.6 ms |
| TypeScript formula | 5.5 ms | 6.2 ms | 4.1 ms | 5.4 ms |
| JSON | 11.9 ms | 16.1 ms | 10.1 ms | 15.0 ms |
| TypeScript declaration | 8.0 ms | 12.5 ms | 9.3 ms | 20.7 ms |

I also used the [installed inspector](../../scripts/check-inspector.mjs) to open each of the 36 compact JSON lessons. At 1, 5, 9 and again 1 second I moved the cursor to every displayed source item. The player highlighted the corresponding item [3,683 times](inspector.txt). Several items generate more than one piece of ink, for a total of 12,086 rendered elements across the 144 frames.

I clicked a formula and a path in every frame. The first version of the click test often picked a separator simply because it came last. I repeated the check with priority given to shapes spanning both axes. In 139 frames the path spanned more than two logical pixels in each direction. In the five remaining frames in 24 and 28 it was a vertical rule. Each of the 288 mouse clicks selected the expected object in the JSON. An independent text range check confirmed that the start of each selection was visible to the right of the line numbers.

### Editing complete lessons

The [next installed run](before-labels-installed.txt) included a 49.8 ms outlier on a JSON equation. The [checkout run](before-labels-source.txt) had a maximum of 7.0 ms. I then measured edits in larger multiline documents. In a diagnostic run, rebuilding the inversion example for a two-character label edit took a median 643 ms. About 600 ms went into mounting the player and computing its label paths. Syntax highlighting alone took a median 55.7 ms in the phase example.

I limited highlighting to a window of rows and added a [narrow path for fixed labels](../../docs/STUDIO.md#edit-latency). The first multiline test also caught horizontal drift when the widest line was outside that window. Studio now reserves the hidden width. A regression test scrolls by more than 2,000 pixels and compares the text and syntax layers.

After this work I timed the [installed editor](labels-installed.txt), [multiline drafts](labels-multiline.txt) and [source build](labels-source.txt). A separate test showed that packing only the shortest declaration comments lost unit hints. After restoring them I ran all three checks again on the build preceding pass 14. These are the results of that [installation](verified-installed.txt) and [checkout](verified-source.txt).

| Edit | Installed p95 | Installed maximum | Source p95 | Source maximum |
| --- | ---: | ---: | ---: | ---: |
| TikZ | 6.7 ms | 8.0 ms | 3.7 ms | 6.6 ms |
| TypeScript formula | 5.2 ms | 5.6 ms | 3.6 ms | 4.0 ms |
| JSON | 2.8 ms | 6.0 ms | 2.6 ms | 2.9 ms |
| TypeScript declaration | 9.6 ms | 11.5 ms | 5.1 ms | 5.4 ms |

For the [36 formatted lessons](verified-multiline.txt), I used Studio's file picker, repeated all 3,683 source selections and 288 canvas clicks, then edited the two-character study number with Chromium's native text insertion command. Each measurement began with the input event and required a changed, visible label in the same player. Each file got six warm-ups and 40 measured edits. All 1,440 completed in under 25 ms. Across the full sample the median was 1.8 ms, p95 was 5.2 ms and the maximum was 10.7 ms. The highest individual study p95 was 8.1 ms. The inversion example had a median of 2.2 ms and the 7,051-line phase example had a median of 7.7 ms.

The [lesson archive](../../docs/RELEASE.md) includes the individual measurements, including warm-ups, in `studio-report.json`. These timings apply to the tested changes on this host. A structural edit can still require a new simulation, typesetting pass or full layout plan.

### Pass 14 after the layer change

On `39acf20` I repeated the [installed](pass-14-installed.txt) and [source](pass-14-source.txt) runs. Each includes 400 edits. In both environments the formula edits used the existing type erasure and the declaration test required 110 transformations including warm-ups.

| Edit | Installed p95 | Installed maximum | Source p95 | Source maximum |
| --- | ---: | ---: | ---: | ---: |
| TikZ | 3.7 ms | 4.1 ms | 3.8 ms | 7.6 ms |
| TypeScript formula | 5.1 ms | 6.1 ms | 5.4 ms | 7.7 ms |
| JSON | 2.7 ms | 3.3 ms | 5.1 ms | 6.5 ms |
| TypeScript declaration | 7.2 ms | 8.3 ms | 7.1 ms | 8.3 ms |

The [formatted lessons](pass-14-multiline.txt) gave a median of 2.0 ms, a p95 of 5.4 ms and a maximum of 9.1 ms across 1,440 native changes to the study number. The 7,051-line phase lesson had the highest individual p95 at 8.6 ms. I also repeated the 3,683 source selections and 288 artwork clicks on both the formatted and compact sets. In each set the 144 inspected frames contained 12,086 rendered elements.

### Pass 15 in Studio

I ran the four standard workloads on `eb6192f` in the [installed editor](pass-15-installed.txt) and [source checkout](pass-15-source.txt). The times below cover 100 edits per cell pair. Every declaration change required a new TypeScript transformation. The 800 timed edits all finished in under 25 ms.

| Edit | Installed p95 | Installed maximum | Source p95 | Source maximum |
| --- | ---: | ---: | ---: | ---: |
| TikZ | 4.1 ms | 5.4 ms | 3.5 ms | 3.9 ms |
| TypeScript formula | 5.2 ms | 6.3 ms | 3.6 ms | 4.2 ms |
| JSON | 2.7 ms | 2.9 ms | 2.6 ms | 2.9 ms |
| TypeScript declaration | 7.0 ms | 8.6 ms | 8.7 ms | 10.5 ms |

I loaded the compact and multiline versions of all 36 lessons from the installed package. Each complete run inspected 12,087 rendered elements across 144 frames, checked 3,683 source selections and clicked 288 paths and labels. I timed 40 native edits per study after six warm-ups. I repeated the full multiline test because one change in 05 took 53.2 ms. The edits before and after that one took 2.8 ms and 8.8 ms. On the repeat the slowest change in 05 took 2.1 ms. I could not establish the cause of the outlier. The package checksum, sources, inspector results and test settings stayed the same.

| 1,440 changes per run | Median | p95 | Maximum | Highest individual study p95 | Changes at or above 25 ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| [First](pass-15-multiline-a.txt) | 1.9 ms | 6.6 ms | 53.2 ms | 12.4 ms | 1 |
| [Repeat](pass-15-multiline-b.txt) | 1.7 ms | 5.2 ms | 8.6 ms | 8.4 ms | 0 |

The [first recording](pass-15-native-a.json) and [second recording](pass-15-native-b.json) include every sample, including the slow edit. These results support a p95 target for the stated edits. They cannot guarantee a maximum time on every keystroke.

### Pass 16 in Studio

I measured the [installed package](pass-16-installed.txt) and the [source checkout](pass-16-source.txt) with the same 100 changes per scenario. All 800 measured changes completed in under 25 ms. The two declaration tests sent 110 TypeScript transform requests each, including warm-ups. Editing the formula inside the string made no additional transform requests.

| Edit | Installed p95 | Installed maximum | Source p95 | Source maximum |
| --- | ---: | ---: | ---: | ---: |
| TikZ | 3.5 ms | 3.9 ms | 4.1 ms | 5.2 ms |
| TypeScript formula | 4.4 ms | 6.4 ms | 4.9 ms | 6.5 ms |
| JSON | 2.7 ms | 3.2 ms | 2.7 ms | 3.6 ms |
| TypeScript declaration | 7.6 ms | 8.7 ms | 6.2 ms | 6.6 ms |

The [multiline run](pass-16-multiline.txt) used the 36 formatted lessons from the release. Across all 1,440 native changes the median was 1.9 ms, p95 was 5.1 ms and maximum was 10.3 ms. The highest individual p95 was 9.0 ms in the 7,051-line phase example. The [complete recording](pass-16-native.json) also contains the warm-ups. The compact and formatted files gave identical inspector results across 144 frames each. Each set included 12,087 rendered elements, 3,683 source selections and 288 mouse clicks on the artwork.

### Pass 17 in Studio

I ran the editor both [from source](pass-17-source.txt) and [from the installed tarball](pass-17-installed.txt). There were 100 measured edits per row and build, 800 edits in all. Both declaration tests required 110 TypeScript transforms including the warm-ups. No formula edit required an additional transform.

| Edit | Installed p95 | Installed maximum | Source p95 | Source maximum |
| --- | ---: | ---: | ---: | ---: |
| TikZ | 4.5 ms | 6.4 ms | 4.3 ms | 4.8 ms |
| TypeScript formula | 5.8 ms | 8.6 ms | 4.0 ms | 5.1 ms |
| JSON | 2.6 ms | 2.8 ms | 2.7 ms | 2.9 ms |
| TypeScript declaration | 6.6 ms | 7.8 ms | 7.7 ms | 13.0 ms |

I tested the inspector on the compact and formatted copies of all 36 lessons. Each set covered 144 frames, 12,087 rendered elements, 3,683 source selections and 288 clicks on the canvas. For the [formatted lessons](pass-17-multiline.txt) I measured 40 changes to a fixed label per file after six warm-ups. The [1,440 measured edits](pass-17-native.json) had a median of 2.2 ms and a p95 of 6.0 ms. The highest per-file p95 was 14.1 ms on the 7,051-line phase plot (10). The longest individual edit took 17.1 ms in study 16. All 2,240 timed edits finished in under 25 ms.

## Drawing by distance

I ran `node scripts/check-ink.mjs` on the compiled ESM bundle. The [coordinate measurements](ink.json) cover six routes over five seconds. I tested a corner with stationary ends, a reversal along a line, a loop, a tight bend, a Hobby spline and a centripetal Catmull–Rom spline.

The [pass 15](pass-15-ink.json), [pass 16](pass-16-ink.json) and [pass 17 measurements](pass-17-ink.json) have different bundle digests after changes to pen lighting, the v6 palette and TikZ. The position counts and error measurements are identical.

The reference calculation repeatedly halves a cubic and adds up its chord and control polygon lengths as lower and upper bounds. The sum of the half-gaps was under 0.000003 CSS px on each route. The reference chooses a point by bisecting the remaining short span 48 times. It does not use the engine's quadrature or Newton iteration.

In each direction I sought to all 601 positions at 120 samples per second, including both endpoints. I compared `Create` with linear easing and `Write` with quintic easing. The independent marker in both scenes used `MoveAlongPath`. These are the maximum observed Euclidean distances from the reference.

| Measurement | Positions | Largest difference in CSS px |
| --- | ---: | ---: |
| Arc-length lookup | 14,424 | 0.00000000487 |
| Stroke endpoint in SVG | 14,400 | 0.000703 |
| Centre of the leading glow | 14,376 | 0.000703 |
| Centre of the moving marker | 14,424 | 0.000703 |

At time zero the stroke is absent. The glow appears only in the interior of its cue. The script checks those counts, the presence of a glow filter and equality on reverse seeks. SVG coordinates round to the nearest thousandth of a pixel. The numerical differences are rounded up. This measures serialized geometry before rasterization, independently of playback throughput.

A separate case draws two finite cubic approximations to the branches of a clipped reciprocal. The clock changes branches at 2.56895728555 seconds. The first stroke remains in place as the second one starts. No line joins them. At 1,202 positions the largest endpoint difference from the reference was below 0.000682 px for the SVG and below 0.00000000012 px for `drawBranches`.

## Positions in the exported images

I used the [installed CLI](../../scripts/check-raster-ink.mjs) to generate four sequences of 1920 × 1080 PNGs of the [ruler example](../../examples/uniform.mjs). Each ran for four seconds. A fresh export at 60 fps matched every even frame of the 120 fps sequence byte for byte in each theme. The comparison covered 480 pairs. All 480 images in each faster sequence had distinct SHA-256 hashes.

I decoded the faster sequences to RGB and measured the coral marker by its colour, without accessing the player. The weight of a pixel was the positive part of red minus green minus 12 on a scale of 0 to 255. I took the weighted mean of the pixel centres across the plot, then divided by two to obtain CSS coordinates. Antialiasing and the colour of the line underneath the marker affect this measurement. The reference point came from the [analytic distance formula](../../docs/MOTION.md#a-ruler-for-the-pen). The table gives position differences in CSS pixels rounded to five decimals.

| Theme | Mean | p95 | Maximum | Frame at maximum | Largest near a corner |
| --- | ---: | ---: | ---: | ---: | ---: |
| Obsidian Cinema | 0.01302 | 0.02905 | 0.04035 | 339 | 0.01654 |
| Warm Monograph | 0.01456 | 0.02898 | 0.03829 | 314 | 0.01885 |

I checked frames 111–113 and 367–369 for the two right angles. The target travel per frame was 2.25 CSS px. The shortest and longest measured straight-line distances between consecutive centres across both runs were 2.205 and 2.306 CSS px. The [full measurements](pass-17-raster-ink.json) include the centroids, errors, PNG digests, audit results, package hash and example hash. These tests measure the rendered positions at specified times. They omit video compression and display timing.

### The same ruler after video compression

I passed `--video` to [the check](../../scripts/check-raster-ink.mjs) for two additional 120 fps renders. For each 1920 × 1080 movie I checked all 480 presentation times with ffprobe and decoded each frame with FFmpeg using the BT.709 colour matrix. I raised the red excess threshold from 12 to 48 for both formats to isolate the marker's core after chroma subsampling. Every pixel in the same plot region contributed to the test. In each frame I compared the measured centre with the point at its intended time.

| Movie | Theme | p95 position error | Largest position error | Largest timestamp difference |
| --- | --- | ---: | ---: | ---: |
| H.264 MP4 | Obsidian Cinema | 0.0745 px | 0.1427 px | < 0.001 ms |
| VP9 WebM | Warm Monograph | 0.0698 px | 0.1036 px | < 0.334 ms |

The columns use CSS pixels. The themes, marker colours and encoders vary together, so these measurements describe the two deliverables individually. The [render archive](https://github.com/parvardi/lyranim/releases/download/v2.0.0/lyranim-renders-2.0.0.zip) contains both movies and their complete measurements in `ink/video.json`.
