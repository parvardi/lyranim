import test from "node:test"
import assert from "node:assert/strict"
import { globSync, readFileSync } from "node:fs"
import { inflateSync } from "node:zlib"
import * as L from "../dist/index.js"
import { LYRANIM_CAPABILITIES as C, capabilityExports } from "../dist/capabilities/index.mjs"
import json from "../dist/capabilities.json" with { type: "json" }
import meta from "../package.json" with { type: "json" }

import { fixtures as specialized, dialects } from "./tikz-v23/fixtures.mjs"
const categories = [
  ...C.primitives,
  ...C.proofWidgets,
  ...C.scienceWidgets,
  ...C.geometryModes,
  ...C.tikzSupport.entries,
  ...C.narrationFeatures,
  ...C.utilities,
]
// Every public subpath, as the package export map resolves it.
const subpaths = {
  ...Object.fromEntries(
    globSync("dist/*/index.mjs")
      .filter((f) => !f.includes("showcase"))
      .map((f) => ["lyranim/" + f.split("/")[1], f]),
  ),
  ...Object.fromEntries(
    ["author", "tape", "math", "models", "easing"].map((x) => [
      "lyranim/" + x,
      "dist/" + x + ".mjs",
    ]),
  ),
  "lyranim/element": "dist/element.js",
  "lyranim/adapters/lyran-ai-v6": "dist/adapters/lyran-ai-v6.js",
}
const modules = Object.fromEntries(
  await Promise.all(Object.entries(subpaths).map(async ([k, f]) => [k, await import("../" + f)])),
)

test("capabilities • JSON and ESM manifests are identical and versioned", () => {
  assert.deepEqual(json, C)
  assert.equal(C.schemaVersion, 1)
  assert.equal(C.permalinkCodecVersion, 1)
  assert.equal(C.engineVersion, meta.version)
  assert.equal(meta.exports["./capabilities"], "./dist/capabilities/index.mjs")
  assert.equal(meta.exports["./capabilities.json"], "./dist/capabilities.json")
  for (const f of ["dist/capabilities.json", "dist/capabilities/manifest.js"])
    assert.ok(meta.files.includes(f), f)
  assert.deepEqual(Object.keys(meta.dependencies), ["katex"])
  // Deterministic: a second serialization yields the same bytes.
  assert.equal(JSON.stringify(json), JSON.stringify(C))
  assert.deepEqual(C.themes, Object.keys(L.themes))
})

test("capabilities • every public export of every subpath is catalogued exactly once", () => {
  const catalogued = capabilityExports()
  const missing = [],
    stale = []
  for (const [spec, mod] of Object.entries(modules)) {
    const names = Object.keys(mod).sort()
    const listed = catalogued[spec] ?? []
    for (const n of names) if (!listed.includes(n)) missing.push(spec + " " + n)
    for (const n of listed) if (!names.includes(n)) stale.push(spec + " " + n)
    assert.equal(new Set(listed).size, listed.length, "Duplicate entry in " + spec)
  }
  for (const spec of Object.keys(catalogued))
    if (spec !== "lyranim/capabilities") assert.ok(modules[spec], "Unknown module " + spec)
  assert.deepEqual(missing, [], "Exports without a capability entry")
  assert.deepEqual(stale, [], "Capability entries naming missing exports")
  assert.deepEqual(catalogued["lyranim/capabilities"], [
    "LYRANIM_CAPABILITIES",
    "capabilityExports",
  ])
  const ids = categories.map((e) => e.id)
  assert.equal(new Set(ids).size, ids.length, "Duplicate capability id")
  // The root entry re-exports every subpath. Nothing is root-only.
  const all = new Set(Object.values(modules).flatMap((m) => Object.keys(m)))
  assert.deepEqual(
    Object.keys(L).filter((k) => !all.has(k)),
    [],
  )
})

