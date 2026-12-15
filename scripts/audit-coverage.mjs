// Local TeX discovery and executable probes. No document or user code is executed.
import assert from "node:assert/strict"
import { spawnSync, execFileSync } from "node:child_process"
import { readFileSync, readdirSync, writeFileSync, realpathSync } from "node:fs"
import { relative, join, resolve } from "node:path"
import { compileTikz, extractFigures, fromTikz, toTikzTex } from "lyranim/tikz"
import { LYRANIM_CAPABILITIES as caps } from "lyranim/capabilities"

const inventory = "tests/coverage-tex.json",
  document = "docs/DIALECT_COVERAGE.md"
const args = new Set(process.argv.slice(2))
for (const a of args)
  assert.ok(["--write", "--json", "--portable"].includes(a), "Unknown switch " + a)
assert.ok(!args.has("--write") || !args.has("--portable"), "Refresh from local TeX Live")
const read = (f) => readFileSync(f, "utf8")
const library = (id) => "tikzlibrary" + id + ".code.tex"
// Tier is the relative frequency in the target lessons, never a claim about parsing.
const packs = [
  [1, "tkz-base", "coordinates and drawing helpers"],
  [1, "tkz-euclide", "Euclidean constructions"],
  [1, "tkz-tab", "sign and variation tables"],
  [1, "pgfplots", "Cartesian axes and series"],
  ...["fillbetween", "groupplots", "polar"].map((k) => [
    1,
    "pgfplots." + k,
    k === "fillbetween" ? "area between curves" : k === "polar" ? "polar axes" : "axis arrays",
    library("pgfplots." + k),
  ]),
  [1, "pgfplots.errors", "explicit error bars", "pgfplots.sty"],
  [1, "tikz-3dplot", "orthographic frames"],
  [1, "tikz-cd", "commutative diagrams"],
  [1, "forest", "bracket trees"],
  [1, "tikz-qtree", "bracket trees"],
  [2, "tkz-berge", "graph families"],
  [2, "quantikz", "quantum gates"],
  [2, "circuitikz", "dipoles"],
  [2, "braids", "signed braid words", library("braids")],
  [2, "knots", "crossing gaps", library("knots")],
  [2, "ytableau", "Young tableaux"],
  [2, "youngtab", "Young tableaux"],
  [3, "chemfig", "molecules"],
  [3, "tikz-feynman", "particle diagrams"],
  [3, "tikz-karnaugh", "logic maps", library("karnaugh")],
  [3, "tikz-bayesnet", "Bayesian networks", library("bayesnet")],
  [3, "tikz-optics", "ray optics", library("optics")],
].map(([tier, name, scope, file = name + ".sty"]) => ({ tier, name, scope, file }))

