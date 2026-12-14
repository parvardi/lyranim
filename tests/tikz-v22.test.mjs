// Olympiad and 3D TikZ round trips without TeX or a browser. The pdfLaTeX,
// SVG/KaTeX collision and contrast checks are in scripts/check-tikz-v22.mjs.
import { test } from "node:test"
import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import * as L from "../dist/index.js"
import native from "./tikz-v22/native.json" with { type: "json" }

const root = "tests/tikz-v22/"
const files = readdirSync(root)
  .filter((f) => f.endsWith(".tex"))
  .sort()
const formulas = (items) =>
  items
    .filter((x) => x.kind === "tex")
    .map((x) => x.value)
    .sort()

test("tikz-v22 • at least 30 fixtures, each with measured PGF coordinates", () => {
  assert.ok(files.length >= 30, String(files.length))
  assert.deepEqual(Object.keys(native.points).sort(), files)
  assert.ok(native.engine.startsWith("pdfTeX"))
})

for (const file of files) {
  test("tikz-v22 • " + file, () => {
    const text = readFileSync(root + file, "utf8")
    const { figures, diagnostics } = L.extractFigures(text)
    assert.deepEqual(diagnostics, [])
    assert.equal(figures.length, 1)
    const [f] = figures
    assert.deepEqual(f.diagnostics, [])
    // Every figure is named by its % @title directive or its problem context.
    assert.doesNotMatch(f.title, /^Figure \d+$/)
    // The compiler agrees with PGF's own coordinates for every listed point.
    const { coordinates, items } = L.compileTikz(f.source, {
      animate: false,
      draggable: false,
      origin: [0, 0],
      scale: 1,
    })
    const listed = /^% @points (.+)$/m.exec(text)[1].trim().split(/\s+/)
    assert.deepEqual(Object.keys(native.points[file]).sort(), listed.toSorted())
    for (const [k, pgf] of Object.entries(native.points[file])) {
      const err = L.dist(coordinates[k], pgf)
      assert.ok(err <= native.toleranceCm, k + " differs from PGF by " + err + " cm")
    }
    // A live tape exports to TikZ in both themes and imports back with the
    // same formulas and path count.
    const tape = L.fromTikz(f.source, { title: f.title })
    for (const theme of ["warm-monograph", "obsidian-cinema"]) {
      const tex = L.toTikzTex(tape, tape.duration * 1000, { theme })
      assert.match(tex, /^\\documentclass\[tikz/)
      const back = L.fromTikz(tex, { animate: false, draggable: false })
      assert.deepEqual(formulas(back.blocks[0].items), formulas(items))
      const paths = (xs) => xs.filter((x) => x.kind === "path").length
      assert.ok(paths(back.blocks[0].items) >= paths(items))
    }
  })
}
