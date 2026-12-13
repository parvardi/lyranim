// Rebuild the public demonstration from the installed tarball. Only the
// local Playwright installation and FFmpeg are supplied by the checkout.
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
  constants,
} from "node:fs"
import { join, resolve } from "node:path"
import { tmpdir } from "node:os"
import { pathToFileURL } from "node:url"
import assert from "node:assert/strict"
import { chromium } from "playwright"
import { verifyMovie, compareRGB } from "./movie-metrics.mjs"
import pkg from "../package.json" with { type: "json" }

const out = resolve(process.argv[2] ?? "output/v2/release")
const tarball = join(out, "lyranim-" + pkg.version + ".tgz")
const sha = (file) => createHash("sha256").update(readFileSync(file)).digest("hex")
const report = { packageSHA256: sha(tarball), scenes: [], video: {} }
const frames = [0, 60, 180, 300, 420, 492, 540, 599]
const samples = resolve("output/v2/demo-frames")
mkdirSync(samples, { recursive: true })
const dir = mkdtempSync(join(tmpdir(), "lyranim-demo-"))
const stem = "lyranim-demo"
const run = (exe, args) =>
  execFileSync(exe, args, { cwd: dir, encoding: "utf8", maxBuffer: 5000000, timeout: 1800000 })
const cli = (...args) => run(join(dir, "node_modules/.bin/lyranim"), args)
const json = stem + ".json"
const name = (i, ext = "html") => join(samples, ext + "-" + i + ".png")
async function inspect(tape) {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({
      viewport: { width: 960, height: 820 },
      deviceScaleFactor: 2,
    })
    const url = pathToFileURL(join(dir, stem + ".html")).href
    const errors = []
    await page.context().setOffline(true)
    page.context().on("request", (r) => {
      if (r.url() !== url && !/^(data|blob):/.test(r.url())) errors.push(r.url().slice(0, 180))
    })
    page.on("pageerror", (e) => errors.push(e.message))
    await page.goto(url)
    const actual = await page.evaluate(async () => {
      await customElements.whenDefined("lyranim-player")
      const p = await document.querySelector("lyranim-player").ready
      if (p.playing || p.time !== 0) throw Error("Unexpected initial playback")
      return p.tape
    })
    assert.deepEqual(actual, tape)
    for (const frame of frames) {
      const labels = await page.evaluate(async (i) => {
        const el = document.querySelector("lyranim-player")
        el.seek(i / 60)
        await document.fonts.ready
        const p = el.player
        const { clipped, overlaps, broken, contrast, boxes } = p.audit()
        if (clipped.length + overlaps.length + broken.length + contrast.length)
          throw Error("Demo frame " + i)
        await new Promise(requestAnimationFrame)
        const math = [...p.root.querySelectorAll("[data-latex] .katex")]
        if (!math.length || math.some((m) => getComputedStyle(m).userSelect !== "text"))
          throw Error("Math selection")
        return boxes.length
      }, frame)
      await page.screenshot({
        path: name(frame),
        clip: { x: 0, y: 0, width: 960, height: 540 },
        animations: "disabled",
      })
      report.scenes.push({ frame, labels, sha256: sha(name(frame)) })
    }
    const changes = await page.evaluate(() => {
      const { player: p } = document.querySelector("lyranim-player")
      const controls = [...p.root.querySelectorAll(".ly-sliders input")]
      return controls.map((control, i) => {
        const paths = () =>
          [...p.root.querySelectorAll(".ly-frame svg path")]
            .map((path) => path.getAttribute("d"))
            .join("|")
        const before = paths()
        control.value = ["0.25", "0.36", "0.62"][i]
        control.dispatchEvent(new Event("input"))
        const updated =
          before !== paths() && p.state.params[p.tape.sliders[i].name] === Number(control.value)
        p.root.querySelector(".ly-sliders button").click()
        return updated && paths() === before && !Object.keys(p.state.params).length
      })
    })
    assert.deepEqual(changes, [true, true, true])
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
}

