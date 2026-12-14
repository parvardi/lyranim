// Optional release gate. The npm archive, independent of this checkout,
// supplies the published declarations and unmodified example tapes.
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import assert from "node:assert/strict"
import ts from "typescript"
import { browserSession } from "./browser.mjs"
import v1 from "../tests/v1-exports.json" with { type: "json" }
import v2 from "../tests/v2-exports.json" with { type: "json" }
import { parseTape } from "../dist/index.js"

const second = process.argv[2] === "--v2"
const version = second ? "2.0.0" : "1.0.0"
const archive = resolve(
  process.argv[second ? 3 : 2] ??
    (second ? "output/v2/release/lyranim-2.0.0.tgz" : "output/v2/lyranim-1.0.0.tgz"),
)
const bytes = readFileSync(archive)
// Verify against the GitHub release asset digest (v2) or npm integrity (v1)
// before extracting or importing any code from the supplied archive.
if (second)
  assert.equal(
    createHash("sha256").update(bytes).digest("hex"),
    "89b9496288a55f5fa91a62aee2b9202208b4b011172e3166d4ee99511e3b598d",
  )
else
  assert.equal(
    createHash("sha512").update(bytes).digest("base64"),
    "0l3tRZvzikovTiXFDNIbPBTvpI0p1LR6YT2ml/KYphYU98MQkZDtovzE/PMoOPbi+MfmCuF66AlGScVcpM5FeQ==",
  )
mkdirSync("output/v2", { recursive: true })
const dir = mkdtempSync(resolve("output/v2/release-v1-"))
const root = join(dir, "package")
const entry = (s) => pathToFileURL(join(root, s)).href
const read = (name) => JSON.parse(readFileSync(join(root, name), "utf8"))
const client = join(dir, "client.mts")

function checkClient(code, comparePublic = false) {
  writeFileSync(client, code)
  const options = {
    strict: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.NodeNext,
    noEmit: true,
    verbatimModuleSyntax: true,
    types: [],
  }
  const host = ts.createCompilerHost(options)
  if (comparePublic) {
    // Two copies of the *same* release get different nominal private brands
    // and cannot both register the same HTML tag in one TS program. Project
    // only their public shapes for cross-assignment. Each complete module,
    // including its original DOM augmentation, also compiles on its own.
    const read = host.readFile.bind(host)
    host.readFile = (file) => {
      const source = read(file)
      if (!source) return source
      if (file === join(root, "dist/index.d.ts"))
        return source
          .replaceAll("#private;", "")
          .replace('"lyranim-player":LyranimElement', '"lyranim-player-2-0":LyranimElement')
      if (file === resolve("dist/index.d.ts")) return source.replaceAll("#private;", "")
      return source
    }
  }
  const program = ts.createProgram([client], options, host)
  const issues = ts.getPreEmitDiagnostics(program)
  if (issues.length)
    throw Error(
      ts.formatDiagnostics(issues, {
        getCurrentDirectory: () => process.cwd(),
        getCanonicalFileName: (f) => f,
        getNewLine: () => "\n",
      }),
    )
  return program
}