test("capabilities • every constructor is a primitive, widget or geometry entry", () => {
  const semantic = new Set(
    categories.filter((e) => !C.utilities.includes(e)).flatMap((e) => e.exports),
  )
  const constructors = Object.entries(modules)
    .filter(([spec]) => spec !== "lyranim/easing")
    .flatMap(([, m]) => Object.keys(m).filter((k) => /^[A-Z][a-z]/.test(k)))
  assert.ok(constructors.length > 30)
  for (const k of constructors) assert.ok(semantic.has(k), k + " is only a utility")
  for (const k of [
    "CalcChainBoard",
    "ProofGoalCard",
    "TransformMatchingTex",
    "rk45Trajectory",
    "crystalUnitCell",
    "matrix",
    "fromTikz",
    "toTikzTex",
    "cue",
    "defineLyranim",
    "sphericalVisibility",
    "diskGeodesic",
    "hiddenLine",
  ])
    assert.ok(semantic.has(k), k)
})

test("capabilities • every tape item, effect and model kind is linked to an entry", () => {
  const tape = readFileSync("src/tape.ts", "utf8")
  const block = (from, to) => tape.slice(tape.indexOf(from), tape.indexOf(to))
  const kinds = (s) => [
    ...new Set(
      [...s.matchAll(/kind:\s*((?:"\w+"\s*\|?\s*)+)/g)].flatMap((m) => m[1].match(/\w+/g)),
    ),
  ]
  const effects = kinds(block("export type Effect =", "export type SourceSpan"))
  const items = kinds(block("export type Dot =", "export type Slider"))
  const models = readFileSync("src/models.ts", "utf8")
  const types = [
    ...new Set(
      [
        ...models.slice(models.indexOf("export function expandModel")).matchAll(/case "(\w+)"/g),
      ].map((m) => m[1]),
    ),
  ]
  assert.ok(effects.length >= 9 && items.length >= 9 && types.length >= 20)
  const linked = (key) => categories.map((e) => e.tape?.[key]).filter(Boolean)
  for (const [key, list] of [
    ["effect", effects],
    ["item", items],
    ["model", types],
  ]) {
    const have = linked(key)
    assert.deepEqual(
      list.filter((k) => !have.includes(k)),
      [],
      "Unlinked " + key,
    )
    assert.deepEqual(
      have.filter((k) => !list.includes(k)),
      [],
      "Stale " + key,
    )
  }
})

test("capabilities • linter rules mirror the audit gates", () => {
  const audit = readFileSync("scripts/audit.mjs", "utf8")
  const totals = /const totals = \{([^}]*)\}/.exec(audit)[1].match(/\w+(?=:)/g)
  const ids = C.linterRules.map((r) => r.id)
  for (const k of totals) assert.ok(ids.includes(k), k)
  const size = C.linterRules.find((r) => r.id === "tape-size")
  assert.ok(audit.includes("bytes >= " + size.threshold))
  for (const id of ["contrast", "cvd-contrast"])
    assert.equal(C.linterRules.find((r) => r.id === id).threshold, 4.5)
})

test("capabilities • Studio templates follow the showcase and its domains", async () => {
  const { showcase } = await import("../dist/showcase/index.js")
  const studies = C.studioTemplates.filter((t) => t.id.startsWith("study-"))
  assert.deepEqual(
    studies.map((t) => t.title),
    showcase.map((t) => t.title),
  )
  const site = readFileSync("site/catalogue.ts", "utf8")
  const names = {
    calculus: "Calculus",
    complex: "Complex",
    geometry: "Euclidean",
    linear: "Linear",
    spatial: "3D",
    proof: "Homological",
  }
  for (const [domain, prefix] of Object.entries(names)) {
    const ids = JSON.parse(
      new RegExp('title: "' + prefix + '[^"]*", ids: (\\[[^\\]]*\\])').exec(site)[1],
    )
    assert.deepEqual(
      studies.filter((t) => t.domain === domain).map((t) => Number(t.id.slice(6))),
      ids.sort((a, b) => a - b),
      domain,
    )
  }
  const starter = C.studioTemplates[0]
  assert.equal(
    starter.title,
    L.fromTikz(readFileSync("site/hero.tex", "utf8"), { title: starter.title }).title,
  )
})

