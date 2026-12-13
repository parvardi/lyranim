import katex, { type KatexOptions } from "katex"

// KaTeX 0.19.1 exposes a syntax tree with source ranges. Only rewrite ranges
// in the original lexer, never offsets in expanded macro definitions.
export type Node = {
  type: string
  mode?: string
  text?: string
  name?: string
  label?: string
  font?: string
  family?: string
  loc?: { lexer: { input: string }; start: number; end: number }
  body?: Node | Node[] | Node[][]
  base?: Node
  sub?: Node
  sup?: Node
  numer?: Node
  denom?: Node
  index?: Node
}

export function parseMath(source: string, settings: KatexOptions) {
  return (katex as unknown as { __parse(s: string, opts: KatexOptions): Node[] }).__parse(
    source,
    settings,
  )
}

/** Only double groups in expression position are v1 marks. In particular,
 * \frac{x}{{y}} needs both braces around its denominator. Replacing them
 * with a bare \htmlId makes TeX consume just the control sequence. */
export function markGroups(source: string, tree: Node[]) {
  if (!source.includes("{{")) return source
  const groups = new Map<number, number>()
  function visit(n: Node | Node[]) {
    if (Array.isArray(n)) return n.forEach(visit)
    if (n.type === "supsub" && n.base) return visit(n.base)
    const { loc, body } = n
    if (!Array.isArray(body)) return
    if (n.type === "ordgroup" && loc) {
      const inner = body[0]
      if (
        loc.lexer.input === source &&
        body.length === 1 &&
        inner &&
        !Array.isArray(inner) &&
        inner.type === "ordgroup" &&
        inner.loc?.start === loc.start + 1 &&
        inner.loc.end === loc.end - 1 &&
        source.startsWith("{{", loc.start) &&
        source.startsWith("}}", loc.end - 2)
      )
        groups.set(loc.start, loc.end)
    } else body.forEach(visit)
  }
  tree.forEach(visit)
  let marked = "",
    at = 0,
    serial = 0
  for (const [start, end] of [...groups].sort((a, b) => a[0] - b[0])) {
    marked +=
      source.slice(at, start) +
      "\\htmlId{ly" +
      serial++ +
      "}{" +
      source.slice(start + 2, end - 2) +
      "}"
    at = end
  }
  return marked + source.slice(at)
}
