import { spawnSync } from "node:child_process"
import { readFileSync, mkdirSync } from "node:fs"
import { createHash } from "node:crypto"
import assert from "node:assert/strict"
import { join, basename } from "node:path"
import { fromTikz, parseTape, markup, compileTikz } from "../dist/index.js"
// Only compile the reviewed project fixture and its freshly generated exports.
const root = "output/v2.1/manuscript"
const dir = "output/v2.1/tex"
mkdirSync(dir, { recursive: true })
const fixture = "examples/manuscript.tex"
const read = (name) => readFileSync(join(root, name), "utf8")
const hash = (s) => createHash("sha256").update(s).digest("hex")
const m = JSON.parse(read("manifest.json"))
const source = readFileSync(fixture, "utf8")
assert.equal(m.sha256, hash(source))
assert.equal(m.summary.figures, 4)
assert.equal(m.summary.passed, 4)
assert.equal(m.summary.errors, 0)
assert.deepEqual(
  m.figures.map((e) => e.kind),
  ["tikzpicture", "tikzpicture", "tikzcd", "pgfplots"],
)
let labels = 0
const native = [fixture]
for (const [i, e] of m.figures.entries()) {
  const id = "figure-00" + (i + 1)
  assert.equal(e.tex, id + ".tex")
  const original = read(id + ".source.tex")
  assert.equal(source.slice(e.span.start, e.span.end), original)
  assert.equal(e.sha256, hash(original))
  const tape = parseTape(read(id + ".json"))
  assert.deepEqual(tape.blocks[0].lines, e.lines)
  const { items, coordinates } = compileTikz(tape.metadata.manuscript.source)
  if (!i) {
    assert.deepEqual(coordinates.H, [2.4, 0])
    assert.ok(items.some((x) => x.value === "\\alpha"))
    assert.deepEqual(tape.timeline, [
      { id: "triangle", time: 0 },
      { id: "altitude", time: 1.4 },
    ])
  } else if (i === 1) {
    const x = Math.sqrt(2.5 ** 2 - 1)
    assert.ok(Math.abs(coordinates.U[0] + x) < 1e-10 && Math.abs(coordinates.V[0] - x) < 1e-10)
    assert.ok(Math.abs(coordinates.C[1] + 1 - 0.9 * x * Math.sin((55 * Math.PI) / 180)) < 1e-10)
    const changed = compileTikz(tape.metadata.manuscript.source, { params: { turnRatio: 0.55 } })
    assert.ok(changed.coordinates.C[1] > coordinates.C[1])
  }
  assert.equal(e.texSHA256, hash(read(e.tex)))
  const frozen = fromTikz(read(e.tex), { animate: false, draggable: false })
  const math = (xs) =>
    xs
      .filter((x) => x.kind === "tex")
      .map((x) => x.value)
      .sort()
  const formulas = math(frozen.blocks[0].items)
  assert.deepEqual(formulas, math(items))
  for (const f of formulas) markup(f)
  labels += formulas.length
  native.push(join(root, e.tex))
}
native.push(join(root, "manifest.tex"))
for (const f of native) {
  const run = spawnSync(
    "pdflatex",
    [
      "-no-shell-escape",
      "-halt-on-error",
      "-interaction=nonstopmode",
      "-output-directory=" + dir,
      f,
    ],
    { encoding: "utf8", timeout: 60000 },
  )
  if (run.error) throw run.error
  if (run.status !== 0 || /Missing character:|Overfull \\[hv]box/.test(run.stdout))
    throw Error(f + " failed\n" + run.stdout.slice(-1800))
  if (f.endsWith("manifest.tex")) assert.match(run.stdout, /\(4 pages,/)
  console.log("pdfLaTeX", basename(f))
}
console.log("Verified", native.length, "documents and", labels, "round-trip formulas")
