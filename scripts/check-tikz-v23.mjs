// Trusted, checked-in inputs only. TeX is mandatory for this release gate.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { join } from "node:path"
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { compileTikz, fromTikz, extractFigures } from "lyranim/tikz"
import { measure, pdf } from "./pgf-probe.mjs"
import { auditTapes } from "./audit.mjs"
import { browserSession } from "./browser.mjs"

const work = "output/v2.3/tikz-v23",
  root = "tests/tikz-v23"
mkdirSync(work, { recursive: true })
const files = readdirSync(root)
  .filter((f) => f.endsWith(".tex"))
  .sort()
const engine = execFileSync("pdflatex", ["--version"], { encoding: "utf8" }).split("\n")[0]
const report = {
  engine,
  fixtures: files.length,
  nativePoints: 0,
  maxErrorCm: 0,
  toleranceCm: 0.003,
  exportsCompiled: 0,
  auditChecks: 0,
  overlaps: 0,
  minContrast: Infinity,
}
const points = {}
const formulas = (items) =>
  items
    .filter((x) => x.kind === "tex")
    .map((x) => x.value)
    .sort()
const session = await browserSession()
const failures = []
try {
  for (const file of files) {
    try {
      const name = file.slice(0, -4)
      const src = readFileSync(join(root, file), "utf8")
      const { figures, diagnostics } = extractFigures(src)
      assert.deepEqual(diagnostics, [])
      assert.equal(figures.length, 1)
      const [f] = figures
      assert.deepEqual(f.diagnostics, [])
      const raw = compileTikz(f.source, { animate: false, draggable: false })
      points[file] = measure(work, file)
      let worst = 0
      for (const [id, p] of Object.entries(points[file])) {
        const q = raw.coordinates[id]
        assert.ok(q, "Missing " + id)
        const err = Math.hypot(q[0] - p[0], q[1] - p[1])
        assert.ok(err < report.toleranceCm, id + " differs by " + err + " cm")
        worst = Math.max(worst, err)
        report.nativePoints++
      }
      assert.ok(Object.keys(points[file]).length)
      report.maxErrorCm = Math.max(worst, report.maxErrorCm)
      const tape = fromTikz(f.source, { title: f.title })
      const result = await auditTapes(session, [tape], { both: true, fps: 4, allSliders: true })
      writeFileSync(join(work, name + ".json"), JSON.stringify(result))
      report.auditChecks += result.checks
      report.overlaps += result.overlaps
      report.minContrast = Math.min(result.minContrast, report.minContrast)
      for (const theme of ["obsidian-cinema", "warm-monograph"]) {
        const out = await session.page.evaluate(
          async ([t, theme]) => {
            await load({ ...t, theme })
            p.seek(t.duration)
            await document.fonts.ready
            return L.toTikzTexMeasured(t, t.duration * 1000, { theme })
          },
          [tape, theme],
        )
        await session.page
          .locator("#mount")
          .screenshot({ path: join(work, name + "-" + theme + ".png") })
        pdf(work, name + "-" + theme, out)
        const back = fromTikz(out, { animate: false, draggable: false })
        assert.deepEqual(formulas(back.blocks[0].items), formulas(raw.items), "Formula round trip")
        report.exportsCompiled++
      }
      assert.equal(result.failed + result.browserErrors, 0, JSON.stringify(result).slice(0, 600))
      assert.ok(result.minContrast >= 4.5)
      console.log("ok", file, worst, result.checks)
    } catch (e) {
      console.error(file, e.message)
      failures.push(file)
    }
  }
  assert.deepEqual(session.errors, [])
  assert.deepEqual(failures, [])
} finally {
  await session.close()
}
const reference = {
  engine,
  toleranceCm: report.toleranceCm,
  points: JSON.parse(JSON.stringify(points)),
}
const target = join(root, "native.json")
if (process.argv.includes("--update"))
  writeFileSync(target, JSON.stringify(reference, null, 1) + "\n")
else
  assert.deepEqual(
    JSON.parse(readFileSync(target, "utf8")),
    reference,
    "Trusted PGF reference changed",
  )
writeFileSync(join(work, "summary.json"), JSON.stringify(report, null, 2) + "\n")
console.log(report)
