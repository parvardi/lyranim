// Wave 4 gate for the olympiad and 3D TikZ corpus in tests/tikz-v22.
//
// For every fixture:
//   1. extract the figure as upgrade-tex does and compile it,
//   2. compare the named points listed in "% @points" with the coordinates
//      PGF itself computes (pdfLaTeX, \pgfpointanchor in canvas space),
//   3. audit the live tape in Chromium in both themes (label overlaps,
//      clipping, KaTeX failures, WCAG AA contrast, browser errors),
//   4. export the final frame with toTikzTexMeasured in both themes,
//      compile each export with pdfLaTeX and re-import it.
// Only these fixed fixtures and their own exports are passed to TeX.
//
//   npm run check:tikz-v22 [-- --require-tex]
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { spawnSync } from "node:child_process"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { compileTikz, extractFigures, fromTikz } from "../dist/index.js"
import { auditTapes } from "./audit.mjs"
import { browserSession } from "./browser.mjs"

const root = "tests/tikz-v22"
const files = readdirSync(root)
  .filter((f) => f.endsWith(".tex"))
  .sort()
assert.ok(files.length >= 30, "Expected at least 30 fixtures")
const tex = spawnSync("pdflatex", ["--version"], { encoding: "utf8" })
const haveTeX = tex.status === 0
if (!haveTeX && process.argv.includes("--require-tex")) throw Error("pdflatex is required")
const work = mkdtempSync(join(tmpdir(), "lyranim-tikz-v22-"))
// Coordinates must agree with PGF within 0.03 mm in input space. PGF uses
// fixed-point dimensions, five-digit trigonometry and Bézier circles.
const tolerance = 0.003
function pdflatex(name, source) {
  writeFileSync(join(work, name + ".tex"), source)
  const r = spawnSync(
    "pdflatex",
    ["-no-shell-escape", "-interaction=nonstopmode", "-halt-on-error", name + ".tex"],
    { cwd: work, encoding: "utf8", timeout: 90000, maxBuffer: 16 * 1024 * 1024 },
  )
  if (r.status !== 0)
    throw Error("pdfLaTeX failed for " + name + "\n" + (r.stdout ?? "").slice(-1500))
  return r.stdout
}
const probe = String.raw`\newdimen\lyxpos\newdimen\lyypos
\newcommand{\lypointtest}[1]{\pgfextractx{\lyxpos}{\pgfpointanchor{#1}{center}}\pgfextracty{\lyypos}{\pgfpointanchor{#1}{center}}\typeout{NATIVE-#1=\number\lyxpos,\number\lyypos}}
`
const formulas = (items) =>
  items
    .filter((x) => x.kind === "tex")
    .map((x) => x.value)
    .sort()
