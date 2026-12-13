// A second rendering path for the study films. The CLI captured stills in
// increasing time. Seek the standalone Web Component backward, check its
// layout and compare the decoded film to the PNGs by absolute frame index.
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { setTimeout as delay } from "node:timers/promises"
import { chromium } from "playwright"
import { compareMovie } from "./movie-metrics.mjs"
import meta from "../package.json" with { type: "json" }

const release = resolve(process.argv[2] ?? "output/v2/release")
const lessons = resolve("output/v2/lessons")
const telemetry = resolve("gallery/renders/telemetry.json")
const out = resolve("output/v2/playback")
const read = (path) => JSON.parse(readFileSync(path, "utf8"))
const sum = (bytes) => createHash("sha256").update(bytes).digest("hex")
const hash = (path) => sum(readFileSync(path))
const manifest = read(join(lessons, "report.json"))
const { packageSHA256, telemetrySHA256 } = manifest
assert.equal(hash(join(release, "lyranim-" + meta.version + ".tgz")), packageSHA256)
assert.equal(hash(telemetry), telemetrySHA256)
assert.equal(manifest.lessons.length, 36)
assert.deepEqual(manifest.different, [])
assert.deepEqual(manifest.errors, [])
const masters = read(telemetry)
const report = {
  packageSHA256,
  telemetrySHA256,
  direction: "reverse",
  films: [],
  frames: 0,
  boxes: 0,
  minContrast: 21,
  minRGBSSIM: 1,
  errors: [],
}
mkdirSync(out, { recursive: true })

// --follow allows the two processes to overlap on a multicore host. Only
// consume a complete movie with a matching producer report and digest.
async function published(path) {
  if (process.argv.includes("--follow")) {
    const until = Date.now() + 1800000
    while (!existsSync(path) && Date.now() < until) await delay(2500)
  }
  assert.ok(existsSync(path), "Run check-films first. Missing " + path)
}
const browser = await chromium.launch()
try {
  const page = await browser.newPage({
    viewport: { width: 960, height: 810 },
    deviceScaleFactor: 2,
  })
  await page.context().setOffline(true)
  let url
  page.on("pageerror", (e) => report.errors.push(e.message))
  page.on("request", (r) => {
    if (r.url() !== url && !/^(data|blob):/.test(r.url())) report.errors.push(r.url().slice(0, 160))
  })
  for (const [i, lesson] of manifest.lessons.entries()) {
    const { id, stem, title, theme, tapeSHA256, htmlSHA256 } = lesson
    assert.equal(id, String(i + 1).padStart(2, "0"))
    assert.match(stem, /^\d\d-[a-z0-9-]+$/)
    const html = join(lessons, stem + ".html")
    const tape = join(lessons, stem + ".json")
    const video = resolve("output/v2/films", stem + ".mp4")
    assert.equal(hash(html), htmlSHA256)
    assert.equal(hash(tape), tapeSHA256)
    const ref = masters[i]
    assert.equal(ref.id, id)
    assert.equal(ref.title, title)
    const samples = new Map(
      ref.themes[theme].filter((f) => f.at < 1).map((f) => [Math.round(f.at * 600), f]),
    )
    assert.equal(samples.size, 8)
    url = pathToFileURL(html).href
    await page.goto(url)
    const scene = await page.evaluate(async () => {
      const p = await document.querySelector("lyranim-player").ready
      if (p.playing || p.time !== 0 || p.tape.duration !== 10) throw Error("Unexpected transport")
      return p.tape
    })
    assert.deepEqual(scene, read(tape))
    const result = {
      id,
      stem,
      title,
      theme,
      htmlSHA256,
      tapeSHA256,
      frames: [],
      issues: [],
      different: [],
    }
    const tmp = mkdtempSync(join(tmpdir(), "lyranim-playback-"))
    console.log(id, title, new Date().toISOString())
    try {
      for (let index = 599; index >= 0; index--) {
        const layout = await page.evaluate(async (n) => {
          const el = document.querySelector("lyranim-player")
          el.currentTime = n / 60
          if (el.player.time !== n / 60) throw Error("Clock mismatch " + n)
          await document.fonts.ready
          let r = el.player.audit()
          if (document.fonts.status === "loading") {
            await document.fonts.ready
            r = el.player.audit()
          }
          await new Promise(requestAnimationFrame)
          const { boxes, minContrast, broken, overlaps, clipped, contrast } = r
          return { boxes, minContrast, broken, overlaps, clipped, contrast }
        }, index)
        const { boxes, minContrast, broken, overlaps, clipped, contrast } = layout
        if (broken.length + overlaps.length + clipped.length + contrast.length)
          result.issues.push({ index, broken, overlaps, clipped, contrast })
        const name = "frame-" + String(index).padStart(6, "0") + ".png"
        const png = await page.screenshot({
          path: join(tmp, name),
          clip: { x: 0, y: 0, width: 960, height: 540 },
          animations: "disabled",
        })
        assert.equal(png.readUInt32BE(16), 1920)
        assert.equal(png.readUInt32BE(20), 1080)
        const sha256 = sum(png)
        result.frames[index] = { sha256, boxes: boxes.length, minContrast }
        const master = samples.get(index)
        if (master) {
          assert.deepEqual(boxes, master.boxes, id + " at " + index)
          if (sha256 !== master.sha256) {
            result.different.push(index)
            writeFileSync(join(out, id + "-" + index + ".png"), png)
          }
        }
        report.frames++
        report.boxes += boxes.length
        report.minContrast = Math.min(report.minContrast, minContrast)
      }
      await published(video)
      const encoded = read("output/v2/film-frames/" + id + "-report.json")
      assert.equal(encoded.packageSHA256, packageSHA256)
      assert.equal(encoded.telemetrySHA256, telemetrySHA256)
      assert.equal(encoded.tapeSHA256, tapeSHA256)
      assert.equal(encoded.sha256, hash(video))
      result.videoSHA256 = encoded.sha256
      const { scores, minimum, worst } = compareMovie(video, join(tmp, "frame-%06d.png"))
      Object.assign(result, { scores, minimum, worst })
      const file = id + ".json"
      writeFileSync(join(out, file), JSON.stringify(result, null, 2))
      report.films.push({ id, file, sha256: hash(join(out, file)), minimum, worst })
      report.minRGBSSIM = Math.min(report.minRGBSSIM, minimum)
      console.log(
        id,
        scores.length,
        "RGB comparisons, minimum",
        minimum,
        "at",
        worst,
        "issues",
        result.issues.length,
        "changed",
        result.different.length,
      )
      assert.deepEqual(result.issues, [])
      assert.deepEqual(result.different, [])
      assert.deepEqual(report.errors, [])
      assert.ok(minimum > 0.96)
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  }
  await published("output/v2/films/report.json")
  const reel = read("output/v2/films/report.json")
  assert.equal(reel.packageSHA256, packageSHA256)
  assert.equal(reel.frames, report.frames)
  assert.equal(report.frames, 21600)
  assert.equal(report.films.length, 36)
  assert.deepEqual(report.errors, [])
  writeFileSync(join(out, "report.json"), JSON.stringify(report, null, 2))
  console.log(
    report.frames,
    "frames,",
    report.boxes,
    "boxes, minimum text contrast",
    report.minContrast,
    "minimum RGB SSIM",
    report.minRGBSSIM,
  )
} finally {
  await browser.close()
}
