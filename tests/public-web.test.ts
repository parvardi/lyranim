import { test } from "node:test"
import assert from "node:assert/strict"
import { deflateSync, inflateSync } from "node:zlib"
import { readFileSync } from "node:fs"
import { build } from "esbuild"
import * as L from "lyranim"
import { showcase } from "lyranim/showcase"
import expected from "./v2-exports.json" with { type: "json" }

// Snapshot of runtime exports from an unmodified build of the v2.0.0 tag.
for (const [entry, keys] of Object.entries(expected)) {
  test("2.0 import contract • " + entry, async () => {
    const api = await import(entry)
    assert.ok(keys.length > 0)
    for (const key of keys) {
      assert.ok(Object.hasOwn(api, key), key)
      if (entry !== "lyranim/react" && Object.hasOwn(L, key))
        assert.equal(api[key], L[key as keyof typeof L], key)
    }
  })
}
test("2.0 stylesheet and CLI entry points remain available", () => {
  assert.match(import.meta.resolve("lyranim/style.css"), /dist\/style.css$/)
  const { bin, sideEffects } = JSON.parse(readFileSync("package.json", "utf8"))
  assert.equal(bin.lyranim, "scripts/cli.mjs")
  assert.ok(sideEffects.includes("./dist/register.js"))
})
test("Cloudflare Workers • neutral ESM graph has no Node or DOM boot dependency", async () => {
  const result = await build({
    stdin: {
      contents:
        'export {fromTikz, parseTape, fromLyranV6, encodeScene, wordOffsets} from "lyranim"',
      resolveDir: process.cwd(),
    },
    platform: "neutral",
    conditions: ["worker", "workerd", "import"],
    mainFields: ["module", "main"],
    write: false,
    bundle: true,
    format: "esm",
    target: "es2022",
    metafile: true,
  })
  assert.deepEqual(
    Object.values(result.metafile.outputs).flatMap((x) => x.imports),
    [],
  )
  assert.ok(
    !Object.keys(result.metafile.inputs).some(
      (x) => x.includes("dist/cli") || x.startsWith("site/"),
    ),
  )
  const bundle = await import(
    "data:text/javascript;base64," + Buffer.from(result.outputFiles[0].contents).toString("base64")
  )
  assert.equal(bundle.fromTikz(sample).duration, 5)
})

