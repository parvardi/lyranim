// Compare an independent offline site running the release IIFE with the
// gallery's measured ESM captures. Run render:gallery on this host first.
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { chromium } from "playwright"

const sha = (bytes) => createHash("sha256").update(bytes).digest("hex")
const bundle = await readFile(process.argv[2] ?? "dist/lyranim-embed.global.js")
const folder = "gallery/renders"
const telemetry = await readFile(folder + "/telemetry.json")
const reference = JSON.parse(telemetry)
assert.equal(reference.length, 36)
const browser = await chromium.launch()
const errors = [],
  frames = []
const summary = {
  bundleSHA256: sha(bundle),
  telemetrySHA256: sha(telemetry),
  frames: 0,
  different: 0,
  boxes: 0,
  errors: 0,
}
try {
  const page = await browser.newPage({
    viewport: { width: 960, height: 540 },
    deviceScaleFactor: 2,
  })
  await page.context().setOffline(true)
  page.context().on("request", (r) => {
    if (!/^(?:data|blob):/.test(r.url())) errors.push(r.url().slice(0, 120))
  })
  page.on("pageerror", (e) => errors.push(e.message))
  // Inherited properties cross shadow boundaries. The host is deliberately
  // a poor environment for formulae, with other rules that target KaTeX.
  await page.setContent(
    '<!doctype html><style>body{margin:0;font:italic 800 22px/2 serif;text-transform:uppercase;letter-spacing:1px;word-spacing:4px;direction:rtl}.katex,.ly-type,path,svg{display:none!important}</style><lyranim-player controls="false"></lyranim-player>',
  )
  await page.addScriptTag({ content: bundle.toString("utf8") })
  for (const [i, study] of reference.entries()) {
    const id = String(i + 1).padStart(2, "0")
    assert.equal(study.id, id)
    const json = await readFile(folder + "/" + id + "/tape.json", "utf8")
    assert.equal(study.title, JSON.parse(json).title)
    for (const theme of ["obsidian-cinema", "warm-monograph"]) {
      await page.evaluate(
        async ({ json, theme }) => {
          const el = document.querySelector("lyranim-player")
          const url = URL.createObjectURL(new Blob([json], { type: "application/json" }))
          try {
            el.theme = theme
            el.src = url
            await el.ready
          } finally {
            URL.revokeObjectURL(url)
          }
        },
        { json, theme },
      )
      const samples = study.themes[theme]
      assert.deepEqual(
        samples.map((f) => Math.round(f.at * 100)),
        [10, 15, 30, 45, 50, 70, 75, 90, 100],
      )
      for (const { at, sha256, ...expected } of samples) {
        const audit = await page.evaluate(async (f) => {
          const p = document.querySelector("lyranim-player").player
          p.seek(f * p.tape.duration)
          await document.fonts.ready
          p.audit()
          await document.fonts.ready
          const a = p.audit()
          await new Promise(requestAnimationFrame)
          return a
        }, at)
        const image = await page.screenshot({ animations: "disabled" })
        const actual = sha(image)
        const label = [id, theme, Math.round(at * 100)].join("-")
        if (actual !== sha256) {
          console.error("Image changed", label)
          summary.different++
          await mkdir("output/v2/changed", { recursive: true })
          await writeFile("output/v2/changed/" + label + ".png", image)
        }
        for (const k of Object.keys(expected)) {
          try {
            assert.deepEqual(audit[k], expected[k], label + " " + k)
          } catch (e) {
            errors.push(e.message.slice(0, 180))
          }
        }
        summary.frames++
        summary.boxes += audit.boxes.length
        frames.push({ id, theme, at, sha256: actual })
      }
    }
    console.log(id, study.title, summary.different, "different,", errors.length, "errors")
  }
  summary.errors = errors.length
  console.log(JSON.stringify(summary))
  await mkdir("output/v2", { recursive: true })
  await writeFile("output/v2/embed.json", JSON.stringify({ summary, frames, errors }, null, 2))
  assert.deepEqual(errors.slice(0, 6), [])
  assert.equal(summary.frames, 648)
  assert.equal(summary.different, 0)
} finally {
  await browser.close()
}
