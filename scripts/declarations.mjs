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
    const names = []
    for (const [name, sym] of table(path)) {
      if (symbols.get(name) !== sym) throw Error("Subpath type conflict " + path + " " + name)
      names.push((sym.flags & ts.SymbolFlags.Value ? "" : "type ") + name)
    }
    wrappers.set(
      path,
      "export{" +
        names.join(",") +
        '}from"' +
        (path.split("/").length === 3 ? "../" : "./") +
        'index.js";\n',
    )
  }
  const bundle = await rollup({ input: root, plugins: [dts()], external: ["katex"] })
  const { output } = await bundle.generate({ format: "es" })
  await bundle.close()
  const file = ts.createSourceFile(root, output[0].code, ts.ScriptTarget.Latest, true)
  const emitted = new Set()
  const lines = []
  for (const statement of file.statements) {
    if (ts.isExportDeclaration(statement)) continue
    const name = statement.name?.text ?? statement.declarationList?.declarations[0]?.name?.text
    let line = ""
    if (symbols.has(name)) {
      line = "export "
      emitted.add(name)
    }
    // The TS parser, not a text regex, owns literals and template types.
    function token(n) {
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
  await writeFile(root, lines.join("\n") + "\n")
  for (const [path, body] of wrappers) await writeFile(path, body)
}
