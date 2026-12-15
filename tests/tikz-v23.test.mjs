import assert from "node:assert/strict"
import { test } from "node:test"
import { execFileSync } from "node:child_process"
import { build } from "esbuild"
import { fixtures, dialects } from "./tikz-v23/fixtures.mjs"
import native from "./tikz-v23/native.json" with { type: "json" }
import * as L from "lyranim/tikz"
import { olympiadTriangle, dist, dot, sub } from "lyranim"

const opts = { animate: false, draggable: false }
const picture = (body) => "\\begin{tikzpicture}" + body + "\\end{tikzpicture}"
const compile = (body) => L.compileTikz(picture(body), opts)
const formulas = (items) =>
  items
    .filter((p) => p.kind === "tex")
    .map((p) => p.value)
    .sort()
const paths = (items) => items.filter((p) => p.kind === "path")
const plain = (x) => JSON.parse(JSON.stringify(x))

test("v2.3 dialects • every fixture has independently measured anchors", () => {
  assert.equal(native.toleranceCm, 0.003)
  assert.equal(fixtures.length, 23)
  assert.deepEqual(
    Object.keys(native.points).sort(),
    fixtures.map((q) => q.file),
  )
  assert.ok(Object.values(native.points).flatMap(Object.keys).length >= 137)
})
for (const { file, source } of fixtures) {
  test(
    "v2.3 dialects • " + file + " • pdfTeX coordinates and a reversible portable drawing",
    () => {
      const drawing = L.compileTikz(source, opts)
      const refs = Object.entries(native.points[file])
      assert.ok(refs.length)
      for (const [id, [x, y]] of refs) {
        const [u, v] = drawing.coordinates[id]
        assert.ok(Math.hypot(x - u, y - v) < 0.003, id)
      }
      assert.ok(drawing.items.length)
      for (const p of drawing.items) {
        if (p.sourceSpan) {
          const { start, end } = p.sourceSpan
          assert.ok(0 <= start && start < end && end <= source.length, JSON.stringify(p.sourceSpan))
        }
        if (p.kind === "path")
          assert.ok(p.points.length >= 2 && p.points.flat().every(Number.isFinite))
      }
      const tape = L.fromTikz(source, opts)
      for (const theme of ["obsidian-cinema", "warm-monograph"]) {
        const out = L.toTikzTex(tape, tape.duration * 1000, { theme })
        const replay = L.compileTikz(out, opts)
        assert.deepEqual(formulas(replay.items), formulas(drawing.items))
        assert.ok(paths(replay.items).length >= paths(drawing.items).length)
      }
    },
  )
}

test("v2.3 dialects • SDK bridge retains exact samples, editable data and publication output", () => {
  const input = fixtures.map((f) => f.source)
  const program = `
import json,sys,lyranim as l
cli=[sys.argv[1],"scripts/cli.mjs"]
output=[]
for s in json.load(sys.stdin):
    scene=l.from_tikz(s,cli=cli)
    output.append([l.compile_tikz(s,cli=cli,animate=False,draggable=False),
                   scene.to_dict(),scene.to_tikz(cli=cli,theme="warm-monograph")])
print(json.dumps(output,allow_nan=False))
`
  const output = JSON.parse(
    execFileSync(process.env.PYTHON ?? "python3", ["-c", program, process.execPath], {
      input: JSON.stringify(input),
      maxBuffer: 16e6,
      encoding: "utf8",
      env: { ...process.env, PYTHONPATH: "python" },
    }),
  )
  for (const [i, s] of input.entries()) {
    const tape = L.fromTikz(s)
    assert.deepEqual(
      output[i],
      plain([
        L.compileTikz(s, opts),
        tape,
        L.toTikzTex(tape, tape.duration * 1000, { theme: "warm-monograph" }),
      ]),
      fixtures[i].file,
    )
  }
})

const packs = {
  Tkz: ["DefTriangleCenter", "tkz-euclide"],
  Plots: ["Invalid plot grid", "pgfplots.fillbetween"],
  Trees: ["Missing tree label", "forest"],
  Weave: ["Invalid braid word", "braids"],
  Tables: ["Wrong table width", "tkz-tab"],
  Circuits: ["Missing gate target", "quantikz"],
}
for (const [key, [marker, dialect]] of Object.entries(packs)) {
  test(
    "Workers • compile" + key + " drops other dialects, KaTeX and all host bindings",
    async () => {
      const name = "compile" + key
      const { outputFiles, metafile } = await build({
        stdin: { contents: "export {" + name + '} from "lyranim/tikz"', resolveDir: process.cwd() },
        format: "esm",
        platform: "browser",
        bundle: true,
        minify: true,
        write: false,
        metafile: true,
      })
      for (const file of Object.values(metafile.outputs)) assert.deepEqual(file.imports, [])
      const code = outputFiles[0].text
      assert.doesNotMatch(code, /document\.|window\.|\bkatex\b|node:|\bprocess\.|Invalid lens/)
      for (const [m] of Object.values(packs)) assert.equal(code.includes(m), m === marker, m)
      const mod = await import("data:text/javascript," + encodeURIComponent(code))
      const s = dialects[dialect].source
      assert.deepEqual(plain(mod[name](s, opts)), plain(L.compileTikz(s, opts)))
    },
  )
}

