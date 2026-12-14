// Check only the repository's own freshly generated files. Run npm run
// worksheets first. LuaLaTeX and Poppler are optional release tools.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { chromium } from "playwright"
import { showcase } from "../dist/showcase/index.js"
import meta from "../package.json" with { type: "json" }

const dir = (process.argv[2] ?? "output/pdf") + "/"
const tmp = "tmp/pdfs/print-tex/"
mkdirSync(tmp, { recursive: true })
const pdf = dir + "lyranim-worksheets-" + meta.version + ".pdf"
const execute = (program, args) =>
  execFileSync(program, args, { encoding: "utf8", maxBuffer: 8_000_000, timeout: 120_000 })
function pages(file) {
  return Number(execute("pdfinfo", [file]).match(/^Pages:\s+(\d+)/m)?.[1])
}
assert.equal(pages(pdf), showcase.length)
const text = execute("pdftotext", ["-layout", pdf, "-"]).split("\f")
const fonts = execute("pdffonts", [pdf]).trim().split("\n").slice(2)
assert.ok(
  fonts.length && fonts.every((s) => /\byes\s+yes\s+yes\s+\d+\s+\d+\s*$/.test(s)),
  "Expected embedded, subsetted fonts with Unicode mapping",
)

const print = [],
  errors = []
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } })
  page.on("pageerror", (e) => errors.push(e.message))
  await page.route(/^https?:/, (route) => {
    errors.push(route.request().url())
    return route.abort()
  })
  await page.context().setOffline(true)
  for (const [i, t] of showcase.entries()) {
    const id = String(i + 1).padStart(2, "0")
    const base = dir + id
    assert.ok(text[i].replace(/\s/g, "").includes(t.title.replace(/\s/g, "")), id + " PDF heading")
    await page.goto(pathToFileURL(base + ".svg").href)
    const info = await page.evaluate(async () => {
      await document.fonts.ready
      const doc = document.documentElement
      if (
        doc.tagName !== "svg" ||
        doc.getAttribute("viewBox") !== "0 0 960 540" ||
        document.querySelector("parsererror,[data-broken]")
      )
        throw Error("Invalid SVG document")
      const labels = [...document.querySelectorAll(".ly-type")]
      const math = labels.filter((el) => el.hasAttribute("data-latex"))
      for (const label of labels) {
        const r = label.getBoundingClientRect()
        if (
          !r.width ||
          !r.height ||
          r.left < 0 ||
          r.top < 0 ||
          r.right > 960.01 ||
          r.bottom > 540.01
        )
          throw Error("Empty or clipped label " + label.textContent)
      }
      if (
        math.some((el) => !el.querySelector(".katex") || getComputedStyle(el).userSelect === "none")
      )
        throw Error("Missing selectable formula")
      const active = [...document.fonts].filter((font) => font.status !== "unloaded")
      if (active.some((f) => f.status !== "loaded")) throw Error("Missing font")
      return { labels: labels.length, math: math.length, fonts: active.length }
    })
    assert.ok(info.labels && info.math && info.fonts, id + " missing content")
    await page.screenshot({ path: tmp + id + "-svg.png" })
    const out = execute("lualatex", [
      "--interaction=nonstopmode",
      "--halt-on-error",
      "--no-shell-escape",
      "--output-directory=" + tmp,
      base + ".tex",
    ])
    const file = tmp + id + ".pdf"
    assert.equal(pages(file), 1)
    // The first label has the same authored anchor, 42 px, in every study.
    // Spaces in a resizebox shrink the graphic and move this label right.
    const pdfBoxes = execute("pdftotext", ["-bbox", file, "-"])
    const width = Number(pdfBoxes.match(/<page width="([\d.]+)"/)?.[1])
    // Poppler can extract the title before the plate number.
    const plate = [
      ...pdfBoxes.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)"[^>]*>([^<]*)</g),
    ].find((m) => m[3] === id && Number(m[2]) < 85)
    assert.ok(plate, "Missing study number " + id)
    const left = Number(plate[1])
    const margin = (16 * 72) / 25.4
    const expected = margin + ((width - 2 * margin) * 42) / 960
    assert.ok(Math.abs(left - expected) < 0.2, id + " anchor at " + left + " expected " + expected)
    assert.doesNotMatch(out, /Missing character:|Overfull \\[hv]box/)
    const warnings = readFileSync(tmp + id + ".log", "utf8")
      .split("\n")
      .filter((v) => v.includes("Warning:"))
    print.push({ id, title: t.title, ...info, left, warnings })
    console.log(id, t.title, info, warnings.length)
  }
  assert.deepEqual(errors, [])
  writeFileSync(tmp + "report.json", JSON.stringify({ pages: print, fonts }, null, 2))
  console.log("Checked", print.length, "PDF pages, offline SVGs and LuaLaTeX documents.")
} finally {
  await browser.close()
}
