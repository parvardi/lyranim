import { basename, extname, join, resolve } from "node:path"
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { createHash } from "node:crypto"
import { extractFigures, fromTikz } from "../dist/index.js"
import { auditTapes } from "./audit.mjs"
import { browserSession } from "./browser.mjs"
import { manuscriptPreview } from "./upgrade-preview.mjs"

const sha = (text) => createHash("sha256").update(text).digest("hex")
const json = (data) => JSON.stringify(data, null, 2) + "\n"

function texBook(rows) {
  const pages = rows
    .filter((r) => r.tex)
    .map(({ entry, tex }) => {
      const body = tex
        .slice(tex.indexOf("\\begin{document}") + 16, tex.lastIndexOf("\\end{document}"))
        .trim()
      return (
        "% " +
        entry.id +
        ", original lines " +
        entry.lines.start +
        "-" +
        entry.lines.end +
        "\n" +
        body
      )
    })
  return [
    "\\documentclass[tikz,border=8pt]{standalone}",
    "\\usepackage[T1]{fontenc}",
    "\\usepackage{lmodern,amsmath,amssymb,cancel}",
    "\\begin{document}",
    ...pages,
    "\\end{document}",
    "",
  ].join("\n")
}

// Each candidate keeps its own evidence, including failures. Never run an
// external TeX command on user input, even after a successful import.
export async function upgradeTex(input, directory) {
  const contents = readFileSync(input, "utf8")
  const file = basename(input)
  const out = resolve(
    directory ?? input.slice(0, input.length - extname(input).length) + "-lyranim",
  )
  if (existsSync(out) && !lstatSync(out).isDirectory())
    throw Error("Choose an output directory, not a file or symbolic link")
  if (existsSync(out) && readdirSync(out).length) {
    const prior = join(out, "manifest.json")
    if (
      !existsSync(prior) ||
      !lstatSync(prior).isFile() ||
      JSON.parse(readFileSync(prior, "utf8")).format !== "lyranim-manuscript-1"
    )
      throw Error("Choose an empty output directory with -o")
    for (const name of readdirSync(out)) {
      const path = join(out, name)
      const stat = lstatSync(path)
      if (!stat.isFile() || stat.nlink !== 1 || resolve(input) === path)
        throw Error("Refusing to overwrite input or linked output " + name)
    }
  }
  const { figures, diagnostics } = extractFigures(contents)
  const manifest = {
    format: "lyranim-manuscript-1",
    file,
    sha256: sha(contents),
    diagnostics,
    figures: [],
  }
  const rows = []
  let checks = 0,
    passed = 0
  const session = figures.length ? await browserSession() : undefined
  try {
    for (const f of figures) {
      const { id, title, kind, lines, span, original, source, diagnostics, context } = f
      const entry = {
        id,
        title,
        kind,
        lines,
        span,
        ...(context ? { context } : {}),
        sha256: sha(original),
        original: id + ".source.tex",
        diagnostics,
        status: "failed",
      }
      const row = { entry, original }
      rows.push(row)
      manifest.figures.push(entry)
      if (diagnostics.some((d) => d.severity === "error")) continue
      try {
        const tape = fromTikz(source, { title })
        if (!tape.blocks.some((b) => b.items.length)) throw Error("Picture has no visible items")
        tape.blocks[0].lines = lines
        tape.metadata = {
          ...tape.metadata,
          manuscript: {
            file,
            sha256: manifest.sha256,
            id,
            kind,
            span,
            lines,
            source,
            ...(context ? { context } : {}),
          },
        }
        entry.tape = id + ".json"
        row.tape = tape
        const audit = (entry.audit = await auditTapes(session, [tape], {
          both: true,
          fps: 24,
          allSliders: true,
        }))
        checks += audit.checks
        const before = session.errors.length
        const tex = await session.page.evaluate(
          (t) => L.toTikzTexMeasured(t, t.duration * 1000, { theme: "warm-monograph" }),
          tape,
        )
        if (session.errors.length !== before)
          throw Error("Browser error while exporting the figure")
        const reimport = fromTikz(tex, { animate: false, draggable: false })
        if (!reimport.blocks.some((b) => b.items.length)) throw Error("Empty TeX round trip")
        entry.tex = id + ".tex"
        entry.texSHA256 = sha(tex)
        row.tex = tex
        if (audit.failed || audit.browserErrors)
          throw Error("Failed two-theme audit: " + JSON.stringify(audit))
        entry.status = "passed"
        passed++
      } catch (error) {
        const message = error.message ?? String(error)
        const position = /TikZ (?:command|statement) at (\d+)/.exec(message)
        const begin = source.indexOf("\\begin{")
        const offset = position ? Number(position[1]) : -1
        const delta =
          begin >= 0 && offset > begin ? source.slice(begin, offset).split("\n").length - 1 : 0
        diagnostics.push({
          line: Math.min(lines.end, lines.start + delta),
          severity: "error",
          message,
        })
      }
    }
    if (session?.errors.length)
      diagnostics.push({ line: 1, severity: "error", message: session.errors.join("\n") })
  } finally {
    await session?.close()
  }
  let errors = 0
  for (const d of [...diagnostics, ...figures.flatMap((f) => f.diagnostics)]) {
    if (d.severity === "error") errors++
    console.error(file + ":" + d.line + ": " + d.severity + " — " + d.message)
  }
  manifest.summary = { figures: figures.length, passed, checks, errors }
  mkdirSync(out, { recursive: true })
  const write = (name, value) => {
    const path = join(out, name)
    if (resolve(input) === path) throw Error("Refusing to overwrite input manuscript")
    writeFileSync(path, value)
  }
  for (const { entry, original, tex, tape } of rows) {
    write(entry.original, original)
    if (tape) write(entry.tape, json(tape))
    if (tex) write(entry.tex, tex)
  }
  const book = texBook(rows)
  const report = json(manifest)
  write("manifest.tex", book)
  write("manifest.json", report)
  write("index.html", manuscriptPreview(manifest, rows, book, report))
  return { ...manifest.summary, output: out }
}