test("capabilities • advertised call signatures and aliases hold for the real functions", () => {
  assert.equal(C.package, "lyranim")
  const samples = {
    "Array<Table>": [[[[1, null]], [[1, 2]]]],
    TableOptions: [{}],
    Steps: [{}],
    "Array<Tree>": [[[{ id: "A", at: [260, 170] }]]],
    Tree: [[], [{ id: "B", at: [360, 230] }]],
    Meter: [{ target: 0.5 }],
    LocusOptions: [
      {
        points: [
          [-1, 0],
          [1, 0],
        ],
      },
    ],
    Region: [
      [
        [0, 0],
        [8, 0],
        [0, 8],
      ],
      [
        [2, 2],
        [10, 2],
        [2, 10],
      ],
    ],
    TemporalFrame: [{ labels: [{ anchor: [360, 240], w: 24, h: 28 }] }],
    ConfigurationOptions: [{ viewport: 320 }],
    Hex: ["#ffffff", "#000000"],
    BooleanStyle: [{ fill: "cyan" }],
    BarOptions: [{}],
    DecimalOptions: [{}],
    CodeOptions: [{}],
    BraceOptions: [{}],
    "Array<number>": [[1, 2, 3]],
    Primitive: [L.dotAt([0, 0])],
    ValueTracker: [new L.ValueTracker(0)],
    Draw: [(x) => L.DecimalNumber(x)],
    Update: [
      (p, x) => {
        p.at[0] = x
      },
    ],
    RedrawOptions: [{}],
    LyranimTapeV1: [L.fromTikz("\\draw (0,0)--(2,1);")],
    PosterOptions: [{ samples: 3 }],
    string: ["\\draw (1,0)--(0,1);"],
    TikzOptions: [{ animate: false }],
    Statement: [
      { badge: "Lemma", title: "Squares", givens: ["x\\in\\mathbb R"], goal: "x^2\\ge0" },
    ],
    XY: [
      [0, 0],
      [4, 0],
      [1, 3],
    ],
    Circle: [L.Circle([0.5, -2], 1.2), L.Circle([3, 0.5], 0.8), L.Circle([1, 2.5], 0.6)],
    "Partial<Camera>": [{ phi: 0.2 }, { theta: 1.1 }],
    number: [0.5],
  }
  const finite = (v) => Array.isArray(v) && v.length === 2 && v.every(Number.isFinite)
  const is = {
    ...Object.fromEntries(
      ["MovingCameraScene", "ZoomedScene", "LinearTransformationScene", "ValueTracker"].map(
        (name) => [name, (v) => v instanceof L[name]],
      ),
    ),
    "Array<Path>": (v) => v.length > 0 && v.every((p) => p.kind === "path" && p.closed),
    "Array<TextItem>": (v) => v.length > 0 && v.every((p) => p.kind === "text"),
    Redraw: (v) => v.kind === "redraw" && v.discrete && v.frames.length,
    TreeDiff: (v) => v.added.join("") === "B",
    LyranimTapeV1: (v) => v.version === 1 && v.blocks.length === 1,
    Path: (v) => v.kind === "path" && v.points.length > 1,
    TextItem: (v) => v.kind === "tex" && finite(v.at),
    Animation: (v) => v.actions.length > 0 && Number.isFinite(v.duration),
    "Array<Primitive>": (v) => Array.isArray(v) && v.length > 0 && v.every((p) => p.kind),
    string: (v) => typeof v === "string" && v.startsWith("<svg"),
    TikzDrawing: (v) => v.items?.length && finite(v.origin),
    OlympiadTriangle: (v) => finite(v?.K) && finite(v?.H),
    XY: finite,
    Configuration: (v) => v.boxes.length === 1 && !v.violations.length,
    CvdContrast: (v) => v.protanopia > 20 && v.deuteranopia > 20,
    Circle: (v) => v?.kind === "circle" && finite(v.center) && v.radius > 0,
    Line: (v) => v?.kind === "line" && finite(v.a) && finite(v.b),
    Camera: (v) => ["phi", "theta", "gamma", "focal"].every((k) => Number.isFinite(v?.[k])),
  }
  let checked = 0
  for (const e of categories) {
    for (const [name, sig] of Object.entries(e.signatures ?? {})) {
      assert.ok(e.exports.includes(name), e.id + " signs a foreign export " + name)
      const m = /^(?:new )?\((.*)\) => ([A-Za-z][A-Za-z0-9<> |]*)$/.exec(sig)
      assert.ok(m, sig)
      const params = m[1].split(", ").map((p) => p.split(": ")[1])
      const fn = modules[e.module][name]
      assert.equal(typeof fn, "function", name)
      assert.equal(fn.length, params.length, name + " arity")
      const used = {}
      const args = params.map((t) => {
        const type = t.split(" | ").find((x) => samples[x])
        assert.ok(type, name + " has no sample for " + t)
        used[type] = (used[type] ?? -1) + 1
        return samples[type][used[type] % samples[type].length]
      })
      const result = sig.startsWith("new ") ? new fn(...args) : fn(...args)
      const types = m[2].split(" | ")
      for (const t of types) assert.ok(is[t], name + " returns unknown type " + t)
      assert.ok(
        types.some((t) => is[t](result)),
        name + " returned " + JSON.stringify(result),
      )
      checked++
    }
    for (const [name, list] of Object.entries(e.aliases ?? {})) {
      assert.ok(e.signatures?.[name], e.id + " aliases an unsigned export " + name)
      assert.ok(list.length && list.every((a) => typeof a === "string" && a.length > 2), name)
    }
  }
  assert.ok(checked >= 15, "Only " + checked + " signatures")
})

