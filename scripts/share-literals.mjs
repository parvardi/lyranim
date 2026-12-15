// Bind only portable, receiver-independent builtins. esbuild's identifier
// resolver distinguishes these references from strings and local bindings.
import ts from "typescript"
const names = [
  ...[
    "PI",
    "max",
    "min",
    "hypot",
    "atan2",
    "cos",
    "sin",
    "ceil",
    "abs",
    "round",
    "exp",
    "sign",
    "sqrt",
    "floor",
    "tan",
    "acos",
    "log",
    "log10",
  ].map((k) => "Math." + k),
  "Number.isInteger",
  "Number.isFinite",
  "Number.isSafeInteger",
  "Number.EPSILON",
  "Object.keys",
  "Object.hasOwn",
  "Object.values",
  "Object.entries",
  "Object.create",
  "Object.assign",
  "Array.isArray",
  "JSON.parse",
  "JSON.stringify",
]
export const define = Object.fromEntries(names.map((n, i) => [n, "__lyBuiltin" + i]))

// Group repeated data literals before local-name mangling. Do not touch
// module paths, directive prologues, class members, keys or regexp bodies.
export function shareLiterals(source) {
  const file = ts.createSourceFile(
    "runtime.js",
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.JS,
  )
  const groups = new Map()
  function visit(n) {
    if (ts.isStringLiteral(n)) {
      const p = n.parent
      if (
        n.text.length < 3 ||
        p.name === n ||
        ts.isExpressionStatement(p) ||
        ts.isImportDeclaration(p) ||
        ts.isExportDeclaration(p) ||
        ts.isImportSpecifier(p) ||
        ts.isExportSpecifier(p) ||
        ts.isBindingElement(p)
      )
        return
      if (!groups.has(n.text)) groups.set(n.text, [])
      groups.get(n.text).push(n)
    } else ts.forEachChild(n, visit)
  }
  visit(file)
  const declarations = Object.entries(define).map(([k, v]) => v + "=" + k)
  const edits = []
  for (const [s, nodes] of groups) {
    if (nodes.length < 5) continue
    const id = "__lyText" + declarations.length
    declarations.push(id + "=" + JSON.stringify(s))
    for (const node of nodes) edits.push([node.getStart(), node.end, id])
  }
  let out = "const " + declarations.join(",") + ";\n",
    cursor = 0
  for (const [lo, hi, id] of edits.sort((a, b) => a[0] - b[0])) {
    out += source.slice(cursor, lo) + " " + id + " "
    cursor = hi
  }
  return out + source.slice(cursor)
}
