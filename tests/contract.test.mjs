import test from "node:test"
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, writeFileSync, rmSync } from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"
import * as L from "../dist/index.js"

const tape = (...items) => ({
  version: 1,
  title: "Contract",
  duration: 3,
  blocks: [{ start: 0, id: "one", height: 540, items }],
})
const timing = { start: 0, duration: 2 }
function manim(source) {
  const result = spawnSync("python3", ["-I", "scripts/manim.py"], {
    input:
      "class Lesson(Scene):\n    def construct(self):\n" +
      source
        .trim()
        .split("\n")
        .map((line) => "        " + line)
        .join("\n"),
    encoding: "utf8",
  })
  assert.equal(result.status, 0, result.stderr)
  return L.parseTape(result.stdout).blocks[0].items[0]
}
test("Manim • move_to centres an off-centre path", () => {
  const x = manim("edge = Line(LEFT, RIGHT*3).move_to(UP)\nself.add(edge)")
  assert.deepEqual(x.points, [
    [345, 202.5],
    [615, 202.5],
  ])
})
test("Manim • preserve a shape's centre over chained animations", () => {
  const x = manim(
    "s = Square().shift(UP)\nself.play(s.animate.move_to(LEFT))\nself.play(s.animate.shift(RIGHT*2))",
  )
  const end = L.atTime(x, 2)
  assert.deepEqual(L.add(L.mix(x.points[0], x.points[2], 0.5), end.offset), [547.5, 270])
})
test("Manim • match goes to the new equation's location", () => {
  const x = manim(
    'a = MathTex("x").shift(UP)\nb = MathTex("x+x").shift(DOWN)\nself.play(TransformMatchingTex(a,b),run_time=2)',
  )
  assert.deepEqual(L.add(x.at, L.atTime(x, 2).offset), [480, 337.5])
  assert.equal(x.effects.find((e) => e.kind === "match").tex, "x+x")
})
test("v6 • opacity, line width and dash are independent of option order", () => {
  const [x] = L.portableTikz(
    "\\draw[line width=5, dashed, red, opacity=0.4, fill=blue, fill opacity=0.2] (5,60) rectangle (90,130);",
  )
  assert.equal(x.color, "coral")
  assert.equal(x.fill, "cyan")
  assert.equal(x.opacity, 0.4)
  assert.equal(x.fillOpacity, 0.2)
  assert.equal(x.width, 5)
  assert.equal(x.dash, "9 7")
})
test("v6 • preserve explicit cycle and indented timing", () => {
  const [x] = L.portableTikz("  % @beat: 350..750\n\\draw[thick](0,0)--(10,10)--(0,10)--cycle;")
  assert.equal(x.effects[0].start, 0.35)
  assert.equal(x.effects[0].duration, 0.4)
  assert.equal(x.closed, true)
})
const model = { center: [480, 270], scale: 50, timing }
for (const [name, item] of [
  ["missing TeX position", { kind: "tex", value: "x" }],
  [
    "invalid field row",
    {
      kind: "field",
      at: [10, 10],
      width: 100,
      height: 100,
      rows: [["#ff0000", "#0000ff"], ["#123"]],
    },
  ],
  ["invalid merge", L.dotAt([1, 2], { effects: [{ kind: "match", tex: "x", ...timing }] })],
  [
    "invalid term IDs",
    L.tex("x", [100, 200], { effects: [{ kind: "cancel", ids: ["not an ID"], ...timing }] }),
  ],
  [
    "opacity beyond one",
    L.path(
      [
        [0, 0],
        [1, 2],
      ],
      { fill: "cyan", fillOpacity: 2 },
    ),
  ],
  [
    "negative camera distance",
    L.model({ ...model, type: "mesh", shape: "torus", camera: { focal: -1 } }),
  ],
  ["reversed domain", L.model({ ...model, type: "conformal", map: "exp", domain: [-1, 1, 2, -2] })],
  [
    "unknown quadrature rule",
    L.model({ ...model, type: "sums", method: "none", curve: "bell", domain: [0, 1] }),
  ],
  [
    "duplicate handles",
    L.model({
      ...model,
      type: "triangle",
      vertices: [
        [0, 0],
        [3, 0],
        [0, 3],
      ],
      handles: ["A", "B", "B"],
    }),
  ],
  ["foreign font family", L.text("X", [200, 250], { family: "invalid" })],
])
  test("tape • reject " + name, () => assert.throws(() => L.parseTape(tape(item))))

const slider = { name: "x", min: 0, max: 2, step: 1, value: 0, blockId: "one" }
test("tape • reject dangling block controls", () =>
  assert.throws(() => L.parseTape({ ...tape(), sliders: [{ ...slider, blockId: "no" }] })))
test("tape • reject conflicting slider names", () =>
  assert.throws(() => L.parseTape({ ...tape(), sliders: [slider, slider] })))

test("CLI • audit finds an early block slider collision and unsampled TeX errors", () => {
  const a = tape(
    L.tex("A", [300, 270]),
    L.model({
      ...model,
      type: "walk",
      slider: "x",
      range: [0, 2],
      scale: 4,
      timing: { start: 0, duration: 0 },
      points: [
        [300, 270],
        [500, 270],
        [700, 270],
      ],
    }),
    L.tex("\\badControlSequence", [300, 150], { opacity: 0 }),
  )
  a.sliders = [slider]
  a.blocks.push({ id: "two", start: 2, height: 540, items: [L.tex("B")] })
  const dir = mkdtempSync(join(tmpdir(), "lyranim-check-"))
  try {
    const file = join(dir, "test.json")
    writeFileSync(file, JSON.stringify(a))
    const result = spawnSync(
      process.execPath,
      ["scripts/lyranim.mjs", "audit", file, "--all-sliders"],
      { encoding: "utf8" },
    )
    assert.equal(result.status, 1, result.stderr)
    const r = JSON.parse(result.stdout)
    assert.equal(r.failed, 1)
    assert.equal(r.broken, 1)
    assert.equal(r.overlaps, 1)
    assert.match(result.stderr, /slider/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
