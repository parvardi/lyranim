# Timing measurements for 2.0.0

I ran the three commands below separately on macOS 26.6.2 arm64 with Node 22.23.5 and Playwright 1.63.0's Chromium headless shell 153.0.8010.12. The files in this directory contain the original command output. For benchmark definitions and limitations see [Motion](../../docs/MOTION.md#timing-protocol) and [Studio](../../docs/STUDIO.md#export).

```sh
npm run benchmark
npm run benchmark -- --gallery --both-themes
npm run benchmark:studio
```

## Player

The tests keep 240 callbacks per workload after 20 warm-ups. They measure the time between successive animation callbacks and the synchronous handler cost. The default run is paced at about 60 Hz. The uncapped run disables frame pacing to measure available computation and compositing time on this host. Neither run measures the refresh rate of another screen.

| Workload | Default p95 interval | Uncapped p95 interval | Uncapped p95 handler |
| --- | ---: | ---: | ---: |
| Triangle redraw | 18.6 ms | 1.4 ms | 1.1 ms |
| Drag during playback | 18.7 ms | 1.4 ms | 0.2 ms |
| Slider during playback | 18.3 ms | 0.4 ms | < 0.1 ms |
| Fraction transform | 18.1 ms | 0.2 ms | 0.1 ms |

See [all eight runs](interactions.txt). Values round to 0.1 ms. The slider handler was below the browser timer's resolution in most samples.

I measured all [72 study and theme pairs](studies.txt) on engine commit `b170f14`. The lowest mean throughput was 229.75 callbacks per second (22, Warm Monograph). The highest p95 interval was 5.2 ms (31, Obsidian Cinema). The highest p95 handler cost was 2.8 ms (22, Warm Monograph). The full sweep contains 17,280 measured intervals.

On the [earlier build under load](pass-10-loaded.txt) eight runs in 21, 22, 26 and 31 failed the 8 ms interval test, with a worst p95 of 12.4 ms. A [second run on that same build](pass-10.txt) passed with a maximum p95 of 5.4 ms. CPU availability and power management can affect callback timing. I ran the new optimizations after both measurements. See the [visual comparison](../VISUAL_AUDIT_V2.md#pass-11--geometry-and-rendering-cost) for geometry and image checks.

## Editor

The [300 measured editor changes](studio.txt) start at the input event and end after a font-ready mount and a forced geometry read. Each pane gets 10 warm-up edits before the 100 timed edits. The reported latency excludes startup and display scan-out. Node prints a development notice when Studio first uses its built-in TypeScript transformer.

| Language | Median | p95 | Maximum |
| --- | ---: | ---: | ---: |
| TikZ | 3.0 ms | 3.6 ms | 4.8 ms |
| TypeScript | 4.4 ms | 5.1 ms | 7.4 ms |
| JSON | 6.3 ms | 7.1 ms | 7.4 ms |
