import katex, { type KatexOptions } from "katex"
import { type XY, clamp, lerp } from "../math.js"
import { type Effect, type TextItem, arcMix } from "../tape.js"
import { checkedOptions, instrument, typeset, copyTex, terms } from "./typeset.js"

// KaTeX 0.19.1 exposes a syntax tree with source ranges. Only rewrite ranges
// in the original lexer, never offsets in expanded macro definitions.
type Node = {
  type: string
  mode?: string
  text?: string
  name?: string
  font?: string
  family?: string
  loc?: { lexer: { input: string }; start: number; end: number }
  body?: Node | Node[]
  base?: Node
  sub?: Node
  sup?: Node
  numer?: Node
  denom?: Node
  index?: Node
}
type Token = { id: string; key: string; start: number; end: number; wrap: string }
type Group = { key: string; indices: number[] }
type Match = Extract<Effect, { kind: "match" }>
export function texTree(source: string, macros: Record<string, string> = {}) {
  const settings = checkedOptions(source, macros)
  const tokens: Token[] = [],
    groups: Group[] = []
  if (instrument(source).includes("\\htmlId") && /[{}\\]/.test(source))
    return { tokens, groups, marked: source }
  const tree = (katex as unknown as { __parse(s: string, opts: KatexOptions): Node[] }).__parse(
    source,
    settings,
  )
  function visit(n: Node, argument = false): string {
    const { loc, type, family } = n
    if (!n || !type) return ""
    if (
      loc &&
      n.mode === "math" &&
      loc.lexer.input === source &&
      (type === "mathord" ||
        type === "textord" ||
        (type === "atom" && family && ["bin", "rel", "open", "close", "punct"].includes(family)))
    ) {
      const raw = source.slice(loc.start, loc.end).trimEnd()
      if (raw && (raw === n.text || /^\\[A-Za-z]+$/.test(raw))) {
        const key = n.text ?? raw
        tokens.push({
          id: "ly" + tokens.length,
          key,
          start: loc.start,
          end: loc.start + raw.length,
          wrap: type === "atom" ? "\\math" + family : argument ? "{}" : "",
        })
        return JSON.stringify(key)
      }
    }
    const start = tokens.length,
      parts: string[] = []
    const child = (v?: Node | Node[], arg = false) => {
      if (v) parts.push(Array.isArray(v) ? v.map((x) => visit(x, arg)).join(",") : visit(v, arg))
    }
    child(n.base)
    child(n.sub, true)
    child(n.sup, true)
    child(n.numer, true)
    child(n.denom, true)
    child(n.index)
    child(
      n.body,
      (type !== "ordgroup" && !Array.isArray(n.body)) ||
        (type === "ordgroup" && !!loc && source[loc.start] !== "{"),
    )
    const key = [type, n.font, n.name, n.text, ...parts].join("|")
    if (tokens.length - start > 1)
      groups.push({ key, indices: tokens.slice(start).map((_, i) => start + i) })
    return "(" + key + ")"
  }
  tree.forEach((n) => visit(n))
  // Bound instrumented input independently of KaTeX's macro expansion cap.
  const order = [...tokens].sort((a, b) => a.start - b.start)
  let marked = "",
    at = 0
  for (const p of order) {
    if (p.start < at) return { tokens: [], groups: [], marked: source }
    const atom = "\\htmlId{" + p.id + "}{" + source.slice(p.start, p.end) + "}"
    marked +=
      source.slice(at, p.start) +
      (p.wrap ? (p.wrap === "{}" ? "" : p.wrap) + "{" + atom + "}" : atom)
    at = p.end
  }
  marked += source.slice(at)
  return marked.length > 8192
    ? { tokens: [], groups: [], marked: source }
    : { tokens, groups, marked }
}
type Tree = ReturnType<typeof texTree>
/** Pair complete subexpressions largest first, then unmatched leaves in
 * occurrence order. Destinations that outnumber sources reuse a source. */
function pair(a: Tree, b: Tree, substitutions: Record<string, string> = {}) {
  const used = new Set<number>(),
    indices = b.tokens.map(() => -1)
  const bind = (i: number, j: number) => {
    indices[j] = i
    used.add(i)
  }
  for (const g of [...b.groups].sort((x, y) => y.indices.length - x.indices.length)) {
    if (g.indices.some((j) => indices[j] >= 0)) continue
    const src = a.groups.find(
      (q) =>
        q.key === g.key &&
        q.indices.length === g.indices.length &&
        q.indices.every((i) => !used.has(i)),
    )
    src?.indices.forEach((i, k) => bind(i, g.indices[k]))
  }
  const keys = a.tokens.map((p) =>
    Object.hasOwn(substitutions, p.key) ? substitutions[p.key] : p.key,
  )
  const clones = new Map<string, number>()
  b.tokens.forEach(({ key }, j) => {
    if (indices[j] >= 0) return
    const candidates = keys.flatMap((s, i) => (s === key ? [i] : []))
    if (!candidates.length) return
    let i = candidates.find((v) => !used.has(v))
    if (i == null) {
      const n = clones.get(key) ?? 0
      i = candidates[n % candidates.length]
      clones.set(key, n + 1)
    }
    bind(i, j)
  })
  return indices
}
export function diffTex(
  from: string,
  to: string,
  substitutions: Record<string, string> = {},
  macros?: Record<string, string>,
) {
  const a = texTree(from, macros),
    b = texTree(to, macros)
  return { from: a, to: b, indices: pair(a, b, substitutions) }
}

