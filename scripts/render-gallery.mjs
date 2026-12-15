import { mkdir, writeFile } from "node:fs/promises"
import { createHash } from "node:crypto"
import { gzipSync } from "node:zlib"
import { showcase } from "../dist/showcase/index.js"
import { browserSession } from "./browser.mjs"
const root = "gallery/renders"
const pass = process.env.LYRANIM_PASS ?? "current"
if (!/^[\w-]+$/.test(pass)) throw Error("Invalid review folder")
const archive = root + "/reviews/" + pass
await mkdir(archive, { recursive: true })
const themes = ["obsidian-cinema", "warm-monograph"]
const stills = [15, 45, 75, 100],
  strip = [10, 30, 50, 70, 90, 100]
const checkpoints = [...new Set([...stills, ...strip])].sort((a, b) => a - b)
const id = (i) => String(i + 1).padStart(2, "0")
const sha = (b) => createHash("sha256").update(b).digest("hex")
const session = await browserSession(true)
const { page } = session
const reports = []
const summary = {
  scenes: showcase.length,
  frames: 0,
  overlaps: 0,
  clipped: 0,
  broken: 0,
  contrast: 0,
  cvdContrast: 0,
  minContrast: 21,
  minCvdContrast: { deuteranopia: 21, protanopia: 21 },
  peakGzipBytes: 0,
  errors: 0,
}
const save = async (name, file) => {
  const png = await page.evaluate((k) => window[k].toDataURL().split(",")[1], name)
  const buf = Buffer.from(png, "base64")
  await writeFile(file + ".png", buf)
  return sha(buf)
}
const sheets = {}
try {
  await page.evaluate(() => {
    window.canvas = (w, h) => {
      const c = document.createElement("canvas")
      c.width = w
      c.height = h
      return c
    }
    window.grid = canvas(1920, 1080)
    window.original = canvas(1920, 810)
    window.paint = (c, img, x, y, w, h) => {
      const ctx = c.getContext("2d")
      ctx.imageSmoothingQuality = "high"
      ctx.drawImage(img, x, y, w, h)
    }
  })
  for (const [i, tape] of showcase.entries()) {
    const dir = root + "/" + id(i)
    await mkdir(dir, { recursive: true })
    const body = JSON.stringify(tape)
    await writeFile(dir + "/tape.json", body)
    const bytes = gzipSync(body).length
    summary.peakGzipBytes = Math.max(bytes, summary.peakGzipBytes)
    const report = { id: id(i), title: tape.title, bytes, themes: {} }
    const original = tape.theme ?? themes[0]
    await page.evaluate((i) => {
      window.motion = canvas(1920, 360)
      window.legacy = canvas(1920, 1080)
      if (i % 3 === 0) {
        grid.getContext("2d").clearRect(0, 0, grid.width, grid.height)
        original.getContext("2d").clearRect(0, 0, original.width, original.height)
      }
    }, i)
    for (const [j, theme] of themes.entries()) {
      const path = dir + "/" + theme
      await mkdir(path, { recursive: true })
      await page.evaluate(
        async ({ tape, theme }) => {
          await load(tape, { theme })
          window.sheet = canvas(1920, 720)
        },
        { tape, theme },
      )
      const frames = []
      for (const percent of checkpoints) {
        const r = await page.evaluate(async (k) => {
          const result = await at(k / 100)
          // Settle the composited glyph layer before capturing its edges.
          await new Promise(requestAnimationFrame)
          return result
        }, percent)
        const image = await page.screenshot({
          path: path + "/" + percent + ".png",
          animations: "disabled",
        })
        if (image.readUInt32BE(16) !== 1920 || image.readUInt32BE(20) !== 1080)
          throw Error("Expected 2× capture")
        if (theme === original) await writeFile(dir + "/" + percent + ".png", image)
        const a = strip.indexOf(percent),
          b = theme === original ? stills.indexOf(percent) : -1
        if (a >= 0 || b >= 0)
          await page.evaluate(
            async ({ url, i, j, a, b }) => {
              const img = new Image()
              img.src = url
              await img.decode()
              if (a >= 0) {
                paint(sheet, img, (a % 3) * 640, Math.floor(a / 3) * 360, 640, 360)
                paint(motion, img, a * 320, j * 180, 320, 180)
                paint(grid, img, a * 320, ((i % 3) * 2 + j) * 180, 320, 180)
              }
              if (b >= 0) {
                paint(legacy, img, (b % 2) * 960, Math.floor(b / 2) * 540, 960, 540)
                paint(original, img, b * 480, (i % 3) * 270, 480, 270)
              }
            },
            { url: "data:image/png;base64," + image.toString("base64"), i, j, a, b },
          )
        frames.push({ at: percent / 100, sha256: sha(image), ...r })
        summary.frames++
        summary.minContrast = Math.min(summary.minContrast, r.minContrast)
        for (const vision of Object.keys(summary.minCvdContrast)) {
          const ratio = r.minCvdContrast[vision]
          if (!Number.isFinite(ratio)) throw Error("Missing contrast for " + vision)
          summary.minCvdContrast[vision] = Math.min(summary.minCvdContrast[vision], ratio)
        }
        for (const k of ["overlaps", "clipped", "broken", "contrast", "cvdContrast"]) {
          summary[k] += r[k].length
          if (r[k].length) console.error(id(i), theme, percent, k, r[k].slice(0, 6))
        }
      }
      await save("sheet", path + "/contact")
      report.themes[theme] = frames
    }
    report.frames = report.themes[original].filter((f) => stills.includes(Math.round(f.at * 100)))
    await save("legacy", dir + "/contact")
    await save("motion", dir + "/motion")
    reports.push(report)
    if (i % 3 === 2 || i === showcase.length - 1) {
      const label = id(i - (i % 3)) + "-" + id(i)
      sheets[label] = await save("grid", archive + "/" + label)
      sheets[label + "-original"] = await save("original", archive + "/" + label + "-original")
    }
    console.log(id(i), tape.title, bytes)
  }
  summary.errors = session.errors.length
  const telemetry = JSON.stringify(reports, null, 2)
  await writeFile(root + "/telemetry.json", telemetry)
  await writeFile(
    archive + "/report.json",
    JSON.stringify({ summary, sheets, telemetrySHA256: sha(telemetry), reports }),
  )
  console.log(JSON.stringify(summary))
  if (
    summary.overlaps +
      summary.clipped +
      summary.broken +
      summary.contrast +
      summary.cvdContrast +
      summary.errors ||
    summary.peakGzipBytes >= 45000
  )
    process.exitCode = 1
} finally {
  await session.close()
}