// Use Chrome's real media pipeline independently of the FFmpeg decoder.
// Playwright's stock Chromium does not always include an H.264 decoder.
async function playMovie(ext) {
  const html = join(dir, "review-" + ext + ".html")
  writeFileSync(
    html,
    '<!doctype html><style>body{margin:0}</style><video muted playsinline preload="auto" src="' +
      stem +
      "." +
      ext +
      '"></video>',
  )
  const browser = await chromium.launch({ channel: "chrome" })
  try {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
    const errors = []
    page.on("pageerror", (e) => errors.push(e.message))
    await page.context().setOffline(true)
    await page.goto(pathToFileURL(html).href)
    await page.waitForFunction(
      () =>
        document.querySelector("video").readyState >= 2 || document.querySelector("video").error,
    )
    const meta = await page.evaluate(() => {
      const movie = document.querySelector("video")
      if (movie.error) throw Error(movie.error.message)
      return [movie.videoWidth, movie.videoHeight, movie.duration]
    })
    assert.deepEqual(meta, [1920, 1080, 10])
    const measurements = []
    for (const index of frames) {
      await page.evaluate(async (i) => {
        const movie = document.querySelector("video")
        if (i) {
          const done = new Promise((r) => movie.addEventListener("seeked", r, { once: true }))
          movie.currentTime = (i + 0.15) / 60
          await done
        }
        await new Promise(requestAnimationFrame)
        await new Promise(requestAnimationFrame)
      }, index)
      const png = name(index, "chrome-" + ext)
      await page.screenshot({ path: png })
      measurements.push({ frame: index, rgbSSIM: compareRGB(name(index), png, index) })
    }
    assert.deepEqual(errors, [])
    report.video[ext].browser = { chrome: browser.version(), measurements }
    console.log(ext, "Chrome min RGB SSIM", Math.min(...measurements.map((m) => m.rgbSSIM)))
  } finally {
    await browser.close()
  }
}

try {
  writeFileSync(join(dir, "package.json"), '{"private":true,"type":"module"}')
  run("npm", ["install", "--offline", "--no-audit", "--no-fund", "--ignore-scripts", tarball])
  copyFileSync("examples/cover.mjs", join(dir, "cover.mjs"))
  const data = run(process.execPath, ["cover.mjs"])
  assert.equal(data, execFileSync(process.execPath, ["examples/cover.mjs"], { encoding: "utf8" }))
  writeFileSync(join(dir, json), data)
  cli("export", json, "-o", stem + ".html")
  symlinkSync(resolve("node_modules/playwright"), join(dir, "node_modules/playwright"), "dir")
  await inspect(JSON.parse(data))
  console.log(
    "Offline HTML, selection, three sliders and",
    frames.length,
    "reference frames passed",
  )
  report.audit = JSON.parse(cli("audit", json, "--fps", "60", "--both-themes", "--all-sliders"))
  assert.equal(report.audit.failed + report.audit.browserErrors, 0)
  console.log(report.audit)
  const png = JSON.parse(
    cli("render-video", json, "--png", "--from", "8.2", "--to", "8.21", "-o", "still.mp4"),
  )
  const fresh = sha(join(dir, png.output, "frame-000000.png"))
  assert.equal(sha(name(492)), fresh, "Offline HTML and lossless CLI capture differ")
  report.posterSHA256 = fresh
  report.htmlSHA256 = sha(join(dir, stem + ".html"))
  report.jsonSHA256 = sha(join(dir, json))
  for (const [ext, codec] of [
    ["mp4", "h264"],
    ["webm", "vp9"],
  ]) {
    const video = JSON.parse(cli("export", json, "-o", stem + "." + ext))
    assert.equal(video.frames, 600)
    assert.notEqual(video.codec, "png", "Requested FFmpeg encoder unavailable")
    copyFileSync(join(dir, stem + "." + ext), join(samples, "preview." + ext))
    report.video[ext] = verifyMovie(
      join(dir, stem + "." + ext),
      codec,
      frames.map((frame) => ({ frame, reference: name(frame), save: name(frame, ext) })),
      dir,
    )
    if (process.argv.includes("--chrome")) await playMovie(ext)
  }
  for (const ext of ["json", "html", "mp4", "webm"]) {
    const file = stem + "." + ext
    copyFileSync(join(dir, file), join(out, file), constants.COPYFILE_EXCL)
  }
  writeFileSync(join(samples, "report.json"), JSON.stringify(report, null, 2))
  console.log("Verified", stem, "in", out)
} finally {
  rmSync(dir, { force: true, recursive: true })
}