// A deliberately small validator for the JSON Schema subset the manifest uses.
function validate(schema, value, at = "$") {
  const errors = []
  if (schema.anyOf && !schema.anyOf.some((s) => validate(s, value, at).length === 0))
    errors.push(at + " no matching variant")
  const type = Array.isArray(value) ? "array" : value === null ? "null" : typeof value
  if (schema.type === "integer" ? !Number.isInteger(value) : schema.type && schema.type !== type)
    return [at + " expected " + schema.type]
  if (schema.enum && !schema.enum.includes(value)) errors.push(at + " not in enum")
  if (schema.minimum !== undefined && value < schema.minimum) errors.push(at + " below minimum")
  if (schema.maximum !== undefined && value > schema.maximum) errors.push(at + " above maximum")
  if (schema.exclusiveMinimum !== undefined && value <= schema.exclusiveMinimum)
    errors.push(at + " not above exclusiveMinimum")
  if (schema.maxLength !== undefined && value.length > schema.maxLength)
    errors.push(at + " too long")
  if (schema.pattern && !new RegExp(schema.pattern).test(value)) errors.push(at + " pattern")
  if (type === "object") {
    for (const k of schema.required ?? [])
      if (!(k in value)) errors.push(at + "." + k + " required")
    for (const [k, v] of Object.entries(value)) {
      if (schema.properties?.[k]) errors.push(...validate(schema.properties[k], v, at + "." + k))
      else if (schema.additionalProperties === false) errors.push(at + "." + k + " not allowed")
    }
  }
  if (type === "array" && (value.length < schema.minItems || value.length > schema.maxItems))
    errors.push(at + " wrong length")
  if (type === "array" && schema.items)
    value.forEach((v, i) => errors.push(...validate(schema.items, v, at + "[" + i + "]")))
  return errors
}
function wellFormed(schema, at) {
  const keys = ["type", "description", "properties", "required", "additionalProperties", "items"]
  const allowed = [
    ...keys,
    "anyOf",
    "enum",
    "minimum",
    "maximum",
    "exclusiveMinimum",
    "minItems",
    "maxItems",
  ]
  for (const k of Object.keys(schema))
    assert.ok([...allowed, "maxLength", "pattern"].includes(k), at + " " + k)
  for (const r of schema.required ?? []) assert.ok(schema.properties?.[r], at + " requires " + r)
  for (const [k, v] of Object.entries(schema.properties ?? {})) wellFormed(v, at + "." + k)
  for (const variant of schema.anyOf ?? []) wellFormed(variant, at)
  if (schema.items) wellFormed(schema.items, at + "[]")
}