const results = []
const native = {}
const shots = "output/overnight-unify/tikz-v22"
mkdirSync(shots, { recursive: true })
const session = await browserSession()
try {
  for (const file of files) {
    const text = readFileSync(join(root, file), "utf8")
    const name = file.replace(/\.tex$/, "")
    const points = (/^% @points (.+)$/m.exec(text)?.[1] ?? "").trim().split(/\s+/).filter(Boolean)
    const { figures, diagnostics } = extractFigures(text)
    assert.deepEqual(diagnostics, [], file)
    assert.equal(figures.length, 1, file)
    const [figure] = figures
    assert.deepEqual(figure.diagnostics, [], file)
    const { coordinates, items } = compileTikz(figure.source, {
      animate: false,
      draggable: false,
      origin: [0, 0],
      scale: 1,
    })
    const row = { file, title: figure.title, context: figure.context, points: points.length }
    // 2. Native coordinates
    if (haveTeX && points.length) {
      for (const p of points) assert.ok(coordinates[p], file + " lacks " + p)
      const at = text.lastIndexOf("\\end{tikzpicture}")
      const doc =
        text
          .slice(0, at)
          .replace(
            "\\begin{document}",
            probe + "\\begin{document}\n\\lyxpos=1cm\\typeout{UNIT=\\number\\lyxpos}",
          ) +
        "{\\pgftransformreset\n" +
        points.map((p) => "\\lypointtest{" + p + "}\n").join("") +
        "}" +
        text.slice(at)
      const log = pdflatex(name + "-native", doc)
      const unit = Number(/UNIT=(\d+)/.exec(log)?.[1])
      assert.ok(unit > 0)
      let max = 0
      const seen = new Set()
      for (const [, key, x, y] of log.matchAll(/NATIVE-([\w]+)=(-?\d+),(-?\d+)/g)) {
        const ours = coordinates[key]
        const err = Math.hypot(ours[0] - x / unit, ours[1] - y / unit)
        assert.ok(err <= tolerance, file + " " + key + " differs by " + err + " cm")
        ;(native[file] ??= {})[key] = [x / unit, y / unit].map((v) => Math.round(v * 1e6) / 1e6)
        max = Math.max(max, err)
        seen.add(key)
      }
      assert.deepEqual([...seen].sort(), [...points].sort(), file + " native points")
      row.maxErrorCm = max
    }
    // 3. Live tape audit in both themes
    const tape = fromTikz(figure.source, { title: figure.title })
    assert.ok(tape.blocks[0].items.length, file)
    const audit = await auditTapes(session, [tape], { both: true, fps: 4, allSliders: true })
    row.audit = audit
    assert.equal(audit.failed + audit.browserErrors, 0, file + " " + JSON.stringify(audit))
    for (const k of ["overlaps", "clipped", "broken", "contrast"])
      assert.equal(audit[k], 0, file + " " + k)
    assert.ok(audit.minContrast >= 4.5, file + " contrast " + audit.minContrast)
    // Keep the final frame of each theme for visual review.
    for (const theme of ["obsidian-cinema", "warm-monograph"]) {
      await session.page.evaluate(
        async ([t, theme]) => {
          await load({ ...t, theme })
          p.seek(t.duration)
          await document.fonts.ready
        },
        [tape, theme],
      )
      await session.page
        .locator("#mount")
        .screenshot({ path: join(shots, name + "-" + theme + ".png") })
    }
    // 4. Exported TeX compiles and round-trips
    row.exports = []
    for (const theme of ["warm-monograph", "obsidian-cinema"]) {
      const before = session.errors.length
      const out = await session.page.evaluate(
        ([t, theme]) => L.toTikzTexMeasured(t, t.duration * 1000, { theme }),
        [tape, theme],
      )
      assert.equal(session.errors.length, before, file + " export error")
      if (haveTeX) pdflatex(name + "-" + theme, out)
      const back = fromTikz(out, { animate: false, draggable: false })
      assert.deepEqual(formulas(back.blocks[0].items), formulas(items), file + " formulas")
      row.exports.push({ theme, bytes: out.length, compiled: haveTeX })
    }
    results.push(row)
    console.error("ok", file, row.maxErrorCm ?? "", audit.checks, "checks")
  }
} finally {
  await session.close()
  rmSync(work, { recursive: true, force: true })
}
const summary = {
  fixtures: results.length,
  pdflatex: haveTeX ? tex.stdout.split("\n")[0] : null,
  nativePoints: results.reduce((s, r) => s + (r.maxErrorCm === undefined ? 0 : r.points), 0),
  maxErrorCm: Math.max(0, ...results.map((r) => r.maxErrorCm ?? 0)),
  toleranceCm: tolerance,
  auditChecks: results.reduce((s, r) => s + r.audit.checks, 0),
  overlaps: results.reduce((s, r) => s + r.audit.overlaps, 0),
  minContrast: Math.min(...results.map((r) => r.audit.minContrast)),
  exportsCompiled: results.reduce((s, r) => s + r.exports.filter((e) => e.compiled).length, 0),
}
// Measured PGF coordinates, kept separate from the compiler's model. Only
// --update rewrites the committed copy that npm test compares against.
if (haveTeX && process.argv.includes("--update"))
  writeFileSync(
    join(root, "native.json"),
    JSON.stringify(
      {
        source: "pdfLaTeX \\pgfpointanchor in canvas centimetres, rounded to 1e-6",
        engine: summary.pdflatex,
        toleranceCm: tolerance,
        points: native,
      },
      null,
      1,
    ) + "\n",
  )
mkdirSync("output/overnight-unify", { recursive: true })
writeFileSync(
  "output/overnight-unify/tikz-v22.json",
  JSON.stringify({ summary, results }, null, 2) + "\n",
)
console.log(JSON.stringify(summary, null, 2))
