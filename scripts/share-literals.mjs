// Bind only portable, receiver-independent builtins. esbuild's identifier
// resolver distinguishes these references from strings and local bindings.
import ts from "typescript"
const names = [
  "Error",
  "RangeError",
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

// Give local parameters the same one-letter names in independent functions.
// Reserve the single letters at module scope via Terser's public name cache.
// Cache keys contain a space, so they can never match a source identifier.
// Terser still owns scope analysis, keyword checks and collision avoidance.
export function compactNames() {
  const letters = "etrinolaschudfpgmwvy"
  const props = Object.fromEntries([...letters].map((c) => ["$local " + c, c]))
  const nth_identifier = {
    get(i) {
      let name = ""
      do {
        name += letters[i % letters.length]
        i = Math.floor(i / letters.length) - 1
      } while (i >= 0)
      return name
    },
  }
  return { mangle: { nth_identifier }, nameCache: { vars: { props } } }
}
