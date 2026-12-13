// Diagnostic companion to benchmark.mjs. Trace two moving surfaces and
// the Lorenz curve with their controls visible. Timing gates use separate
// uninstrumented runs of the full gallery.
import { browserSession } from "./browser.mjs"
import { showcase } from "../dist/showcase/index.js"
import { strict as assert } from "node:assert"
import { readFileSync } from "node:fs"
import { createHash } from "node:crypto"
import os from "node:os"
const browser = await browserSession(false, { unlocked: true })
try {
  const { page } = browser
  await page.setViewportSize({ width: 960, height: 720 })
  const session = await page.context().newCDPSession(page)
  console.log(
    JSON.stringify({
      browser: page.context().browser().version(),
      sha256: createHash("sha256").update(readFileSync("dist/index.js")).digest("hex"),
      load: os.loadavg(),
    }),
  )
  for (const theme of ["obsidian-cinema", "warm-monograph"])
    for (const id of [21, 22, 31]) {
      const tape = { ...showcase[id - 1], theme }
      const n = 240
      await page.evaluate(async (tape) => {
        await window.load(tape, { time: 9, controls: true })
        for (let i = 0; i < 20; i++) {
          await new Promise(requestAnimationFrame)
          p.seek((i * 10) / 19)
        }
        await new Promise(requestAnimationFrame)
      }, tape)
      // Trace complete events only. Event durations in microseconds may be
      // nested, so timings by event name must not be added together.
      const costs = {}
      const collect = ({ value }) => {
        for (const { name, ph, dur } of value)
          if (
            ph === "X" &&
            dur >= 0 &&
            [
              "Layout",
              "Paint",
              "RasterTask",
              "UpdateLayerTree",
              "UpdateLayoutTree",
              "PrePaint",
              "HitTest",
              "FireAnimationFrame",
              "Layerize",
              "Commit",
              "MajorGC",
              "MinorGC",
            ].includes(name)
          ) {
            const t = (costs[name] ??= { count: 0, total: 0, peak: 0 })
            t.count++
            t.total += dur
            t.peak = Math.max(t.peak, dur)
          }
      }
      session.on("Tracing.dataCollected", collect)
      await session.send("Tracing.start", {
        categories: "devtools.timeline",
        transferMode: "ReportEvents",
      })
      const timing = await page.evaluate(async (n) => {
        const seek = [],
          intervals = []
        await new Promise(requestAnimationFrame)
        let prior = performance.now()
        for (let i = 0; i < n; i++) {
          const t = performance.now()
          p.seek((i * 10) / (n - 1))
          seek.push(performance.now() - t)
          await new Promise(requestAnimationFrame)
          const end = performance.now()
          intervals.push(end - prior)
          prior = end
        }
        const metrics = (values) => ({
          mean: values.reduce((x, y) => x + y, 0) / n,
          p95: values.toSorted((x, y) => x - y)[Math.ceil(0.95 * n) - 1],
        })
        return {
          handler: metrics(seek),
          interval: metrics(intervals),
          svg: p.root.querySelectorAll(".ly-frame > svg:first-child > path").length,
        }
      }, n)
      const done = new Promise((r) => session.once("Tracing.tracingComplete", r))
      await session.send("Tracing.end")
      await done
      session.off("Tracing.dataCollected", collect)
      for (const row of Object.values(costs)) row.millisecondsPerFrame = row.total / (1000 * n)
      // Keep the microbenchmarks outside the trace. Each row contains six
      // separate blocks of 60 calls. The camera sweep is common to both tests.
      assert.ok(timing.svg && costs.Layout?.count && costs.Paint?.count)
      const micro = await page.evaluate((n) => {
        const model = p.tape.blocks[0].items.find((k) => k.kind === "model")?.model
        const read = (fn) => {
          const blocks = []
          for (let r = 0; r < 6; r++) {
            const t = performance.now()
            for (let i = 0; i < n; i++) fn(i / (n - 1))
            blocks.push((performance.now() - t) / n)
          }
          return blocks
        }
        const result = { seek: read((x) => p.seek(10 * x)) }
        if (model)
          result.expand = read((x) => L.expandModel(model, 10 * x, p.state, p.tape.blocks[0]))
        if (model?.shape === "torus") {
          const cam = new L.ThreeDStage({ ...L.camera }, model.center, model.scale)
          const faces = L.torus(1, 0.43, 44, 22),
            cache = new WeakMap()
          result.surface = read((x) => {
            cam.camera.theta = 0.37 + 4.11 * x
            cam.camera.phi = 0.56 + 0.23 * x
            cam.mesh(faces, true, cache)
          })
          result.flux = read((x) => {
            cam.camera.theta = 0.37 + 4.11 * x
            cam.camera.phi = 0.56 + 0.23 * x
            L.torusFlux(cam, 1, 0.43, 2, 5)
          })
        }
        return result
      }, 60)
      if (id === 22) assert.equal(micro.flux.length, 6)
      console.log(JSON.stringify({ id, theme, n, timing, costs, micro, load: os.loadavg() }))
    }
  assert.deepEqual(browser.errors, [])
} finally {
  await browser.close()
}
