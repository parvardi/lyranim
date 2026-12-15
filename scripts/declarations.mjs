import { writeFile } from "node:fs/promises"
import { rollup } from "rollup"
import { dts } from "rollup-plugin-dts"
import ts from "typescript"

// Keep the package declaration graph as small as its ESM graph. Re-export
// each secondary entry by symbol identity, including type-only exports.
export async function declarations(files) {
  const paths = files.map((s) => s.replace(/\.js$/, ".d.ts"))
  const root = "dist/index.d.ts"
  const program = ts.createProgram([root, ...paths], {
    module: ts.ModuleKind.NodeNext,
    target: ts.ScriptTarget.ES2022,
    types: [],
    noLib: true,
  })
  const check = program.getTypeChecker()
  const table = (path) =>
    new Map(
      check
        .getExportsOfModule(check.getSymbolAtLocation(program.getSourceFile(path)))
        .map((s) => [s.name, s.flags & ts.SymbolFlags.Alias ? check.getAliasedSymbol(s) : s]),
    )
  const symbols = table(root)
  const wrappers = new Map()
  for (const path of paths) {
    // Keep the value list in ESM namespace order. The adjacent .js and
    // .d.ts files then share the same bytes in the gzip dictionary.
    const names = [],
      types = []
    for (const [name, sym] of table(path)) {
      if (symbols.get(name) !== sym) throw Error("Subpath type conflict " + path + " " + name)
      if (sym.flags & ts.SymbolFlags.Value) names.push(name)
      else types.push("type " + name)
    }
    wrappers.set(
      path,
      "export{" +
        [...names.sort(), ...types.sort()].join(",") +
        '}from"' +
        (path.split("/").length === 3 ? "../" : "./") +
        'index.js";\n',
    )
  }
  const bundle = await rollup({ input: root, plugins: [dts()], external: ["katex"] })
  const { output } = await bundle.generate({ format: "es" })
  await bundle.close()
  // Retain full internal notes for readers of the downloadable reference.
  await writeFile("dist/reference.txt", output[0].code)
  const file = ts.createSourceFile(root, output[0].code, ts.ScriptTarget.Latest, true)
  const emitted = new Set()
  const lines = []
  for (const statement of file.statements) {
    if (ts.isExportDeclaration(statement)) continue
    const name = statement.name?.text ?? statement.declarationList?.declarations[0]?.name?.text
    let line = ""
    if (symbols.has(name)) {
      // Keep units and notation in editor hover text. The full documentation
      // for every export is in reference.txt.
      const doc = ts.displayPartsToString(symbols.get(name).getDocumentationComment(check))
      const summary =
        /seconds|pixels|radians|timestampMs|\{\{term\}\}|\{text\}|TeX/.test(doc) &&
        !doc.includes("\n") &&
        doc.length <= 68
          ? "/** " + doc + " */"
          : ""
      line = summary + "export "
      emitted.add(name)
    }
    // The TS parser, not a text regex, owns literals and template types.
    function token(n) {
      if (ts.isJSDoc(n)) return
      // An exported declaration is already ambient in .d.ts. Private
      // top-level declarations still need their explicit modifier.
      if (n.kind === ts.SyntaxKind.DeclareKeyword && n.parent === statement && symbols.has(name))
        return
      if (!n.getChildCount(file)) {
        const s = n.getText(file)
        if (/[\w$]$/.test(line) && /^[\w$]/.test(s)) line += " "
        line += s
      } else for (const child of n.getChildren(file)) token(child)
    }
    token(statement)
    lines.push(line)
  }
  for (const name of symbols.keys())
    if (!emitted.has(name)) throw Error("Missing declaration " + name)
  // An explicit export list disables ambient export of internal helpers.
  // Without it TypeScript offers imports that do not exist at runtime.
  lines.push("export{};")
  await writeFile(root, lines.join("\n") + "\n")
  for (const [path, body] of wrappers) await writeFile(path, body)
}