function discover() {
  const run = (cmd, args) => execFileSync(cmd, args, { encoding: "utf8", timeout: 15000 }).trim()
  const root = realpathSync(run("kpsewhich", ["-var-value=TEXMFDIST"]))
  const engine = run("pdflatex", ["--version"]).split("\n")[0]
  const latex = readdirSync(join(root, "tex/latex"), { withFileTypes: true }).filter((f) =>
    f.isDirectory(),
  )
  const files = readdirSync(join(root, "tex/generic/pgf"), { recursive: true })
  const libs = {}
  for (const file of files) {
    const m = /(?:^|\/)(tikz|pgf)library(.+)\.code\.tex$/.exec(file)
    if (m) (libs[m[2]] ??= []).push(m[1])
  }
  assert.ok(Object.keys(libs).length >= 65 && latex.length > 100, "Incomplete TeX tree")
  const locations = {}
  for (const { file } of packs) {
    if (Object.hasOwn(locations, file)) continue
    const r = spawnSync("kpsewhich", [file], { encoding: "utf8", timeout: 10000 })
    if (r.error) throw r.error
    if (r.status === 1 && !r.stdout) {
      locations[file] = null
      continue
    }
    assert.equal(r.status, 0, r.stderr)
    const local = relative(root, realpathSync(r.stdout.trim()))
    assert.ok(!local.startsWith(".."), file + " shadowed outside TEXMFDIST")
    if (local.startsWith("tex/latex/")) assert.ok(latex.some((d) => d.name === local.split("/")[2]))
    locations[file] = local
  }
  return {
    engine,
    latexPackages: latex.length,
    libraries: Object.fromEntries(
      Object.keys(libs)
        .sort()
        .map((k) => [k, [...new Set(libs[k])].sort()]),
    ),
    locations,
  }
}
const tex = args.has("--portable") ? JSON.parse(read(inventory)) : discover()
const manim = JSON.parse(
  execFileSync(process.env.PYTHON ?? "python3", ["-I", "scripts/coverage-manim.py"], {
    encoding: "utf8",
    timeout: 30000,
  }),
)
const families = []
for (const [family, names, status] of manim) {
  let row = families.find((r) => r.family === family && r.status === status)
  if (!row) families.push((row = { family, names: [], status }))
  row.names.push(...names)
}
const seen = families.flatMap((f) => f.names)
assert.equal(seen.length, new Set(seen).size)
const checks = new Map()
function probe(name, ref, test, source = read(ref)) {
  const { items, coordinates } = compileTikz(source, { animate: false, draggable: false })
  assert.ok(items.length && test(items, coordinates), name)
  const tape = fromTikz(source, { animate: false, draggable: false })
  const back = fromTikz(toTikzTex(tape, tape.duration * 1000), { animate: false, draggable: false })
  assert.ok(back.blocks[0].items.length, name + " snapshot")
  checks.set(name, ref)
}
const fixture = (k, f, test) => {
  const path = "tests/tikz-v22/" + f + ".tex"
  const { figures } = extractFigures(read(path))
  probe(k, path, test, figures[0].source)
}
probe("calc", "examples/projection.tex", (_, c) => Math.abs(c.H[0] - 2.5) < 1e-6)
probe("tikz-cd", "examples/chase.tex", (items) => items.filter((i) => i.kind === "tex").length >= 6)
probe("pgfplots", "examples/bell.tex", (items) => items.some((i) => i.points?.length > 10))
fixture(
  "intersections",
  "09-radical-axis",
  (_, c) => c.X[1] > 0 && c.Y[1] < 0 && Math.abs(Math.hypot(...c.X) - 2) < 1e-9,
)
fixture("angles", "14-angles", (items) => items.some((i) => i.points?.length > 4))
fixture("quotes", "20-quoted-sides", (items) => items.filter((i) => i.kind === "tex").length >= 3)
fixture("decorations.pathreplacing", "16-braces", (items) =>
  items.some((i) => i.points?.length > 20),
)
fixture("tikz-3dplot", "23-cube", (_, c) => c.Z && c.P)
fixture("3d", "30-default-z", (_, c) => Object.keys(c).length >= 2)
probe(
  "arrows.meta",
  "stealth tip",
  (i) => i[0].tip === "stealth",
  String.raw`\draw[-{Stealth}] (0,0)--(1,0);`,
)
probe(
  "decorations.pathmorphing",
  "snake",
  (i) => i[0].points.length > 10,
  String.raw`\draw[decorate,decoration={snake}] (0,0)--(2,0);`,
)
import { dialects } from "../tests/tikz-v23/fixtures.mjs"
const measured = JSON.parse(read("tests/tikz-v23/native.json"))
for (const [name, { file, source }] of Object.entries(dialects)) {
  probe(
    name,
    "tests/tikz-v23/" + file,
    (_, c) =>
      Object.entries(measured.points[file]).every(
        ([key, [x, y]]) =>
          c[key] && Math.hypot(x - c[key][0], y - c[key][1]) < measured.toleranceCm,
      ),
    source,
  )
}
for (const id of caps.tikzSupport.libraries)
  assert.ok(checks.has(id === "cd" ? "tikz-cd" : id), "No probe for " + id)
for (const id of checks.keys())
  assert.ok(tex.libraries[id] || packs.some((p) => p.name === id), "Missing inventory row " + id)
const matrix = packs.map((p) => ({
  ...p,
  installed: tex.locations[p.file],
  evidence: checks.get(p.name) ?? null,
}))
for (const p of matrix) {
  assert.notEqual(p.installed, undefined, p.file)
  if (p.evidence) assert.ok(p.installed, "Missing " + p.file)
}
const code = (s) => "`" + s + "`",
  names = (xs) => xs.map(code).join(", ")
