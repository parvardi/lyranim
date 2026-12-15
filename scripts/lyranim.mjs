#!/usr/bin/env node
import { brotliDecompressSync } from "node:zlib"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs"
import { spawnSync } from "node:child_process"

import { auditTapes } from "./audit.mjs"
import { upgradeTex } from "./upgrade-tex.mjs"
import {
  parseTape,
  adaptTape,
  fromTikz,
  compileTikz,
  toTikzTex,
  renderPosterSvg,
} from "../dist/index.js"
import { browserSession } from "./browser.mjs"
import { studio } from "./studio.mjs"
import { renderVideo } from "./video.mjs"
import { standaloneHTML, autoloadScript } from "./standalone.mjs"
const [command, file, ...flags] = process.argv.slice(2)
const flag = (name) => flags[flags.indexOf(name) + 1]
function sceneFile(path) {
  const body = readFileSync(path === "-" ? 0 : path, "utf8")
  return /\.(tex|tikz)$/i.test(path) ? fromTikz(body) : adaptTape(JSON.parse(body))
}
if (command === "autoload") {
  const args = process.argv.slice(3)
  writeFileSync(
    args.includes("-o") ? args[args.indexOf("-o") + 1] : "lyranim-autoload.global.js",
    autoloadScript(),
  )
} else if (command === "studio") {
  const args = process.argv.slice(3)
  await studio({
    file: file?.startsWith("--") ? undefined : file,
    port: args.includes("--port") ? Number(args[args.indexOf("--port") + 1]) : undefined,
    open: args.includes("--open") || (!!process.stdout.isTTY && !args.includes("--no-open")),
  })
} else if (command === "poster" && file) {
  const svg = renderPosterSvg(sceneFile(file), {
    theme: flags.includes("--theme") ? flag("--theme") : undefined,
    samples: flags.includes("--samples") ? Number(flag("--samples")) : undefined,
    time: flags.includes("--time") ? Number(flag("--time")) : undefined,
    ...(flags.includes("--options") ? JSON.parse(flag("--options")) : {}),
  })
  if (flags.includes("-o")) writeFileSync(flag("-o"), svg)
  else process.stdout.write(svg)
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
} else if (command === "upgrade-tex" && file && !file.startsWith("-")) {
  const summary = await upgradeTex(file, flags.includes("-o") ? flag("-o") : undefined)
  console.log(JSON.stringify(summary))
  if (summary.errors) process.exitCode = 1
} else if (command === "from-tikz" && file) {
  const tape = (flags.includes("--geometry") ? compileTikz : fromTikz)(
    readFileSync(file === "-" ? 0 : file, "utf8"),
    {
      title: flags.includes("--title") ? flag("--title") : undefined,
      draggable: flags.includes("--static") ? false : undefined,
      animate: flags.includes("--still") ? false : undefined,
      duration: flags.includes("--duration") ? Number(flag("--duration")) : undefined,
      ...(flags.includes("--options") ? JSON.parse(flag("--options")) : {}),
    },
  )
  const json = JSON.stringify(tape, null, 2) + "\n"
  if (flags.includes("-o")) writeFileSync(flag("-o"), json)
  else process.stdout.write(json)
} else if (command === "from-manim" && file) {
  // Unpack only the shipped, AST-checked parser into a private directory.
  // The caller's Manim source always travels separately as inert stdin.
  const dir = mkdtempSync(join(tmpdir(), "lyranim-"))
  try {
    const parser = join(dir, "manim.py")
    writeFileSync(
      parser,
      brotliDecompressSync(readFileSync(new URL("../dist/manim.py.br", import.meta.url))),
    )
    const result = spawnSync(
      "python3",
      ["-I", parser, ...(flags.includes("--scene") ? [flag("--scene")] : [])],
      { input: readFileSync(file), encoding: "utf8", timeout: 5000, maxBuffer: 8000000 },
    )
    if (result.status !== 0)
      throw Error(result.stderr || result.error?.message || "Python parser failed")
    const json = JSON.stringify(parseTape(JSON.parse(result.stdout)), null, 2) + "\n"
    if (flags.includes("-o")) writeFileSync(flag("-o"), json)
    else process.stdout.write(json)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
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
  try {
    const result = await auditTapes(session, tapes, { both, fps, allSliders })
    console.log(JSON.stringify(result))
    if (result.failed || result.browserErrors) process.exitCode = 1
  } finally {
    await session.close()
  }
} else {
  console.log(
    "lyranim upgrade-tex manuscript.tex [-o directory]\nlyranim autoload [-o lyranim-autoload.global.js]\nlyranim studio [lesson.ts|tape.json|diagram.tex] [--port 4477] [--no-open]\nlyranim poster scene.json|diagram.tex [-o card.svg] [--samples count] [--time seconds] [--theme name]\nlyranim export scene.json|diagram.tex -o frame.tex|svg|html|json|mp4|webm [--time seconds] [--theme name] [--transparent]\nlyranim render-video scene.json -o film.mp4|webm [--fps 60] [--from seconds] [--to seconds] [--png]\nlyranim bundle-html scene.json|diagram.tex [-o lesson.html] [--mode cinema|scroll] [--autoplay] [--no-controls]\nlyranim to-tikz scene.json [-o frame.tex] [--ms milliseconds] [--portable]\nlyranim from-tikz diagram.tex|- [-o tape.json] [--geometry] [--static] [--still] [--duration seconds]\nlyranim worksheet tape.json -o sheet.pdf|svg|tex\nlyranim audit [tape.json] [--both-themes] [--fps 1-240] [--all-sliders]\nlyranim from-manim input.py [--scene Name] [-o tape.json]",
  )
  if (command && command !== "--help") process.exitCode = 1
}