test("capabilities • MCP tool schemas are well formed and name real functions", async () => {
  const names = C.mcpToolSchemas.map((t) => t.name)
  assert.equal(new Set(names).size, names.length)
  for (const t of C.mcpToolSchemas) {
    assert.match(t.name, /^lyranim_[a-z_]+$/)
    assert.equal(typeof modules[t.module][t.export], "function", t.name)
    assert.equal(t.inputSchema.type, "object")
    wellFormed(t.inputSchema, t.name)
  }
  const tool = (name) => C.mcpToolSchemas.find((t) => t.name === name).inputSchema
  const claim = { badge: "Q", title: "P", givens: ["x"], goal: { tex: "x=x" } }
  for (const name of ["lyranim_theorem_stage", "lyranim_problem_statement"]) {
    assert.deepEqual(validate(tool(name), claim), [])
    for (const patch of [
      { givens: [] },
      { goal: { tex: "a", text: "b" } },
      { duration: 0 },
      { goal: { text: "a".repeat(36) } },
    ])
      assert.ok(validate(tool(name), { ...claim, ...patch }).length)
  }
  const models = tool("lyranim_constructive_model")
  for (const t of C.studioTemplates.filter((t) => t.lang === "tape" && t.source)) {
    const spec = L.parseTape(t.source).blocks[0].items[0].model
    if (!spec || !models.properties.type.enum.includes(spec.type)) continue
    assert.deepEqual(validate(models, spec), [])
    assert.ok(validate(models, { ...spec, scale: 0 }).length)
  }
  const source = "\\begin{tikzpicture}\\draw (0,0) -- (2,1) node[right] {$P$};\\end{tikzpicture}"
  const input = { source, title: "Probe", animate: false }
  assert.deepEqual(validate(tool("lyranim_from_tikz"), input), [])
  assert.ok(validate(tool("lyranim_from_tikz"), { source, eval: "x" }).length)
  assert.ok(validate(tool("lyranim_from_tikz"), {}).length)
  const tape = L.fromTikz(input.source, input)
  assert.deepEqual(validate(tool("lyranim_validate_tape"), { tape }), [])
  assert.deepEqual(
    validate(tool("lyranim_encode_scene"), { tape, view: { time: 1, theme: "warm-monograph" } }),
    [],
  )
  const hash = await L.encodeScene(tape, { time: 1, theme: "warm-monograph" })
  assert.deepEqual(validate(tool("lyranim_decode_scene"), { hash }), [])
  assert.ok(validate(tool("lyranim_decode_scene"), { hash: "#scene=a+b" }).length)
  assert.deepEqual(validate(tool("lyranim_extract_figures"), { manuscript: source }), [])
})

test("capabilities • permalink codec matches the declared version 1 format", async () => {
  const { prefix, maxInflatedBytes, fields } = C.permalinkCodec
  const tape = L.fromTikz("\\draw (0,0) circle (1);", { animate: false })
  const view = { time: 0.5, rate: 2, theme: "obsidian-cinema", mode: "classroom" }
  const hash = await L.encodeScene(tape, view)
  assert.ok(hash.startsWith(prefix))
  const raw = Buffer.from(hash.slice(prefix.length), "base64url")
  const data = JSON.parse(inflateSync(raw).toString("utf8"))
  for (const k of Object.keys(data)) assert.ok(fields.includes(k), k)
  assert.deepEqual(await L.decodeScene(hash), { tape: JSON.parse(JSON.stringify(tape)), ...view })
  assert.equal(maxInflatedBytes, 8 * 1024 * 1024)
  assert.ok(readFileSync("src/web/share.ts", "utf8").includes("8 * 1024 * 1024"))
})

