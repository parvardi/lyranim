#!/usr/bin/env node
import { readFileSync, writeFileSync } from "node:fs"
import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"
import { gzipSync } from "node:zlib"
import { parseTape, adaptTape, markup, sliders, fromTikz, toTikzTex } from "../dist/index.js"
import { browserSession } from "./browser.mjs"
const [command, file, ...flags] = process.argv.slice(2)
const flag = (name) => flags[flags.indexOf(name) + 1]
function sceneFile(path) {
  const body = readFileSync(path === "-" ? 0 : path, "utf8")
  return /\.(tex|tikz)$/i.test(path) ? fromTikz(body) : adaptTape(JSON.parse(body))
}
if (command === "studio") {
  const args = process.argv.slice(3)
  const { studio } = await import("./studio.mjs")
  await studio({
    file: file?.startsWith("--") ? undefined : file,
    port: args.includes("--port") ? Number(args[args.indexOf("--port") + 1]) : undefined,
    open: args.includes("--open") || (!!process.stdout.isTTY && !args.includes("--no-open")),
  })
} else if (["export", "to-tikz", "bundle-html", "render-video"].includes(command) && file) {
  const output = flags.includes("-o") ? flag("-o") : undefined
  const format =
    command === "bundle-html"
      ? "html"
      : command === "to-tikz"
        ? "tex"
        : output?.split(".").pop()?.toLowerCase()
  const tape = sceneFile(file)
  const ms = flags.includes("--ms")
    ? Number(flag("--ms"))
    : 1000 * (flags.includes("--time") ? Number(flag("--time")) : tape.duration)
  if (!Number.isFinite(ms) || ms < 0 || ms > tape.duration * 1000)
    throw RangeError("Timestamp outside the scene")
  const theme = flags.includes("--theme") ? flag("--theme") : tape.theme
  const opts = { theme, background: !flags.includes("--transparent") }
  let data
  if (command === "render-video" || format === "mp4" || format === "webm") {
    const { renderVideo } = await import("./video.mjs")
    const seconds = (name) => (flags.includes(name) ? Number(flag(name)) : undefined)
    const result = await renderVideo(tape, output, {
      theme,
      from: seconds("--from"),
      to: seconds("--to"),
      fps: seconds("--fps"),
      png: flags.includes("--png"),
    })
    console.log(JSON.stringify(result))
  } else if (format === "html") {
    const { standaloneHTML } = await import("./standalone.mjs")
    data = standaloneHTML(tape, {
      theme,
      time: flags.includes("--time") || flags.includes("--ms") ? ms / 1000 : 0,
      mode: flags.includes("--mode") ? flag("--mode") : undefined,
      autoplay: flags.includes("--autoplay"),
      controls: !flags.includes("--no-controls"),
    })
  } else if (format === "json") data = JSON.stringify(tape, null, 2) + "\n"
  else if (format === "tex" && flags.includes("--portable")) data = toTikzTex(tape, ms, opts)
  else if (format === "tex" || format === "svg") {
    const session = await browserSession()
    try {
      data = await session.page.evaluate(
        ([t, ms, opts, format]) =>
          format === "svg" ? L.toSVG(t, ms, opts) : L.toTikzTexMeasured(t, ms, opts),
        [tape, ms, opts, format],
      )
      if (session.errors.length) throw Error(session.errors.join("\n"))
    } finally {
      await session.close()
    }
  } else
    throw Error("Expected -o frame.tex, frame.svg, lesson.html, film.mp4, film.webm or tape.json")
  if (data !== undefined) {
    if (output) writeFileSync(output, data)
    else process.stdout.write(data)
  }
} else if (command === "from-tikz" && file) {
  const tape = fromTikz(readFileSync(file, "utf8"), {
    title: flags.includes("--title") ? flag("--title") : undefined,
    draggable: !flags.includes("--static"),
    animate: !flags.includes("--still"),
    duration: flags.includes("--duration") ? Number(flag("--duration")) : undefined,
  })
  const json = JSON.stringify(tape, null, 2) + "\n"
  if (flags.includes("-o")) writeFileSync(flag("-o"), json)
  else process.stdout.write(json)
} else if (command === "from-manim" && file) {
  const result = spawnSync(
    "python3",
    [
      "-I",
      fileURLToPath(new URL("../scripts/manim.py", import.meta.url)),
      ...(flags.includes("--scene") ? [flag("--scene")] : []),
    ],
    { input: readFileSync(file), encoding: "utf8", timeout: 5000, maxBuffer: 8000000 },
  )
  if (result.status !== 0)
    throw Error(result.stderr || result.error?.message || "Python parser failed")
  const json = JSON.stringify(parseTape(JSON.parse(result.stdout)), null, 2) + "\n"
  if (flags.includes("-o")) writeFileSync(flag("-o"), json)
  else process.stdout.write(json)
} else if (command === "worksheet" && file && flags.includes("-o")) {
  const output = flag("-o"),
    format = output.split(".").pop()
  if (!["tex", "svg", "pdf"].includes(format)) throw Error("Expected .tex, .svg or .pdf output")
  const t = sceneFile(file)
  const session = await browserSession()
  try {
    const { page } = session
    await page.exposeFunction("printPDF", async () => {
      await page.pdf({
        path: output,
        format: "A4",
        printBackground: true,
        margin: { top: "12mm", bottom: "12mm", left: "12mm", right: "12mm" },
      })
    })
    const result = await page.evaluate(
      async ([t, format]) => {
        await load(t)
        window.print = window.printPDF
        return p.exportPage(format)
      },
      [t, format],
    )
    if (format !== "pdf") writeFileSync(output, result)
  } finally {
    await session.close()
  }
} else if (command === "audit") {
  const options = process.argv.slice(3)
  const fps = options.includes("--fps") ? Number(options[options.indexOf("--fps") + 1]) : 0
  if (options.includes("--fps") && !(Number.isInteger(fps) && fps >= 1 && fps <= 240))
    throw Error("Expected --fps between 1 and 240")
  const allSliders = options.includes("--all-sliders")
  const both = options.includes("--both-themes")
  const tapes =
    file && !file.startsWith("--")
      ? [sceneFile(file)]
      : (await import("../dist/showcase/index.js")).showcase
  const session = await browserSession()
  let failed = 0,
    checks = 0,
    peak = 0,
    minContrast = 21
  const totals = { overlaps: 0, clipped: 0, broken: 0, contrast: 0 }
  try {
    for (const base of tapes)
      for (const t of both
        ? [
            { ...base, theme: "obsidian-cinema" },
            { ...base, theme: "warm-monograph" },
          ]
        : [base]) {
        const bytes = gzipSync(JSON.stringify(t)).length
        peak = Math.max(peak, bytes)
        const times = new Set()
        if (fps * t.duration > 1000000) throw Error("Over one million samples. Lower --fps.")
        for (let i = 0; i < fps * t.duration; i++) times.add(i / fps)
        const formulas = new Set()
        const params = []
        function checkpoints(e) {
          for (const k of [0, 0.5, 1]) times.add(e.start + e.duration * k)
          if (e.kind === "match") formulas.add(e.tex)
        }
        function inspect(x) {
          if (x.kind === "tex") formulas.add(x.value)
          if (x.reason?.tex) formulas.add(x.reason.tex)
          for (const e of x.effects ?? []) checkpoints(e)
          if (x.kind === "redraw") {
            checkpoints(x.timing)
            for (const frame of x.frames) for (const primitive of frame) inspect(primitive)
          }
          if (x.kind === "model") checkpoints(x.model.timing)
          if (x.kind === "field" && x.evolution) checkpoints(x.evolution.timing)
          if (x.kind === "legacy" && x.block.tex) formulas.add(x.block.tex)
        }
        for (const [i, b] of t.blocks.entries()) {
          const end = t.blocks[i + 1]?.start ?? t.duration
          const last =
            i === t.blocks.length - 1 ? end : end - Math.min(1e-5, (end - b.start) * 0.01)
          for (const k of [0, 0.15, 0.3, 0.45, 0.5, 0.6, 0.75, 0.9, 1])
            times.add(k === 1 ? last : b.start + (end - b.start) * k)
          for (const e of b.focus ?? []) checkpoints(e)
          for (const x of b.items) inspect(x)
          const names = new Set(
            b.items.flatMap((x) =>
              x.kind === "legacy"
                ? sliders(x.block.tikz ?? "").map((v) => v.name)
                : x.kind === "model"
                  ? [x.model.slider]
                  : x.kind === "redraw"
                    ? [x.slider]
                    : x.kind === "field"
                      ? [x.evolution?.slider]
                      : [],
            ),
          )
          for (const x of t.sliders ?? []) {
            if (x.blockId ? x.blockId !== b.id : !names.has(x.name) && i !== t.blocks.length - 1)
              continue
            const n = Math.floor((x.max - x.min) / x.step + 1e-10)
            if (allSliders && n > 100000) throw Error("Over 100000 steps for " + x.name)
            const values = allSliders
              ? Array.from({ length: n + 1 }, (_, j) => Math.min(x.max, x.min + x.step * j))
              : [x.min, (x.min + x.max) / 2, x.max]
            if (values.at(-1) < x.max - 1e-10) values.push(x.max)
            params.push({ time: last, name: x.name, values })
          }
        }
        const invalid = []
        for (const tex of formulas) {
          try {
            markup(tex, t.metadata?.continuity?.macros)
          } catch (e) {
            invalid.push(String(e))
          }
        }
        totals.broken += invalid.length
        const reports = await session.page.evaluate(
          async ({ t, times, params }) => {
            await load(t)
            const result = []
            const check = async (time, slider) => {
              const { boxes, strokes, ...r } = await at(time / t.duration)
              result.push({ time, slider, ...r })
            }
            for (const time of times) await check(time)
            for (const { name, time, values } of params) {
              p.seek(time)
              for (const v of values) {
                p.setSlider(name, v)
                await check(time, [name, v])
              }
              delete p.state.params[name]
            }
            return result
          },
          {
            t,
            times: [...times].filter((x) => x >= 0 && x <= t.duration).sort((a, b) => a - b),
            params,
          },
        )
        checks += reports.length
        for (const r of reports) {
          for (const k in totals) totals[k] += r[k].length
          minContrast = Math.min(minContrast, r.minContrast)
        }
        const bad = reports.filter((r) => Object.keys(totals).some((k) => r[k].length))
        if (bytes >= 45000 || bad.length || invalid.length) {
          failed++
          console.error(
            t.title,
            t.theme,
            bytes,
            JSON.stringify([...invalid, ...bad].slice(0, 2)).slice(0, 650),
          )
        }
      }
    console.log(
      JSON.stringify({
        scenes: tapes.length,
        themes: both ? 2 : 1,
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
    "lyranim studio [lesson.ts|tape.json|diagram.tex] [--port 4477] [--no-open]\nlyranim export scene.json|diagram.tex -o frame.tex|svg|html|json|mp4|webm [--time seconds] [--theme name] [--transparent]\nlyranim render-video scene.json -o film.mp4|webm [--fps 60] [--from seconds] [--to seconds] [--png]\nlyranim bundle-html scene.json|diagram.tex [-o lesson.html] [--mode cinema|scroll] [--autoplay] [--no-controls]\nlyranim to-tikz scene.json [-o frame.tex] [--ms milliseconds] [--portable]\nlyranim from-tikz diagram.tex [-o tape.json] [--static] [--still] [--duration seconds]\nlyranim worksheet tape.json -o sheet.pdf|svg|tex\nlyranim audit [tape.json] [--both-themes] [--fps 1-240] [--all-sliders]\nlyranim from-manim input.py [--scene Name] [-o tape.json]",
  )
  if (command && command !== "--help") process.exitCode = 1
}
