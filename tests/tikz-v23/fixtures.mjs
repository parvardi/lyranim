import { readFileSync, readdirSync } from "node:fs"
import { extractFigures } from "lyranim/tikz"

const root = "tests/tikz-v23/"
export const fixtures = readdirSync(root)
  .filter((f) => f.endsWith(".tex"))
  .sort()
  .map((file) => {
    const original = readFileSync(root + file, "utf8")
    const { figures, diagnostics } = extractFigures(original)
    const source = figures[0]?.source
    if (diagnostics.length || figures.length !== 1 || figures[0].diagnostics.length || !source)
      throw Error("Cannot extract " + file)
    return { file, source, original }
  })
const keys = [
  "tkz-euclide",
  "tkz-euclide",
  "tkz-euclide",
  "tkz-base",
  "tkz-tab",
  "ytableau",
  "youngtab",
  "pgfplots.fillbetween",
  "pgfplots.groupplots",
  "pgfplots.polar",
  "pgfplots.errors",
  "forest",
  "tikz-qtree",
  "automata",
  "fit",
  "patterns",
  "spy",
  "braids",
  "knots",
  "circuitikz",
  "quantikz",
]
export const dialects = Object.fromEntries(keys.map((id, i) => [id, fixtures[i]]))
dialects.positioning = dialects.fit