test("capabilities • every claimed TikZ command, operation and library compiles", () => {
  const T = C.tikzSupport
  const fixed = { draggable: false, animate: false }
  const probe = (s) => assert.ok(L.compileTikz(s, fixed).items.length >= 0, s)
  const fixtures = {
    "\\draw": "\\draw (0,0) -- (1,1);",
    "\\path": "\\path[draw] (0,0) -- (1,1);",
    "\\fill": "\\fill (0,0) circle (1);",
    "\\filldraw": "\\filldraw (0,0) circle (1);",
    "\\shade": "\\shade[ball color=blue] (0,0) circle (1);",
    "\\shadedraw": "\\shadedraw[ball color=blue] (0,0) circle (1);",
    "\\node": "\\node at (0,0) {$x$};",
    "\\coordinate": "\\coordinate (A) at (1,2); \\draw (A) -- (0,0);",
    "\\pic":
      "\\coordinate (A) at (1,0); \\coordinate (B) at (0,0); \\coordinate (C) at (0,1); \\draw (A)--(B)--(C) pic[draw] {angle=A--B--C};",
    "\\foreach": "\\foreach \\i in {1,...,3} \\draw (\\i,0) -- (\\i,1);",
    "\\tikzset": "\\tikzset{p/.style={thick}} \\draw[p] (0,0) -- (1,0);",
    "\\definecolor":
      "\\definecolor{q}{HTML}{336699}\\begin{tikzpicture}\\draw[q] (0,0) -- (1,0);\\end{tikzpicture}",
    "\\clip":
      "\\begin{tikzpicture}[x=.75bp,y=-.75bp]\\clip (0,0) rectangle (960,540); \\draw (0,0) -- (10,10);\\end{tikzpicture}",
    "\\useasboundingbox": "\\useasboundingbox (0,0) rectangle (2,2); \\draw (0,0) -- (1,1);",
    "\\tdplotsetmaincoords":
      "\\tdplotsetmaincoords{70}{110}\\begin{tikzpicture}[tdplot_main_coords]\\draw (0,0,0) -- (0,0,1);\\end{tikzpicture}",
    "\\tdplotsetrotatedcoords":
      "\\tdplotsetmaincoords{70}{110}\\begin{tikzpicture}\\tdplotsetrotatedcoords{10}{20}{30}\\draw[tdplot_rotated_coords] (0,0,0) -- (1,0,0);\\end{tikzpicture}",
    "\\tdplotsetrotatedcoordsorigin":
      "\\tdplotsetmaincoords{70}{110}\\begin{tikzpicture}\\coordinate (P) at (1,1);\\tdplotsetrotatedcoords{0}{0}{0}\\tdplotsetrotatedcoordsorigin{(P)}\\draw[tdplot_rotated_coords] (0,0,0) -- (1,0,0);\\end{tikzpicture}",
  }
  Object.assign(fixtures, {
    "\\braid": "\\braid s_1;",
    "\\ytableaushort": "\\ytableaushort{12,3}",
    "\\yng": "\\yng(2,1)",
  })
  for (const c of T.commands)
    probe(
      fixtures[c] ??
        specialized.find((t) => new RegExp("\\\\" + c.slice(1) + "\\b").test(t.source))?.source ??
        assert.fail("No fixture for " + c),
    )
  const ops = {
    "--": "\\draw (0,0) -- (1,1);",
    "|-": "\\draw (0,0) |- (1,1);",
    "-|": "\\draw (0,0) -| (1,1);",
    ".. controls ..": "\\draw (0,0) .. controls (1,1) and (2,1) .. (3,0);",
    to: "\\draw (0,0) to[bend left] (1,1);",
    edge: "\\draw (0,0) edge[->] (1,1);",
    rectangle: "\\draw (0,0) rectangle (1,1);",
    circle: "\\draw (0,0) circle (1);",
    ellipse: "\\draw (0,0) ellipse (2 and 1);",
    arc: "\\draw (1,0) arc (0:90:1);",
    cycle: "\\draw (0,0) -- (1,0) -- (0,1) -- cycle;",
    node: "\\draw (0,0) -- (1,0) node[midway,above] {$a$};",
    coordinate: "\\draw (0,0) -- (1,0) coordinate (M);",
    pic: fixtures["\\pic"],
  }
  for (const o of T.operations) probe(ops[o] ?? assert.fail("No fixture for " + o))
  const libraries = {
    calc: "\\coordinate (A) at (0,0); \\coordinate (B) at (2,0); \\draw ($(A)!.5!(B)$) -- ($(A)!1!90:(B)$);",
    angles: fixtures["\\pic"],
    quotes:
      '\\coordinate (A) at (1,0); \\coordinate (B) at (0,0); \\coordinate (C) at (0,1); \\draw (A)--(B)--(C) pic[draw,"$\\alpha$"] {angle=A--B--C};',
    intersections:
      "\\draw[name path=a] (0,0) -- (2,2); \\draw[name path=b] (0,2) -- (2,0); \\path[name intersections={of=a and b,by=X}]; \\node at (X) {X};",
    "arrows.meta": "\\draw[-{Stealth}] (0,0) -- (1,0);",
    "decorations.pathreplacing":
      "\\draw[decorate,decoration={brace,amplitude=4pt}] (0,0) -- (2,0);",
    "decorations.pathmorphing": "\\draw[decorate,decoration={snake}] (0,0) -- (2,0);",
    cd: "\\begin{tikzcd} A \\arrow[r] & B \\end{tikzcd}",
    pgfplots:
      "\\begin{tikzpicture}\\begin{axis}\\addplot[domain=0:1] {x^2};\\end{axis}\\end{tikzpicture}",
    "tikz-3dplot":
      "\\tdplotsetmaincoords{60}{120}\\begin{tikzpicture}[tdplot_main_coords]\\draw (0,0,0) circle (1);\\end{tikzpicture}",
  }
  for (const lib of T.libraries) {
    const s =
      libraries[lib] ?? dialects[lib]?.source ?? assert.fail("No fixture for library " + lib)
    lib === "cd" || lib === "pgfplots" ? assert.ok(L.fromTikz(s).blocks[0].items.length) : probe(s)
  }
  const systems = {
    xy: "\\draw (0,0) -- (1,1);",
    xyz: "\\draw (0,0,0) -- (1,1,1);",
    polar: "\\draw (0,0) -- (30:2);",
    calc: libraries.calc,
    "barycentric cs":
      "\\coordinate (A) at (0,0); \\coordinate (B) at (2,0); \\coordinate (C) at (0,2); \\draw (barycentric cs:A=1,B=1,C=1) circle (.1);",
    "intersection cs":
      "\\coordinate (A) at (0,0); \\coordinate (B) at (2,2); \\coordinate (C) at (0,2); \\coordinate (D) at (2,0); \\draw (intersection cs:first line={(A)--(B)},second line={(C)--(D)}) circle (.1);",
    "intersection of":
      "\\coordinate (A) at (0,0); \\coordinate (B) at (2,2); \\coordinate (C) at (0,2); \\coordinate (D) at (2,0); \\draw (intersection of A--B and C--D) circle (.1);",
    "name intersections": libraries.intersections,
    "|- and -|": "\\draw (0,0) |- (1,1) -| (2,0);",
  }
  for (const k of T.coordinateSystems) probe(systems[k] ?? assert.fail("No fixture for " + k))
  for (const k of T.styles)
    assert.ok(
      Object.values(fixtures).some((f) => f.includes(k)),
      k,
    )
  const env = {
    tikzpicture: ops["--"],
    scope: "\\begin{scope}[shift={(1,0)}]\\draw (0,0)--(1,0);\\end{scope}",
    tikzcd: libraries.cd,
    axis: libraries.pgfplots,
  }
  for (const e of T.environments)
    assert.ok(
      L.fromTikz(
        env[e] ??
          specialized.find((t) => t.source.includes("\\begin{" + e + "}"))?.source ??
          assert.fail(e),
      ).blocks.length,
    )
})

