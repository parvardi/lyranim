# Timing measurements for 2.0.0

I ran the three commands below separately on macOS 26.6.2 arm64 with Node 22.23.5 and Playwright 1.63.0's Chromium headless shell 153.0.8010.12. The files in this directory contain the original command output. For benchmark definitions and limitations see [Motion](../../docs/MOTION.md#timing-protocol) and [Studio](../../docs/STUDIO.md#edit-latency).

```sh
npm run benchmark
npm run benchmark -- --gallery --both-themes
npm run benchmark:studio
```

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

### Effect of host load

On the [earlier build under load](pass-10-loaded.txt) eight runs in 21, 22, 26 and 31 failed the 8 ms interval test, with a worst p95 of 12.4 ms. A [second run on that same build](pass-10.txt) passed with a maximum p95 of 5.4 ms. CPU availability and power management can affect callback timing. I ran the new optimizations after both measurements. See the [visual comparison](../VISUAL_AUDIT_V2.md#pass-11--geometry-and-rendering-cost) for geometry and image checks.

For pass 11, engine commit `b170f14`, the 72 study runs had a maximum p95 interval of 5.2 ms and a minimum average throughput of 229.75 callbacks per second. See [interactions](pass-11-interactions.txt), [studies](pass-11-studies.txt) and [Studio](pass-11-studio.txt).

On pass 12, four study runs missed the p95 interval target, both themes of 21 and 22. The maximum p95 was 9.8 ms. See [interactions](pass-12-interactions.txt), [studies](pass-12-studies.txt) and [Studio](pass-12-studio.txt). After that run I reduced the degree of the torus visibility polynomial and removed temporary allocations for complete paths and curve subdivisions.

I also compared the two builds in the same Chromium process, alternating which build ran first. Each block sought 100 positions from 0 through 10 seconds. The lower median of eight timed blocks after two warm-ups went from 2.237 to 2.052 ms per seek for the torus and from 0.960 to 0.941 ms for the saddle. These are synchronous times within a single callback. They exclude paint. Variation in machine load is larger than these differences, so I use the complete callback sweeps as the release test.

With those changes in place I ran the same pass 13 renderer twice. The [first interaction run](pass-13-interactions.txt) and [first study sweep](pass-13-studies.txt) also passed. That sweep had a maximum p95 interval of 7.9 ms, a slowest average of 187.51 callbacks per second and a maximum p95 handler of 4.3 ms. The one-minute load average was 20.29 before those tests and 17.76 during the [first Studio run](pass-13-studio.txt). The second measurement at the top of this page used the same player bytes. The editor changed between runs.

### Compositing selectable math

The [layer check](../../scripts/check-compositor.mjs) uses a 960 × 540 page at device scale two, without visible controls. It runs a fraction, distribution, substitution, matrix row exchange, scripts, nested fractions, marked terms and a highlighted rewrite. The clock stays within the match during measurement. It samples 240 interior times in both directions per example. The check measures layout independently of the JavaScript geometry-read counters.

The [previous bundle](compositor-before.txt) had all 39 moving terms on separate compositor layers. It still triggered 19 layouts and 217 paint events in 3,840 updates. The fraction trace showed a partial layout of the line containing the arriving operator when its opacity reached one. Keeping fading spans composited for the whole cue eliminated the layout. The [updated trace](compositor.txt) shows all 39 terms on layers, with zero layouts, zero paint events and only style mutations to the formula. Style recalculation still occurs.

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

After this work I timed the [installed editor](labels-installed.txt), [multiline drafts](labels-multiline.txt) and [source build](labels-source.txt). A separate test showed that packing only the shortest declaration comments lost unit hints. After restoring them I ran all three checks again on the release build. These are the results of that [installation](verified-installed.txt) and [checkout](verified-source.txt).

| Edit | Installed p95 | Installed maximum | Source p95 | Source maximum |
| --- | ---: | ---: | ---: | ---: |
| TikZ | 6.7 ms | 8.0 ms | 3.7 ms | 6.6 ms |
| TypeScript formula | 5.2 ms | 5.6 ms | 3.6 ms | 4.0 ms |
| JSON | 2.8 ms | 6.0 ms | 2.6 ms | 2.9 ms |
| TypeScript declaration | 9.6 ms | 11.5 ms | 5.1 ms | 5.4 ms |

For the [36 formatted lessons](verified-multiline.txt), I used Studio's file picker, repeated all 3,683 source selections and 288 canvas clicks, then edited the two-character study number with Chromium's native text insertion command. Each measurement began with the input event and required a changed, visible label in the same player. Each file got six warm-ups and 40 measured edits. All 1,440 completed in under 25 ms. Across the full sample the median was 1.8 ms, p95 was 5.2 ms and the maximum was 10.7 ms. The highest individual study p95 was 8.1 ms. The inversion example had a median of 2.2 ms and the 7,051-line phase example had a median of 7.7 ms.

The [lesson archive](../../docs/RELEASE.md) includes the individual measurements, including warm-ups, in `studio-report.json`. These timings apply to the tested changes on this host. A structural edit can still require a new simulation, typesetting pass or full layout plan.

## Drawing by distance

I ran `node scripts/check-ink.mjs` on the compiled ESM bundle. The [coordinate measurements](ink.json) cover six routes over five seconds. I tested a corner with stationary ends, a reversal along a line, a loop, a tight bend, a Hobby spline and a centripetal Catmull–Rom spline.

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