try {
  execFileSync("tar", [
    "-xzf",
    archive,
    "-C",
    dir,
    "package/dist",
    "package/package.json",
    ...(second ? [] : ["package/examples/first.json"]),
  ])
  const pkg = read("package.json")
  assert.equal(pkg.version, version)
  // A v2 function must accept every v1 argument tuple. A v2 instance
  // must still supply every v1 member, including the old method calls.
  // The two new discriminants in Effect and additional models are allowed
  // in outputs. Compare authored input types independently below.
  let clientCode = `
    type Callable<T> = T extends (...args:infer A)=>unknown
      ? (...args:A)=>unknown
      : T extends new (...args:infer A)=>unknown
        ? new (...args:A)=>unknown
        : unknown
    type Members<T> = { [K in keyof T]:Callable<T[K]> }
    type Input<Accepted, Source extends Accepted> = Source
  `
  let modules = 0,
    names = 0
  for (const [spec, keys] of Object.entries(second ? v2 : v1)) {
    const k = spec.replace("lyranim", ".")
    let file = pkg.exports[k]
    for (const [pattern, path] of Object.entries(pkg.exports)) {
      if (file || !pattern.endsWith("*") || !k.startsWith(pattern.slice(0, -1))) continue
      file = path.replace("*", k.slice(pattern.length - 1))
    }
    const old = await import(entry(file)),
      next = await import(spec)
    assert.deepEqual(Object.keys(old).sort(), [...keys].sort(), spec)
    for (const key of keys) {
      assert.equal(typeof next[key], typeof old[key], spec + " • " + key)
      assert.ok(Object.hasOwn(next, key))
    }
    const i = modules++
    clientCode +=
      "\nimport * as Old" +
      i +
      ' from "./package/' +
      file.slice(2) +
      '"\nimport * as New' +
      i +
      ' from "' +
      spec +
      '"\n'
    clientCode += "const calls" + i + ":Members<typeof Old" + i + ">=New" + i + "\n"
    if (second) clientCode += "const api" + i + ":typeof Old" + i + "=New" + i + "\n"
    names += keys.length
  }
  if (second) {
    const imports = clientCode.split("\n").filter((line) => line.startsWith("import *"))
    for (const version of ["Old", "New"]) {
      checkClient(
        imports.filter((line) => line.includes("as " + version)).join("\n") +
          "\nconst element:" +
          version +
          '0.LyranimElement=document.createElement("lyranim-player")',
      )
    }
    clientCode +=
      '\nconst tag: HTMLElementTagNameMap["lyranim-player-2-0"]=document.createElement("lyranim-player")\n'
  }
  const base = checkClient(clientCode, second)
  const tc = base.getTypeChecker()
  let types = 0
  for (const statement of base.getSourceFile(client).statements) {
    if (!ts.isImportDeclaration(statement)) continue
    const ref = statement.importClause.namedBindings.name.text
    if (!ref.startsWith("Old")) continue
    const mod = tc.getSymbolAtLocation(statement.moduleSpecifier)
    for (const symbol of tc.getExportsOfModule(mod)) {
      const s = symbol.flags & ts.SymbolFlags.Alias ? tc.getAliasedSymbol(symbol) : symbol
      if (!(s.flags & ts.SymbolFlags.Type)) continue
      const a = ref + "." + symbol.name,
        b = a.replace("Old", "New")
      // Instances have new methods and members. Verify their existing
      // interface in the direction a consumer actually calls them.
      const instance = s.flags & ts.SymbolFlags.Class || symbol.name === "Player"
      const constraint = instance ? "Members<" + a + ">, " + b : b + ", " + a
      clientCode += "type Contract" + types++ + "=Input<" + constraint + ">\n"
    }
  }
  checkClient(clientCode, second)
  console.log({ modules, names, types })
  const { showcase, classroomShowcase } = await import(entry("dist/showcase/index.js"))
  assert.equal(showcase.length, second ? 36 : 24)
  const tall = classroomShowcase()
  const tapes = second ? showcase : [...showcase, read("examples/first.json")]
  for (const t of [...tapes, tall]) {
    const data = JSON.parse(JSON.stringify(t))
    assert.deepEqual(parseTape(JSON.stringify(t)), data)
  }
  const session = await browserSession()
  let frames = 0
  try {
    for (const tape of tapes)
      for (const theme of ["obsidian-cinema", "warm-monograph"]) {
        const reports = await session.page.evaluate(
          async ([t, theme]) => {
            await load(t, { theme })
            const reports = []
            for (const k of [0.15, 0.45, 0.75, 1, 0.45, 0.15]) {
              const { overlaps, clipped, broken, contrast, boxes } = await at(k)
              reports.push({ boxes, issues: [...overlaps, ...clipped, ...broken, ...contrast] })
            }
            return reports
          },
          [tape, theme],
        )
        for (const r of reports)
          assert.deepEqual(r.issues, [], tape.title + " " + theme + " " + r.issues)
        assert.deepEqual(reports[1].boxes, reports[4].boxes, tape.title + " at 45%")
        assert.deepEqual(reports[0].boxes, reports[5].boxes, tape.title + " at 15%")
        frames += reports.length
      }
    assert.deepEqual(session.errors, [])
  } finally {
    await session.close()
  }
  console.log(
    "Verified archive digest, v" + version + " calls and input types,",
    tapes.length + 1,
    "tapes,",
    frames,
    "browser frames in both themes.",
  )
} finally {
  rmSync(dir, { recursive: true, force: true })
}