test("capabilities • npm release notifies Lyran.AI after publishing, gated and non-blocking", () => {
  const yml = readFileSync(".github/workflows/release-npm.yml", "utf8")
  const publish = yml.indexOf("npm publish")
  const gate = yml.indexOf("- name: Check for the Lyran.AI dispatch token")
  const notify = yml.indexOf("- name: Notify Lyran.AI")
  assert.ok(publish > 0 && gate > publish && notify > gate)
  const step = yml.slice(notify)
  assert.match(yml.slice(gate, notify), /secrets\.LYRAN_AI_DISPATCH_TOKEN/)
  assert.match(yml.slice(gate, notify), /if \[ -n "\$LYRAN_AI_DISPATCH_TOKEN" \]/)
  assert.match(step, /if: success\(\) && steps\.dispatch\.outputs\.enabled == 'true'/)
  assert.match(step, /continue-on-error: true/)
  assert.match(step, /repos\/parvardi\/lyran-ai\/dispatches/)
  assert.match(step, /event_type:"lyranim_published"/)
  assert.match(
    step,
    /client_payload:\{version:process\.env\.VERSION,tag:process\.env\.GITHUB_REF_NAME,capabilitiesSchemaVersion:caps\.schemaVersion\}/,
  )
  // Secrets never appear in a step condition or on a command line.
  assert.doesNotMatch(yml, /if:[^\n]*secrets\./)
  for (const line of yml.split("\n").filter((l) => l.includes("secrets.")))
    assert.match(line, /^\s+[A-Z_]+: \$\{\{ secrets\.[A-Z_]+ \}\}$/, line)
})
