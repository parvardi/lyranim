#!/usr/bin/env node
import { readFileSync, writeFileSync } from "node:fs"
import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"
import { gzipSync } from "node:zlib"
import { parseTape, adaptTape } from "../dist/index.js"
import { browserSession } from "./browser.mjs"
const [command, file, ...flags] = process.argv.slice(2)
const flag = (name) => flags[flags.indexOf(name) + 1]
if (command === "from-manim" && file) {
  const result = spawnSync(
    "python3",
    [
      "-I",
      fileURLToPath(new URL("./manim.py", import.meta.url)),
      ...(flags.includes("--scene") ? [flag("--scene")] : []),
    ],
    { input: readFileSync(file), encoding: "utf8", timeout: 5000, maxBuffer: 8000000 },
  )
  if (result.status !== 0)
    throw Error(result.stderr || result.error?.message || "Python parser failed")
  const json = JSON.stringify(parseTape(JSON.parse(result.stdout)), null, 2) + "\n"
  if (flags.includes("-o")) writeFileSync(flag("-o"), json)
  else process.stdout.write(json)
} else if (command === "audit") {
  const tapes = file
    ? [adaptTape(JSON.parse(readFileSync(file, "utf8")))]
    : (await import("../dist/showcase/index.js")).showcase
  const session = await browserSession()
  let failed = 0,
    checks = 0,
    peak = 0,
    minContrast = 21
  const totals = { overlaps: 0, clipped: 0, broken: 0, contrast: 0 }
  try {
    for (const t of tapes) {
      const bytes = gzipSync(JSON.stringify(t)).length
      peak = Math.max(peak, bytes)
      const times = new Set()
      for (const [i, b] of t.blocks.entries()) {
        const end = t.blocks[i + 1]?.start ?? t.duration
        for (const k of [0, 0.15, 0.3, 0.45, 0.5, 0.6, 0.75, 0.9, 1])
          times.add(
            k === 1 && i < t.blocks.length - 1 ? end - 0.00001 : b.start + (end - b.start) * k,
          )
        for (const x of b.items)
          for (const e of x.effects ?? [])
            for (const k of [0.5, 1]) times.add(e.start + e.duration * k)
      }
      const reports = await session.page.evaluate(
        async ({ t, times }) => {
          await load(t)
          const result = []
          const check = async (time) => {
            const { boxes, strokes, ...r } = await at(time / t.duration)
            result.push({ time, ...r })
          }
          for (const time of times) await check(time)
          for (const x of t.sliders ?? []) {
            for (const v of [x.min, (x.min + x.max) / 2, x.max]) {
              p.setSlider(x.name, v)
              await check(t.duration)
            }
            delete p.state.params[x.name]
          }
          return result
        },
        { t, times: [...times].filter((x) => x >= 0 && x <= t.duration) },
      )
      checks += reports.length
      for (const r of reports) {
        for (const k in totals) totals[k] += r[k].length
        minContrast = Math.min(minContrast, r.minContrast)
      }
      const bad = reports.filter((r) => Object.keys(totals).some((k) => r[k].length))
      if (bytes >= 45000 || bad.length) {
        failed++
        console.error(t.title, bytes, JSON.stringify(bad.slice(0, 2)).slice(0, 650))
      }
    }
    console.log(
      JSON.stringify({
        scenes: tapes.length,
        checks,
        failed,
        ...totals,
        peakGzipBytes: peak,
        minContrast: +minContrast.toFixed(2),
        browserErrors: session.errors.length,
      }),
    )
    if (failed || session.errors.length) process.exitCode = 1
  } finally {
    await session.close()
  }
} else {
  console.log(
    "lyranim audit [tape.json]\nlyranim from-manim input.py [--scene Name] [-o tape.json]",
  )
  if (command && command !== "--help") process.exitCode = 1
}
