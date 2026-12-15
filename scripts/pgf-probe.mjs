// Native measurements for fixed, versioned fixtures only. Never called
// by the importer, CLI, Studio or for an arbitrary path supplied by a user.
import { execFileSync } from "node:child_process"
import { writeFileSync, readFileSync } from "node:fs"
import { join } from "node:path"
import assert from "node:assert/strict"

export function pdf(dir, name, source) {
  writeFileSync(join(dir, name + ".tex"), source)
  try {
    return execFileSync(
      "pdflatex",
      ["-no-shell-escape", "-interaction=nonstopmode", "-halt-on-error", name + ".tex"],
      { cwd: dir, timeout: 60000, encoding: "utf8", maxBuffer: 16000000 },
    )
  } catch (e) {
    throw Error(name + "\n" + (e.stdout ?? e.message).slice(-950))
  }
}
const setup = String.raw`\newdimen\lyx\newdimen\lyy
\newcommand{\lyread}[2]{\pgfextractx{\lyx}{#2}\pgfextracty{\lyy}{#2}\typeout{LY-#1=\number\lyx,\number\lyy}}
\newcommand{\lyanchor}[2]{\lyread{#1}{\pgfpointanchor{#2}{center}}}
\lyx=1cm\typeout{UNIT=\number\lyx}
`
export function measure(dir, file) {
  const source = readFileSync(join("tests/tikz-v23", file), "utf8")
  const points = source
    .match(/^% @points (.+)$/m)[1]
    .trim()
    .split(/\s+/)
  const anchors = points
    .map((s) => s.split("="))
    .map(([id, key = id]) => "\\lyanchor{" + id + "}{" + key + "}\n")
    .join("")
  const custom = source.includes("% @measure ")
  const doc = source.replace("\\begin{document}", setup + "\\begin{document}")
  const log = pdf(
    dir,
    file.slice(0, -4) + "-native",
    custom
      ? doc.replace(/^% @measure (.*)$/gm, (_, s) => s.replace("@anchors", anchors))
      : doc.replace(
          /\\end\{(?:circuitikz|tikzpicture)\}/,
          (s) => "{\\pgftransformreset\n" + anchors + "}\n" + s,
        ),
  )
  const unit = Number(/UNIT=(\d+)/.exec(log)?.[1])
  assert.ok(unit > 0)
  const out = Object.create(null)
  for (const [, id, x, y] of log.matchAll(/LY-([\w-]+)=(-?\d+),(-?\d+)/g))
    out[id] = [x / unit, y / unit]
  assert.deepEqual(
    Object.keys(out).sort(),
    points.map((s) => s.split("=")[0]).sort(),
    file + " PGF measurements",
  )
  return out
}