const support = (s) =>
  s?.endsWith(".tex") ? "[subset](../" + s + ")" : s ? "subset · " + s : "unclaimed"
const table = (heads, rows) =>
  [heads, heads.map(() => "---"), ...rows].map((row) => "| " + row.join(" | ") + " |").join("\n")
const core = Object.entries(tex.libraries).map(([name, layers]) => ({
  name,
  layers,
  evidence: checks.get(name) ?? null,
}))
const doc =
  [
    "# Dialect coverage",
    "Generated by [audit-coverage.mjs](../scripts/audit-coverage.mjs). Run " +
      code("npm run audit:coverage") +
      " to inspect the installed tree, execute the probes and check for drift. Add " +
      code("-- --write") +
      " to refresh the inventory and this page from a reference installation. After compiling, " +
      code("node scripts/audit-coverage.mjs --json") +
      " emits machine-readable results. The portable unit test replays the probes against the committed inventory without requiring TeX.",
    "## Local reference",
    code(tex.engine) +
      " · " +
      tex.latexPackages +
      " package directories under " +
      code("tex/latex") +
      " · " +
      core.length +
      " distinct library names under " +
      code("tex/generic/pgf") +
      ". The [inventory](../" +
      inventory +
      ") records paths relative to TEXMFDIST, including generic and third-party library files found by " +
      code("kpsewhich") +
      ". Local TeX is used for discovery and trusted parity fixtures only.",
    "## Manim Community",
    "Each motion probe passes scene text to the [bounded reader](../python/lyranim/_manim.py) and inspects the resulting tape or diagnostic. The list tracks the reader and selected migration targets. It does not claim to enumerate every upstream class. A subset implements the exercised operation. A mapped motion uses another visual idiom such as draw-on for FadeIn or a sampled track for a dependency. Timing preserves duration alone. A diagnostic rejects the tested operation. Registry lists other constructor names without claiming their options or drawing fidelity.",
    table(
      ["Family", "Names", "Probe"],
      families.map((r) => [r.family, names(r.names), r.status]),
    ),
    "## CTAN packages and extensions",
    "Tier 1 covers core lessons, tier 2 covers specialized diagrams, and tier 3 tracks additional STEM notation. Installation is independent of support. A linked subset compiles a representative input, checks its output and imports an exported snapshot. Unclaimed means no verified import for that syntax. See the [syntax guide](TIKZ.md) for limits. Drawing an equivalent figure with ordinary paths does not establish package compatibility.",
    table(
      ["Tier", "Package or library", "Scope", "Local file", "Import"],
      matrix.map((p) => [
        p.tier,
        code(p.name),
        p.scope,
        p.installed ? code(p.file) : "missing",
        support(p.evidence),
      ]),
    ),
    "## Core PGF and TikZ libraries",
    "Rows merge same-named PGF and TikZ files. Subsets refer to individual operations. Library declarations do not load or execute TeX. Standalone axes, tikz-cd and tikz-3dplot are listed above.",
    table(
      ["Library", "Layers", "Import"],
      core.map((l) => [code(l.name), l.layers.join(", "), support(l.evidence)]),
    ),
    "",
  ]
    .join("\n\n")
    .trimEnd() + "\n"
if (args.has("--write")) {
  writeFileSync(inventory, JSON.stringify(tex, null, 2) + "\n")
  writeFileSync(document, doc)
} else if (!args.has("--json")) {
  assert.ok(
    JSON.stringify(tex) === JSON.stringify(JSON.parse(read(inventory))),
    "TeX tree differs. Inspect --json or use --portable for the reference inventory.",
  )
  assert.ok(
    read(document) === doc,
    "Stale " + document + ". Review --json and refresh with --write.",
  )
}
console.log(
  args.has("--json")
    ? JSON.stringify({ tex, core, packages: matrix, manim: families }, null, 2)
    : [
        seen.length + " Manim entries",
        core.length + " PGF/TikZ libraries",
        matrix.length + " CTAN targets",
        checks.size + " compiler probes",
      ].join(", "),
)