test("v2.3 dialects • dipole aliases, reversed signed crossings and clipped hatch", () => {
  const component = (k) =>
    paths(compile("\\draw (0,0) to[" + k + "] (3,0);").items).map((p) => p.points)
  for (const [a, b] of [
    ["R", "resistor"],
    ["C", "capacitor"],
    ["L", "inductor"],
    ["D", "diode"],
    ["switch", "closing switch"],
  ])
    assert.deepEqual(component(a), component(b))
  assert.notDeepEqual(component("inductor"), component("I"))
  const strand = (s) =>
    paths(compile("\\braid " + s + ";").items)
      .filter((p) => p.cubics)
      .map((p) => p.color)
  const [a, b, c] = strand("s_1")
  assert.ok(a && b && c && b === c && a !== b)
  assert.deepEqual(strand("s_1^{-1}"), [a, a, b])
  const stripes = paths(
    compile("\\fill[pattern=horizontal lines] (0,0)--(3,0)--(3,2)--cycle;").items,
  )
  assert.ok(stripes.length > 10)
  for (const {
    points: [p, q],
  } of stripes)
    assert.equal(p[1], q[1])
  const k = dialects.knots.source
  const color = (s) => paths(L.compileTikz(s, opts).items).map((p) => p.color)
  const [x, y, z] = color(k)
  assert.ok(x !== y && y === z)
  assert.deepEqual(color(k.replace("clip width=4", "clip width=4,flip crossing=1")), [x, x, y])
})

test("v2.3 dialects • constrained grammars and resource limits fail closed", () => {
  for (const s of [
    "\\tkzDefPoint(0,0){A}\\tkzDrawCircle(A,Z)",
    "\\tkzDrawPolygon(a,b,c)",
    "\\tkzDefPoints{0/0/A,2/0/B,1/2/C}\\tkzDefTriangleCenter[unknown](A,B,C)",
    "\\tkzTabInit{$x$/1,$y$/1}{0,1}\\tkzTabLine{+}",
    "\\tkzDefPoint(0,0){A}\\input{other}",
    "\\tkzDefPoints{" + Array(12001).fill("0/0/A").join(",") + "}",
    "\\braid s_1^2;",
    "\\braid s_0;",
    "\\braid s_80;",
    "\\begin{knot}\\end{knot}",
    "\\yng(2000)",
    "\\Tree " + "[.s ".repeat(52) + "a" + "]".repeat(52),
    "\\begin{quantikz}\\ctrl{2} & \\qw\\end{quantikz}",
    "\\begin{quantikz}\\unknown{a}\\end{quantikz}",
    "\\begin{forest}[a,name=x[b,name=x]]\\end{forest}",
    "\\node[fit=(M)] {};",
    "\\node[above=of Q] {$x$};",
    "\\draw[pattern=unknown] (1,1) rectangle (2,2);",
    "\\spy[magnification=0] on (0,0) in node at (2,2);",
    "\\begin{axis}\\addplot fill between[of=a and b];\\end{axis}",
  ])
    assert.throws(() => compile(s), undefined, s.slice(0, 60))
})

test("tkz • contact and tangent definitions have independent geometric witnesses", () => {
  const draw = (i) => L.compileTikz(fixtures[i].source, opts).coordinates
  const { A, B, C, Z, F, D } = draw(21)
  const { incircle, ninePointCircle } = olympiadTriangle(A, B, C)
  for (const { center, radius } of [incircle, ninePointCircle])
    assert.ok(Math.abs(dist(center, Z) - radius) < 1e-12)
  assert.ok(dist(F, Z) < 1e-12 && dist(D, F) > 1)
  const t = draw(22)
  for (const p of [t.P, t.Q]) {
    assert.ok(Math.abs(dot(sub(p, t.A), sub(p, t.C))) < 1e-12)
    assert.ok(Math.abs(dist(t.A, p) - dist(t.A, t.B)) < 1e-12)
  }
})
