import { test } from "node:test"
import assert from "node:assert/strict"
import ts from "typescript"
import * as L from "lyranim"

const program = ts.createProgram(["dist/index.d.ts", "src/index.ts"], {
  module: ts.ModuleKind.NodeNext,
  target: ts.ScriptTarget.ES2022,
  noLib: true,
  types: [],
})
const checker = program.getTypeChecker()
function members(file) {
  const symbol = checker.getSymbolAtLocation(program.getSourceFile(file))
  return new Map(checker.getExportsOfModule(symbol).map((s) => [s.name, s]))
}
const packed = members("dist/index.d.ts")
test("declarations • every public name matches the source", () => {
  assert.deepEqual([...packed.keys()].sort(), [...members("src/index.ts").keys()].sort())
})
test("declarations • no phantom imports for internal implementation helpers", () => {
  const values = [...packed.values()]
    .filter((s) => s.flags & ts.SymbolFlags.Value)
    .map((s) => s.name)
  assert.deepEqual(values.sort(), Object.keys(L).sort())
})
test("declarations • TypeScript quick info includes units and syntax", () => {
  const doc = (name) => ts.displayPartsToString(packed.get(name).getDocumentationComment(checker))
  assert.match(doc("scene"), /seconds/)
  assert.match(doc("tex"), /pixels/)
  assert.match(doc("TransformMatchingTex"), /\{\{term\}\}.*radians/)
  assert.match(doc("toTikzTexMeasured"), /timestampMs/)
})

import { readFileSync } from "node:fs"
import v1 from "./v1-exports.json" with { type: "json" }

// Each facade must retain one copy of every value exposed by the root.
// The adapter and the standalone showcase deliberately use the old .js entry.
for (const spec of new Set([
  ...Object.keys(v1),
  "lyranim/morph",
  "lyranim/proof",
  "lyranim/tikz",
  "lyranim/science",
])) {
  const entry = new URL(import.meta.resolve(spec))
  if (!entry.pathname.endsWith(".mjs")) continue
  test("declarations • " + spec + " has matching ESM and TypeScript exports", async () => {
    const mod = await import(spec)
    for (const [key, v] of Object.entries(mod)) assert.equal(v, L[key])
    const old = new URL(entry.href.replace(/\.mjs$/, ".js"))
    assert.equal(readFileSync(entry, "utf8"), readFileSync(old, "utf8"))
    const dts = readFileSync(new URL(entry.href.replace(/\.mjs$/, ".d.mts")), "utf8")
    assert.equal(dts, readFileSync(new URL(old.href.replace(/\.js$/, ".d.ts")), "utf8"))
    assert.deepEqual(
      dts
        .slice(7, dts.indexOf("}"))
        .split(",")
        .filter((k) => !k.startsWith("type ")),
      Object.keys(mod),
    )
  })
}
