import { type XY, add, scale } from "../math.js"
import { path, tex, text } from "../tape.js"
import type { Context } from "./extension.js"
import { options, unwrap } from "./syntax.js"

// Bracket trees use the midpoint of the outermost children as the parent
// position. Leaf runs carry their widths, independently of the parent label.
export function tree(d: Context) {
  const { c, num, emit, coords } = d
  const forest = c.eat("\\begin{forest}")
  if (!forest && !c.eat("\\Tree")) return
  let o = d.o
  if (forest && c.eat("for tree")) {
    c.expect("=")
    o = options(c.group())
    c.eat(",")
  }
  const level = num(o.get(forest ? "l" : "level distance") ?? "1.5cm")
  const w = num(o.get("minimum width") ?? o.get("minimum size") ?? "1cm")
  const step = w + num(o.get(forest ? "s sep" : "sibling distance") ?? "1cm")
  if (!(level > 0 && step > 0)) throw Error("Invalid tree spacing")
  type Branch = { id: string; label: string; at: XY; children: Branch[] }
  let leaves = 0,
    total = 0
  function node(depth: number): Branch {
    if (depth > 48 || ++total > 512) throw Error("Excessive tree")
    const open = c.eat("[")
    let id = "t" + total,
      label = ""
    if (forest) {
      if (!open) throw Error("Expected child")
      const value = c.skip().rest.startsWith("{") ? c.group() : c.take(/^[^,\[\]]+/)
      label = value.trim()
      const attrs = options(c.take(/^[^\\\[\]]*/))
      id = attrs.get("name") || id
    } else if (!open || c.eat(".")) {
      if (c.eat("\\node")) {
        c.options()
        if (c.skip().rest.startsWith("(")) id = c.group("(")
        label = c.group()
        c.expect(";")
      } else {
        label = c.skip().rest.startsWith("{") ? c.group() : c.take(/^[^\s\[\]]+/)
        if (!label) throw Error("Missing tree label")
      }
    }
    const children: Branch[] = []
    if (open)
      while (!c.eat("]")) {
        if (!c.skip().rest) throw Error("Incomplete tree")
        children.push(node(depth + 1))
      }
    const x = children.length ? (children[0].at[0] + children.at(-1)!.at[0]) / 2 : leaves++ * step
    return { id, label, children, at: [x, -level * depth] }
  }
  const root = node(0),
    shift = scale(root.at, -1)
  if (forest) c.expect("\\end{forest}")
  function visit(n: Branch, parent?: Branch) {
    const at = add(n.at, shift)
    if (Object.hasOwn(coords, n.id)) throw Error("Duplicate tree name")
    coords[n.id] = at
    const s = unwrap(n.label)
    const isMath = s.startsWith("$") && s.endsWith("$")
    if (s)
      emit(
        (isMath ? tex : text)(isMath ? s.slice(1, -1) : s, at, {
          id: n.id,
          color: parent ? "ink" : "cyan",
          size: 24,
        }),
      )
    if (parent)
      emit(
        path([coords[parent.id], at], {
          color: "muted",
          width: 2,
          dock: { from: parent.label ? parent.id : undefined, to: s ? n.id : undefined, pad: 8 },
        }),
      )
    n.children.forEach((k) => visit(k, n))
  }
  visit(root)
}
