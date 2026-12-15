// Real isolate check for the release archive. Requires a local workerd
// binary. No compatibility flags, sockets, API credentials or deployments.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createRequire } from "node:module"
import { pathToFileURL } from "node:url"
import native from "../tests/tikz-v23/native.json" with { type: "json" }
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { tmpdir } from "node:os"
import { build } from "esbuild"
import meta from "../package.json" with { type: "json" }

const binary = process.env.WORKERD ?? "workerd"
const archive = resolve(process.argv[2] ?? "output/v2.3/release/lyranim-" + meta.version + ".tgz")
const cwd = mkdtempSync(join(tmpdir(), "lyranim-isolate-"))
try {
  const worker = String.raw`import * as L from "lyranim"
import { TheoremStage, ProblemStatement } from "lyranim/proof"
import { renderPosterSvg } from "lyranim/player"
import { LYRANIM_CAPABILITIES as caps } from "lyranim/capabilities"

// Importing the whole namespace exercises all top-level initializers.
// Render a mathematical card before any request is dispatched.
if (typeof window !== "undefined" || typeof document !== "undefined" ||
    typeof process !== "undefined" || typeof Buffer !== "undefined") throw Error("Non-neutral environment")
if (TheoremStage !== ProblemStatement || L.TheoremStage !== TheoremStage ||
    L.renderPosterSvg !== renderPosterSvg || Object.keys(L).length < 100) throw Error("Inconsistent exports")
const proof = L.parseTape({
  version: 1, title: "Worker", duration: 4,
  blocks: [{ id: "main", start: 0, height: 540, items: TheoremStage({
    badge: "LEMMA", title: "A square", givens: ["a\\in\\mathbb R"], goal: "a^2\\ge 0"
  }) }]
})
const first = renderPosterSvg(proof)
if (!first.includes('data-issues="0"') || !first.includes("ℝ")) throw Error("Startup poster")
export default {
  test() {
    const templates = caps.studioTemplates.filter(t => t.source)
    if (!templates.some(t => t.id === 'theorem') || !templates.some(t => t.id === 'locus'))
      throw Error("Missing examples")
    let count = 0
    for (const {id, lang, source} of templates) {
      const tape = lang === "tikz" ? L.fromTikz(source) : L.parseTape(source)
      for (const theme of Object.keys(L.themes)) {
        const svg = renderPosterSvg(tape, {theme})
        if (!svg.startsWith("<svg ") || !svg.includes('data-issues="0"') ||
            svg.includes('data-time="0"') || svg.includes("<script")) throw Error(id + " " + theme)
        count++
      }
    }
    if (renderPosterSvg(proof) !== first) throw Error("Non-deterministic render")
    console.log(caps.engineVersion, Object.keys(L).length, "exports and", count, "offline cards")
  }
}`
  writeFileSync(join(cwd, "package.json"), '{"private":true,"type":"module"}\n')
  execFileSync(
    "npm",
    ["install", "--offline", "--no-audit", "--no-fund", "--ignore-scripts", archive],
    { cwd },
  )
  // Read the fixture sources through the installed extractor. Each named
  // compiler below then runs in a distinct isolate without a shared bundle.
  const tikz = createRequire(join(cwd, "package.json")).resolve("lyranim/tikz")
  const { extractFigures } = await import(pathToFileURL(tikz))
  const pictures = Object.entries(native.points).map(([file, points]) => {
    const source = readFileSync(join("tests/tikz-v23", file), "utf8")
    const { figures, diagnostics } = extractFigures(source)
    assert.deepEqual(diagnostics, [])
    assert.equal(figures.length, 1)
    assert.deepEqual(figures[0].diagnostics, [])
    return { file, source: figures[0].source, points }
  })
  assert.equal(pictures.length, 23)
  assert.equal(native.toleranceCm, 0.003)
  const packs = {
    Tkz: ["DefTriangleCenter", [1, 2, 3, 4, 22, 23]],
    Tables: ["Wrong table width", [5, 6, 7]],
    Plots: ["Invalid plot grid", [8, 9, 10, 11]],
    Trees: ["Missing tree label", [12, 13]],
    Weave: ["Invalid braid word", [18, 19]],
    Circuits: ["Missing gate target", [20, 21]],
  }
  // The full compiler also covers automata, fit, patterns and spy.
  const probe = String.raw`function measure(compile, pictures) {
    let count = 0, max = 0
    for (const { file, source, points } of pictures) {
      const drawing = compile(source, { animate: false, draggable: false })
      if (!drawing.items.length) throw Error(file)
      for (const [id, [x, y]] of Object.entries(points)) {
        const [a, b] = drawing.coordinates[id]
        const error = Math.hypot(x - a, y - b)
        if (!(error < 0.003)) throw Error(file + " " + id + " " + error)
        max = Math.max(max, error)
        count++
      }
    }
    console.log(pictures.length, "fixtures,", count, "measurements, max error", max, "cm")
  }`
  const services = []
  async function bundle(name, contents, marker) {
    const file = name + ".js"
    const { metafile } = await build({
      stdin: { contents, resolveDir: cwd },
      format: "esm",
      platform: "neutral",
      conditions: ["worker", "workerd", "import"],
      mainFields: ["module", "main"],
      target: "es2022",
      bundle: true,
      minify: true,
      metafile: true,
      outfile: join(cwd, file),
    })
    const [entry] = Object.values(metafile.outputs)
    assert.deepEqual(entry.imports, [])
    if (marker) {
      const code = readFileSync(join(cwd, file), "utf8")
      assert.doesNotMatch(code, /\bkatex\b|node:|document\.|window\.|\bprocess\./)
      for (const [other] of Object.values(packs))
        assert.equal(code.includes(other), marker === other, name + " " + other)
      console.log(name, entry.bytes, "bytes including fixtures")
    }
    services.push(`(name = "${name}", worker = (
      modules = [(name = "${file}", esModule = embed "${file}")],
      compatibilityDate = "2025-01-01"
    ))`)
  }
  await bundle(
    "lyranim",
    worker + "\n" + probe + "\nmeasure(L.compileTikz, " + JSON.stringify(pictures) + ")",
  )
  for (const [pack, [marker, ids]] of Object.entries(packs)) {
    const selected = pictures.filter(({ file }) => ids.includes(Number.parseInt(file, 10)))
    assert.equal(selected.length, ids.length)
    await bundle(
      "compile" + pack,
      `import { compile${pack} } from "lyranim/tikz"
      ${probe}
      export default { test() { measure(compile${pack}, ${JSON.stringify(selected)}) } }`,
      marker,
    )
  }
  const name = "test.capnp"
  writeFileSync(
    join(cwd, name),
    `using Workerd = import "/workerd/workerd.capnp";
const config :Workerd.Config = (services = [${services.join(",\n")}]);
`,
  )
  execFileSync(binary, ["--version"], { stdio: "inherit" })
  execFileSync(binary, ["test", name], { cwd, stdio: "inherit", timeout: 90000 })
} finally {
  rmSync(cwd, { recursive: true, force: true })
}
