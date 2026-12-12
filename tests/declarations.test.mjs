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