export function paintTerms(
  el: HTMLElement,
  value: string,
  macros: Record<string, string>,
  highlight?: string[],
) {
  let tree: Tree
  try {
    tree = texTree(value, macros)
  } catch {
    tree = { marked: value, tokens: [], groups: [] }
  }
  typeset(el, tree.marked, macros)
  if (el.dataset.broken && tree.marked !== value) {
    typeset(el, value, macros)
    tree = { marked: value, tokens: [], groups: [] }
  }
  if (highlight?.length)
    for (const node of el.querySelectorAll<HTMLElement>("[data-term]"))
      if (highlight.includes(node.dataset.term!)) node.style.color = "var(--ly-rewrite)"
  el.dataset.latex = copyTex(value)
  el.setAttribute("aria-label", el.dataset.latex)
  return tree
}

type Flight = {
  theta: number
  node: HTMLElement
  start: XY
  end: XY
  ratio: number
  cross?: HTMLElement
  trail: HTMLElement[]
}
type Plan = { children: ChildNode[]; broken?: string; update: (f: number) => void }
const caches = new WeakMap<HTMLElement, WeakMap<TextItem, Map<Match, Plan>>>()
const mounted = new WeakMap<HTMLElement, Plan>()
function matrix(x: number, y: number, k = 1) {
  return "matrix3d(" + k + ",0,0,0,0," + k + ",0,0,0,0,1,0," + x + "," + y + ",0,1)"
}
function plan(
  layer: HTMLElement,
  item: TextItem,
  value: string,
  e: Match,
  macros: Record<string, string>,
): Plan {
  const shell = document.createElement("span"),
    old = document.createElement("span")
  shell.className = "ly-type"
  old.className = "ly-old"
  old.setAttribute("aria-hidden", "true")
  old.inert = true
  Object.assign(shell.style, {
    visibility: "hidden",
    fontSize: (item.size ?? 32) + "px",
    fontWeight: String(item.weight ?? 400),
    letterSpacing: (item.tracking ?? 0) + "px",
    left: "0px",
    top: "0px",
  })
  const a = paintTerms(old, value, macros),
    b = paintTerms(shell, e.tex, macros, e.highlight)
  if (item.align === "left") Object.assign(old.style, { left: "0", transform: "translateY(-50%)" })
  if (item.align === "right")
    Object.assign(old.style, { left: "100%", transform: "translate(-100%,-50%)" })
  shell.append(old)
  layer.append(shell)
  // All layout reads happen together, in this preflight. Keep logical
  // coordinates relative to the formula, independent of the cinema camera.
  const root = layer.closest<HTMLElement>(".ly-frame") ?? layer
  const box = shell.getBoundingClientRect()
  const scale = root.getBoundingClientRect().width / root.offsetWidth || 1
  const rect = root.getBoundingClientRect()
  const glyph = (token: ReturnType<typeof terms>[number]) => {
    const range = document.createRange()
    range.selectNodeContents(token.node)
    const bounds = range.getBoundingClientRect()
    const at: XY = [
      (bounds.left + bounds.width / 2 - rect.left) / scale,
      (bounds.top + bounds.height / 2 - rect.top) / scale,
    ]
    const origin = at[0] - token.box.x + "px " + (at[1] - token.box.y) + "px"
    return { ...token, origin, at, width: bounds.width / scale }
  }
  const previous = terms(old, root).map(glyph),
    current = terms(shell, root)
      .filter((v) => !old.contains(v.node))
      .map(glyph)
  const offset: XY = [(box.left - rect.left) / scale, (box.top - rect.top) / scale]
  shell.remove()
  const byId = (v: typeof previous, tree: Tree) => {
    if (tree.tokens.length) return tree
    return { ...tree, tokens: v.map(({ id, key }) => ({ id, key, start: 0, end: 0, wrap: "" })) }
  }
  const source = byId(previous, a),
    dest = byId(current, b)
  const ids = pair(source, dest, e.substitutions),
    flights: Flight[] = []
  const stay = new Set<HTMLElement>()
  for (const [j, i] of ids.entries()) {
    const x = previous.find((v) => v.id === source.tokens[i]?.id),
      y = current.find((v) => v.id === dest.tokens[j]?.id)
    if (!x || !y || !x.width || !y.width) continue
    const node = y.node,
      trail: HTMLElement[] = []
    const dx = y.at[0] - x.at[0],
      dy = y.at[1] - x.at[1],
      em = item.size ?? 32
    const theta =
      e.pathArc ?? (Math.abs(dx) > em && Math.abs(dy) > em * 0.4 ? Math.sign(dx * dy) * 2.55 : 0.45)
    if (e.trail && Math.hypot(dx, dy) > em) {
      for (let k = 0; k < 5; k++) {
        const dot = document.createElement("i")
        dot.className = "ly-trail"
        dot.setAttribute("aria-hidden", "true")
        dot.style.left = y.at[0] - offset[0] + "px"
        dot.style.top = y.at[1] - offset[1] + "px"
        trail.push(dot)
        shell.append(dot)
      }
    }
    x.node.style.visibility = "hidden"
    node.style.transformOrigin = y.origin
    node.dataset.flip = x.id
    node.style.willChange = "transform, opacity"
    stay.add(node)
    const cross = x.node.textContent !== node.textContent ? x.node : undefined
    if (cross) {
      cross.style.visibility = ""
      cross.style.transformOrigin = x.origin
    }
    flights.push({ theta, node, start: x.at, end: y.at, ratio: x.width / y.width, cross, trail })
  }
  // Fade the maximal unmatched subtrees (fraction bars, delimiters, new
  // operators). Ancestors of matched terms must never hide their descendants.
  const fade: HTMLElement[] = [],
    grow: HTMLElement[] = []
  function collect(el: HTMLElement) {
    if (stay.has(el)) return
    if (!el.querySelector("[data-flip]")) {
      if (e.highlight?.length && (el.style.color || el.querySelector("[style*=color]"))) {
        el.style.transformOrigin = "center"
        grow.push(el)
      } else fade.push(el)
      return
    }
    for (const c of el.children) collect(c as HTMLElement)
  }
  const target = shell.firstElementChild as HTMLElement
  if (target && target !== old) collect(target)
  return {
    children: [...shell.childNodes],
    broken: shell.dataset.broken,
    update(f) {
      old.style.opacity = String(clamp(1 - 1.65 * f))
      for (const node of fade) node.style.opacity = String(clamp((f - 0.32) / 0.68))
      // Keep the new, colored proof term readable as it springs into place.
      for (const node of grow) node.style.transform = matrix(0, 0, clamp((f - 0.28) / 0.72))
      for (const { theta, node, start, end, ratio, cross, trail } of flights) {
        const location = (t: number) => arcMix(start, end, t, theta)
        const [x, y] = location(f),
          k = lerp(ratio, 1, f)
        node.style.transform = matrix(x - end[0], y - end[1], k)
        if (cross) {
          cross.style.transform = matrix(x - start[0], y - start[1], k / ratio)
          node.style.opacity = String(clamp(f * 1.8))
        }
        trail.forEach((dot, j) => {
          const [u, v] = location(clamp(f - (j + 1) * 0.023))
          dot.style.transform = matrix(u - end[0], v - end[1], 1 - j * 0.14)
          dot.style.opacity = String(0.55 * Math.sin(Math.PI * f) * (1 - j / 6))
        })
      }
    },
  }
}
function plans(layer: HTMLElement, item: TextItem) {
  let cache = caches.get(layer)
  if (!cache) caches.set(layer, (cache = new WeakMap()))
  let map = cache.get(item)
  if (!map) cache.set(item, (map = new Map()))
  return map
}
export function prepareTex(layer: HTMLElement, item: TextItem, macros: Record<string, string>) {
  let value = item.value
  for (const e of item.effects ?? [])
    if (e.kind === "match") {
      plans(layer, item).set(e, plan(layer, item, value, e, macros))
      value = e.tex
    }
}
export function animateTex(
  el: HTMLElement,
  item: TextItem,
  value: string,
  e: Match,
  f: number,
  macros: Record<string, string> = {},
) {
  return (root: HTMLElement) => {
    const layer = el.parentElement ?? root,
      map = plans(layer, item)
    let animation = map.get(e)
    if (!animation) map.set(e, (animation = plan(layer, item, value, e, macros)))
    if (mounted.get(el) !== animation || !el.dataset.transition) {
      el.classList.toggle("ly-error", !!animation.broken)
      if (animation.broken) el.dataset.broken = animation.broken
      else delete el.dataset.broken
      el.dataset.transition = JSON.stringify([value, e.tex])
      el.dataset.latex = copyTex(e.tex)
      el.setAttribute("role", "math")
      el.setAttribute("aria-label", el.dataset.latex)
      el.replaceChildren(...animation.children)
      mounted.set(el, animation)
    }
    animation.update(clamp(f))
  }
}
