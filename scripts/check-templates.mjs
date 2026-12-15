// Standalone templates and native SDK examples, including reverse seeks.
// Run after npm run compile. Never execute a submitted Python program.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdtempSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { chromium, firefox, webkit } from "playwright"
import * as L from "lyranim"
import { LYRANIM_CAPABILITIES as caps } from "lyranim/capabilities"
import measurements from "../examples/manim-measurements.mjs"
import { standaloneHTML } from "./standalone.mjs"

const engine = process.argv[2] ?? "chromium"
assert.ok(["chromium", "firefox", "webkit"].includes(engine))
const templates = caps.studioTemplates
  .filter((t) => t.source)
  .map((t) => [t.id, t.lang === "tikz" ? L.fromTikz(t.source) : L.parseTape(t.source)])
const lens = execFileSync(
  process.execPath,
  ["scripts/cli.mjs", "from-manim", "examples/manim-lens.py"],
  { encoding: "utf8" },
)
templates.push(["mean", measurements(L)], ["slope", L.parseTape(lens)])
const browser = await { chromium, webkit, firefox }[engine].launch()
const errors = []
const dir = mkdtempSync(join(tmpdir(), "lyranim-templates-"))
try {
  const page = await browser.newPage({
    offline: engine !== "webkit",
    viewport: { width: 320, height: 675 },
  })
  // In WebKit offline mode blocks file: as well. Always block HTTP(S)
  // and check every request, including attempts that were aborted.
  await page.route(/^https?:/i, (r) => r.abort())
  page.on("pageerror", (e) => errors.push(String(e)))
  page.on("request", (r) => {
    if (!/^(data|blob|file):/.test(r.url())) errors.push(r.url().slice(0, 180))
  })
  let checks = 0
  for (const [index, [id, tape]] of templates.entries()) {
    const file = join(dir, index + ".html")
    writeFileSync(file, standaloneHTML(tape))
    await page.goto(pathToFileURL(file).href)
    for (const width of [320, 390, 960]) {
      await page.setViewportSize({ width, height: 685 })
      for (const theme of Object.keys(L.themes)) {
        const result = await page.evaluate(async (theme) => {
          const p = await document.querySelector("lyranim-player").ready
          p.setTheme(theme)
          await document.fonts.ready
          const problems = []
          const times = [0, 0.15, 0.3, 0.45, 0.5, 0.6, 0.75, 0.9, 1, 0.66, 0.33, 0]
          for (const fraction of times) {
            p.seek(fraction * p.tape.duration)
            await document.fonts.ready
            const { clipped, overlaps, broken, contrast, cvdContrast } = p.audit()
            if (
              clipped.length +
              overlaps.length +
              contrast.length +
              broken.length +
              cvdContrast.length
            )
              problems.push({ fraction, clipped, overlaps, broken, contrast, cvdContrast })
          }
          return { problems, checks: times.length }
        }, theme)
        if (result.problems.length) errors.push({ id, width, theme, problems: result.problems })
        checks += result.checks
      }
    }
  }
  assert.equal(errors.length, 0, JSON.stringify(errors, null, 2))
  console.log(
    engine,
    templates.length,
    "standalone examples,",
    checks,
    "frames clear, no external requests",
  )
} finally {
  await browser.close()
  rmSync(dir, { recursive: true, force: true })
}
