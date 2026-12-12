import { test } from "node:test"
import assert from "node:assert/strict"
import * as L from "../dist/index.js"
import { execFileSync } from "node:child_process"
const a = L.tex("x"),
  b = L.dotAt([100, 100]),
  z = L.path([
    [0, 0],
    [2, 2],
  ])
const gen = () =>
  L.scene("Example", function* () {
    yield L.play(L.Write(a), L.Create(b))
    yield L.LaggedStart([L.MoveTo(b, [200, 200]), L.Indicate(a)], 0.5)
    yield L.TransformMatchingTex(a, "x+y")
  })
const tape = gen()
const opts = { center: [0, 0], scale: 1, timing: { start: 0, duration: 1 } }
const cases = {
  "generator compiles to seconds": () => assert.equal(tape.duration, 3.5),
  "generator stable identity": () => assert.equal(tape.blocks[0].items.length, 2),
  "replay does not mutate input": () => assert.equal(a.effects, undefined),
  "deterministic compilation": () => assert.deepEqual(gen(), tape),
  "declarative JSON round trip": () =>
    assert.equal(JSON.stringify(L.parseTape(JSON.stringify(tape))), JSON.stringify(tape)),
  "parallel duration": () => assert.equal(L.play(L.Write(a), L.wait(2)).duration, 2),
  "succession timing": () =>
    assert.equal(L.Succession(L.Write(a), L.Write(b)).actions[1].effect.start, 1),
  "lagged timing": () => assert.equal(tape.blocks[0].items[0].effects[1].start, 1.5),
  "arc endpoints": () =>
    assert.deepEqual(L.arcMix([1, 1], [4, 3], 0, Math.PI).map(Math.round), [1, 1]),
  "arc midpoint": () => assert.ok(Math.abs(L.arcMix([0, 0], [2, 0], 0.5, Math.PI)[1] + 1) < 1e-8),
  "track interpolation": () =>
    assert.deepEqual(L.atTime(tape.blocks[0].items[1], 1.5).offset, [50, 50]),
  "block origin": () =>
    assert.equal(
      L.scene("Title", function* () {
        yield L.Write(a)
        yield L.block("b")
        yield L.Create(z)
      }).blocks[1].start,
      1,
    ),
  "focus animation": () =>
    assert.equal(
      L.scene("Zoom", function* () {
        yield L.focus([2, 3], 2)
      }).blocks[0].focus[0].zoom,
      2,
    ),
  "redraw sampling": () => {
    const v = new L.ValueTracker(0, "x")
    const t = L.scene("Tracker", function* () {
      yield L.alwaysRedraw(v, 10, (x) => L.dotAt([x, 0]), { steps: 2 })
    })
    assert.deepEqual(L.redrawFrame(t.blocks[0].items[0], 0, { x: 3 })[0].at, [3, 0])
    assert.equal(v.getValue(), 10)
  },
  "duplicate block": () =>
    assert.throws(() => L.parseTape({ ...tape, blocks: [...tape.blocks, ...tape.blocks] })),
  "version mismatch": () => assert.throws(() => L.parseTape({ ...tape, version: 2 })),
  "unknown color": () => assert.throws(() => L.resolve("warm-monograph", "url(bad)")),
  "stroke progress": () =>
    assert.equal(
      L.atTime({ ...z, effects: [{ kind: "create", duration: 1, start: 0 }] }, 0.5).draw,
      0.5,
    ),
  "symmetry of flash": () =>
    assert.equal(
      L.atTime({ ...a, effects: [{ kind: "indicate", duration: 2, start: 0 }] }, 1).pulse,
      1,
    ),
  "phase names": () => assert.equal(L.themes["obsidian-cinema"].paper, "#070B14"),
  "print colors": () => assert.ok(L.contrast(L.themes["warm-monograph"].amber, "#FAF8F3") > 4.5),
  "split matching": () =>
    assert.deepEqual(L.matches(["x", "y", "z"], ["x", "y", "x", "z"]), [0, 1, 0, 2]),
  "repeated terms": () => assert.deepEqual(L.matches(["x", "x"], ["x", "x", "x"]), [0, 1, 0]),
  "unmatched terms": () => assert.deepEqual(L.matches(["x"], ["x", "q"]), [0, -1]),
  "auto brace marking": () =>
    assert.equal((L.markup("{{a}}^2 + 2{{a}}{{b}} + {{b}}^2").match(/id="ly/g) ?? []).length, 4),
  "explicit tagged math": () => assert.ok(L.markup("\\htmlId{one}{x}").includes('id="one"')),
  "copy strips tags": () => assert.equal(L.copyTex("\\htmlId{one}{x}"), "{x}"),
  "nested fraction": () => assert.ok(L.markup("\\frac{{a}}{b}").includes("mfrac")),
  "invalid macro name": () => assert.throws(() => L.markup("x", { html: "bad" })),
  "trust rejects html": () => assert.throws(() => L.markup("\\htmlStyle{color:red}{x}")),
  "trust rejects external links": () =>
    assert.throws(() => L.markup("\\href{https://example.com}{x}")),
  "unbalanced expression": () => assert.throws(() => L.markup("\\frac{1}")),
  underbrace: () => assert.ok(L.markup(L.underbrace("x+y", "n")).includes("vlist")),
  "v6 arithmetic": () =>
    assert.equal(
      L.portableTikz("# @slider t 0 3 1 2\n\\draw[teal] (4+2*t,0) -- (9,0);")[0].points[0][0],
      8,
    ),
  "v6 node spacing": () =>
    assert.equal(L.portableTikz("\\node at (2,4) {$x\\;y$};")[0].value, "x\\;y"),
  "v6 unrecognized commands": () => assert.throws(() => L.portableTikz("\\input{a};")),
  "v6 invalid viewport": () =>
    assert.throws(() => L.fromLyranV6({ version: 6, viewport: { width: 100 } })),
  "reactive override": () =>
    assert.equal(L.modelValue({ ...opts, slider: "n", range: [1, 3] }, 0.5, { n: 3 }), 3),
  "dynamic triangle": () => {
    const m = {
        ...opts,
        type: "triangle",
        vertices: [
          [0, 1],
          [2, 0],
          [0, 0],
        ],
      },
      s = L.state()
    const before = L.expandModel(m, 0, s)
    s.points.A = [0, 4]
    assert.notDeepEqual(before, L.expandModel(m, 0, s))
  },
  "mesh orbit": () => {
    const m = { ...opts, type: "mesh", shape: "crystal" },
      s = L.state()
    assert.notDeepEqual(L.expandModel(m, 0, s), L.expandModel(m, 1, s))
  },
  "nonlinear warp": () =>
    assert.ok(L.NonlinearWarpGrid(([x, y]) => [x * x, y], 1)[0].every(([x]) => x === 4)),
  "Python conversion": () => {
    const result = execFileSync("node", [
      "scripts/lyranim.mjs",
      "from-manim",
      "examples/distribute.py",
    ])
    assert.equal(L.parseTape(String(result)).duration, 4.5)
  },
  "Python execution is rejected": () =>
    assert.throws(() =>
      execFileSync("python3", ["-I", "scripts/manim.py"], {
        input: "class Bad(Scene):\n def construct(self):\n  print(123)",
        stdio: ["pipe", "pipe", "pipe"],
      }),
    ),
  "size accounting": async () => assert.ok((await L.tapeBytes(tape)) < 500),
}
for (const [name, fn] of Object.entries(cases)) test(name, fn)