const sample = "\\begin{tikzpicture}\\draw (0,0)--(2,1);\\end{tikzpicture}"
const hero = L.fromTikz(readFileSync("site/hero.tex", "utf8"))
const plain = (t: unknown) => JSON.parse(JSON.stringify(t))
const fragment = (raw: string | Buffer) => "#scene=" + deflateSync(raw).toString("base64url")
test("Public catalogue • 36 distinct and parseable tapes", () => {
  assert.equal(showcase.length, 36)
  assert.equal(new Set(showcase.map((t) => t.title)).size, 36)
})
for (const [i, tape] of showcase.entries()) {
  test("Lossless URL, zlib interoperability and seek • " + tape.title, async () => {
    const state = L.state()
    for (const s of tape.sliders ?? []) state.params[s.name] = s.max
    const view: L.SceneView = {
      time: tape.duration * 0.625,
      mode: i % 2 ? "cinema" : "classroom",
      theme: i % 3 ? "obsidian-cinema" : "warm-monograph",
      rate: 1.5,
      state,
    }
    const before = plain({ tape, ...view })
    const hash = await L.encodeScene(tape, view)
    assert.match(hash, /^#scene=[A-Za-z0-9_-]+$/)
    assert.deepEqual(
      JSON.parse(inflateSync(Buffer.from(hash.slice(7), "base64url")).toString("utf8")),
      before,
    )
    assert.deepEqual(
      await L.decodeScene(new URL(hash, "https://example.org/lyranim/").hash),
      before,
    )
    assert.deepEqual(plain({ tape, ...view }), before)
  })
}
test("Interactive permalink • pen, positions, slider, per-block orbit and raw draft", async () => {
  const state: L.State = {
    params: { t: 0.41 },
    points: { P0: [313.1, 204.3] },
    orbits: { tikz: [-0.12, 1.8] },
    orbit: [0, 0],
  }
  const notes = [
    {
      id: "note-1",
      blockId: "tikz",
      color: "#007766",
      width: 3,
      points: [
        { localX: 0, localY: 30 },
        { localX: 20, localY: 0 },
      ],
    },
  ]
  const draft = { lang: "ts" as const, source: "throw new Error('π ∑ 🌊 </script>')" }
  const scene = await L.decodeScene(await L.encodeScene(hero, { notes, state, draft, time: 0 }))
  assert.deepEqual(scene, plain({ tape: hero, notes, state, draft, time: 0 }))
})
test("Unicode and combining marks survive an independently generated fragment", async () => {
  const tape = { ...hero, title: "n\u0303 · 曲線 · ∫ 𝜋 · 🪐".repeat(4096) }
  const scene = await L.decodeScene(fragment(JSON.stringify({ tape, evil: true })))
  assert.deepEqual(scene, plain({ tape }))
})
for (const [name, value] of Object.entries({
  "out-of-range time": { time: 6 },
  "negative time": { time: -1 },
  "zero playback speed": { rate: 0 },
  "prototype theme": { theme: "toString" },
  "invalid mode": { mode: "print" },
  "wrong language": { draft: { lang: "html", source: "" } },
  "missing draft source": { draft: { lang: "ts" } },
  "invalid note block": { notes: [{ blockId: "missing", width: 4, color: "#001122", points: [] }] },
  "out-of-bounds parameter": { state: { ...L.state(), params: { t: 1.1 } } },
  "unknown parameter": { state: { ...L.state(), params: { q: 0 } } },
  "malformed point": { state: { ...L.state(), points: { P1: [0] } } },
  "malformed orbit": { state: { ...L.state(), orbits: { tikz: "none" } } },
  "invalid view list": { notes: {} },
})) {
  test("Invalid scene view rejected on import and export • " + name, async () => {
    await assert.rejects(L.decodeScene(fragment(JSON.stringify({ tape: hero, ...value }))))
    await assert.rejects(L.encodeScene(hero, value as L.SceneView))
  })
}
for (const [name, data] of Object.entries({
  "empty fragment": "#scene=",
  "incorrect prefix": "scene=123",
  "base64 padding": "#scene=ab=",
  "non-zlib bytes": "#scene=ZmlzaA",
  "plain text": fragment("x"),
  "malformed UTF-8": fragment(Buffer.from([0xff, 0xfe])),
  "no tape": fragment("{}"),
  "inflate bound": fragment(" ".repeat(8 * 1024 * 1024 + 1)),
  "double-encoded tape": fragment(JSON.stringify({ tape: JSON.stringify(hero) })),
  "unsupported JSON version": fragment('{"tape":{"version":8}}'),
}))
  test("Decoder rejects " + name, async () => {
    await assert.rejects(L.decodeScene(data))
  })

test("Markup fence • leading whitespace, trailing newline and MathML markup in strings", () => {
  const t = { ...hero, title: "<script>never()</script>\n \u03b1" }
  assert.deepEqual(L.readFence(" \t" + JSON.stringify(t) + "\n"), plain(t))
})
test("Markup fence • implicit TikZ from a comment and explicit text/tikz-lyranim", () => {
  assert.deepEqual(L.readFence("% hello\n" + sample), L.readFence("% hello\n" + sample, true))
  assert.equal(L.readFence(sample).version, 1)
})
for (const [name, body] of Object.entries({
  empty: "   ",
  "imperative code": "return L.scene('code')",
  "TeX input": "\\input{secret}",
  "missing version": "{}",
  huge: "x".repeat(8000001),
}))
  test("Markup rejects " + name, () => assert.throws(() => L.readFence(body)))
