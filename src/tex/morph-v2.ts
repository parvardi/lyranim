import katex, { type KatexOptions } from "katex"
import { type XY, clamp, lerp, dist } from "../math.js"
import { smooth } from "../easing.js"
import { type Effect, type TextItem, arcMix } from "../tape.js"
import { checkedOptions, instrument, typeset, copyTex, terms } from "./typeset.js"

// KaTeX 0.19.1 exposes a syntax tree with source ranges. Only rewrite ranges
// in the original lexer, never offsets in expanded macro definitions.
type Node = {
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
  function visit(n: Node | Node[], argument = false): string {
    // KaTeX arrays give us real rows. Keep the row as a subtree so two
    // occurrences of a letter in different rows retain their neighbours.
    if (Array.isArray(n)) return visit({ type: "row", body: n })
    const { loc, type, family } = n
    if (!type) return ""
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
    const child = (v?: Node["body"], arg = false) => {
      // Retain empty positions. x_i and x^i have the same leaves.
      parts.push(!v ? "" : Array.isArray(v) ? v.map((x) => visit(x, arg)).join(",") : visit(v, arg))
    }
    child(n.base, type !== "supsub")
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
    const key = [type, n.font, n.name, n.label, n.text, ...parts].join("|")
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
  detour?: boolean
  grid?: XY
  right?: number
  lift: number
  clone: boolean
  width: number
  height: number
  node: HTMLElement
  start: XY
  end: XY
  ratio: number
  cross?: HTMLElement
  trail: HTMLElement[]
  moveMark: (x: number, y: number, k: number) => void
}
function offsetWeight(t: number) {
  return 1 - (1 - 2 * t) ** 4
}
function alongPath(a: Flight, t: number) {
  const p: XY = a.detour
    ? [
        lerp(a.start[0], a.end[0], a.clone ? lerp(smooth(t), t, 0.18) : smooth(t)),
        lerp(a.start[1], a.end[1], t),
      ]
    : arcMix(a.start, a.end, t, a.theta)
  // In a matrix exchange, open the cell gaps in both dimensions.
  if (a.grid) for (const k of [0, 1]) p[k] += (p[k] - a.grid[k]) * 0.44 * offsetWeight(t)
  p[1] += offsetWeight(t) * a.lift
  return p
}
function scaleAt(a: Flight, t: number) {
  return (
    lerp(a.ratio, 1, t) *
    (a.grid ? 1 - 0.36 * offsetWeight(t) : 1) *
    (a.clone ? smooth(clamp((t - 0.058) / 0.235)) : 1)
  )
}
/** Short moves claim their lanes first. At fixed time f the horizontal
 * positions are known. An overlap there excludes an interval of vertical
 * offsets. Merge these exclusions to find the shortest clear detour. */
function lanes(flights: Flight[], em: number) {
  if (flights.length > 48) return
  const scripts = new Map<Flight, Flight>()
  for (const a of flights) {
    const base = flights.find(
      (b) =>
        b.height > a.height * 1.2 &&
        a.start[0] > b.start[0] &&
        dist(b.start, a.start) < em &&
        [0, 1].every((k) => Math.abs(b.end[k] - b.start[k] - a.end[k] + a.start[k]) < 0.05),
    )
    if (base) scripts.set(a, base)
  }
  for (const [a, b] of scripts) {
    // Reserve the whole rigid script and base before moving its neighbours.
    b.height = Math.max(b.height, a.height + 2 * Math.abs(a.start[1] - b.start[1]))
    b.right = Math.max(b.right || 0, a.width / 2 + a.start[0] - b.start[0] - b.width / 2)
  }
  const ordered = flights
    .filter((a) => !scripts.has(a))
    .sort(
      (a, b) => Number(a.clone) - Number(b.clone) || dist(a.start, a.end) - dist(b.start, b.end),
    )
  const tracks: { at: XY; w: number; h: number }[][] = []
  for (const a of ordered) {
    a.detour = a.clone || (tracks.length > 0 && Math.abs(a.start[0] - a.end[0]) > 1.3 * em)
    const excluded: [number, number][] = []
    const path = []
    for (let i = 1; i < 128; i++) {
      const t = i / 128,
        u = offsetWeight(t),
        s = scaleAt(a, t)
      const at = alongPath(a, t),
        pad = ((a.right || 0) * s) / 2,
        w = (a.width * s) / 2 + pad,
        h = (a.height * s) / 2
      at[0] += pad
      path.push({ at, w, h })
      if (!s) continue
      for (const track of tracks) {
        const b = track[i - 1]
        if (!b.w || Math.abs(at[0] - b.at[0]) >= w + b.w + 0.45 * u) continue
        const y = b.at[1] - at[1],
          d = h + b.h + em * 0.05 * u
        excluded.push([(y - d) / u, (y + d) / u])
      }
    }
    let l = 0,
      r = 0
    // Walk down from zero in descending end order, then up in start order.
    for (const [a, b] of excluded.sort((p, q) => q[1] - p[1])) if (a < l && l < b) l = a
    for (const [a, b] of excluded.sort((p, q) => p[0] - q[0])) if (a < r && r < b) r = b
    const lift = -l < r * 0.92 ? l : r
    // Keep native kerning and glued scripts if their original boxes touch.
    if (Math.abs(lift) < 2.25 * em) a.lift = lift
    path.forEach(({ at }, i) => {
      const f = (i + 1) / 128
      at[1] += a.lift * offsetWeight(f)
    })
    tracks.push(path)
  }
  for (const [a, b] of scripts) {
    a.detour = b.detour
    a.lift = b.lift
    a.theta = b.theta
  }
}
// A term may include glue outside its ink. Keep the element center (link
// anchor) separate from the glyph center (origin of the animated matrix).
export type Mark = { id: string; x: number; y: number; h: number }
export type Metrics = { w: number; h: number; marks: Mark[] }
export function localMark(
  { id, box }: ReturnType<typeof terms>[number],
  x: number,
  y: number,
): Mark {
  return { id, x: box.x + box.w / 2 - x, y: box.y + box.h / 2 - y, h: box.h }
}
type Plan = {
  children: ChildNode[]
  broken?: string
  metrics: Metrics
  update: (f: number) => void
}
const caches = new WeakMap<HTMLElement, WeakMap<TextItem, Map<Match, Plan>>>()
const mounted = new WeakMap<HTMLElement, Plan>()
export function flightMetrics(el: HTMLElement) {
  if (el.dataset.transition) return mounted.get(el)?.metrics
}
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
    return { ...token, origin, at, width: bounds.width / scale, height: bounds.height / scale }
  }
  const previous = terms(old, root).map(glyph),
    current = terms(shell, root)
      .filter((v) => !old.contains(v.node))
      .map(glyph)
  const offset: XY = [(box.left - rect.left) / scale, (box.top - rect.top) / scale]
  const marks = [...current, ...previous].map((v) => localMark(v, ...offset))
  const metrics = { w: box.width / scale, h: box.height / scale, marks }
  shell.remove()
  const byId = (v: typeof previous, tree: Tree) => {
    if (tree.tokens.length) return tree
    return { ...tree, tokens: v.map(({ id, key }) => ({ id, key, start: 0, end: 0, wrap: "" })) }
  }
  const source = byId(previous, a),
    dest = byId(current, b)
  const ids = pair(source, dest, e.substitutions),
    flights: Flight[] = []
  const stay = new Set<HTMLElement>(),
    used = new Set<HTMLElement>()
  const em = item.size ?? 32
  for (const [j, i] of ids.entries()) {
    const x = previous.find((v) => v.id === source.tokens[i]?.id),
      y = current.find((v) => v.id === dest.tokens[j]?.id)
    if (!x || !y || !x.width || !y.width) continue
    const node = y.node,
      trail: HTMLElement[] = []
    const dx = y.at[0] - x.at[0],
      dy = y.at[1] - x.at[1]
    // A proof card has one reserved line for a goal. Hold unchanged
    // prefixes in place and replace the rewritten subtree in that line.
    if (e.highlight && (Math.hypot(dx, dy) > em * 0.25 || used.has(x.node))) continue
    const clone = used.has(x.node)
    used.add(x.node)
    const theta =
      e.pathArc ??
      (Math.abs(dx) > em && Math.abs(dy) > em * 0.4
        ? Math.sign(dx * dy) * 1.9
        : clone || Math.abs(dx) > 2 * em
          ? -Math.sign(dx) * 1.45
          : 0.45)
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
    const mark = marks[current.indexOf(y)]
    const cx = mark.x + offset[0] - y.at[0],
      cy = mark.y + offset[1] - y.at[1]
    flights.push({
      moveMark(x, y1, k) {
        mark.x = x - offset[0] + cx * k
        mark.y = y1 - offset[1] + cy * k
        mark.h = y.box.h * k
      },
      theta,
      node,
      start: x.at,
      end: y.at,
      ratio: x.width / y.width,
      cross,
      trail,
      clone,
      lift: 0,
      width: y.width,
      height: y.height,
    })
  }
  if (e.pathArc === undefined) {
    // Split a standalone matrix into individual cells for a permutation.
    const grid = (tree: Tree) =>
      tree.groups.some((g) => g.key.startsWith("array|") && g.indices.length === tree.tokens.length)
    if (
      grid(source) &&
      grid(dest) &&
      flights.every((a) => !a.clone) &&
      flights.length === current.length &&
      current.length === previous.length &&
      flights.some((a) => dist(a.start, a.end) > em / 2)
    ) {
      const center: XY = [offset[0] + metrics.w / 2, offset[1] + metrics.h / 2]
      for (const a of flights) {
        a.grid = center
        // A diagonal spanning more than one cell needs the outer arc.
        a.theta = dist(a.start, a.end) > 3 * em ? 3.7 : 1.4
      }
    } else lanes(flights, em)
  }
  const rules = [...old.querySelectorAll<HTMLElement>(".frac-line")].filter(
    (v) => !v.closest("[data-term]"),
  )
  const delimiters = [...old.querySelectorAll<HTMLElement>(".mopen,.mclose")].some((n) => {
    const token =
      n.closest<HTMLElement>("[data-term]") ?? n.querySelector<HTMLElement>("[data-term]")
    return n.textContent && (!token || !used.has(token))
  })
  const grid = flights[0]?.grid
  const hold = grid ? 0.1 : delimiters && !e.highlight?.length ? 0.075 : 0
  const finish = e.highlight?.length ? 0.4 : rules.length ? 0.54 : hold || 0.48
  const distance = Math.max(0, ...flights.map((v) => dist(v.start, v.end)))
  if (e.trail)
    for (const a of flights) {
      if (!a.cross && !a.clone && dist(a.start, a.end) < distance - 1e-3)
        for (const dot of a.trail.splice(0)) dot.remove()
    }
  // A new operator cannot be painted before the last travelling term
  // clears its slot. All dimensions here were captured in the preflight.
  let enter = e.highlight?.length ? 0.4 : 0.48
  if (!e.highlight && flights.length < 49 && current.length < 128) {
    for (const q of current)
      if (!stay.has(q.node))
        for (const a of flights) {
          for (let i = 127; i > 128 * enter; i--) {
            const t = i / 128
            const [x, y] = alongPath(a, t),
              s = scaleAt(a, t)
            if (
              2 * Math.abs(x - q.at[0]) < q.width + a.width * s &&
              2 * Math.abs(y - q.at[1]) < q.height + a.height * s
            ) {
              enter = Math.min(0.99, (i + 2) / 128)
              break
            }
          }
        }
  }
  // Fade the maximal unmatched subtrees (fraction bars, delimiters, new
  // operators). Ancestors of matched terms must never hide their descendants.
  const fade: HTMLElement[] = [],
    grow: HTMLElement[] = [],
    shrink: HTMLElement[] = [],
    retire: HTMLElement[] = []
  const solid = e.unmatched === "scale"
  function collect(el: HTMLElement, leaving = false) {
    if ((leaving ? used : stay).has(el)) return
    if (solid && el.dataset.term) {
      ;(leaving ? shrink : grow).push(el)
      return
    }
    if (!el.querySelector(solid ? "[data-term]" : "[data-flip]")) {
      if (leaving) retire.push(el)
      else if (e.highlight?.length && (el.style.color || el.querySelector("[style*=color]"))) {
        el.style.transformOrigin = "center"
        grow.push(el)
      } else fade.push(el)
      return
    }
    for (const c of el.children) collect(c as HTMLElement, leaving)
  }
  if (solid) {
    collect(old, true)
    for (const a of flights) if (a.cross) retire.push(a.cross)
  } else retire.push(old)
  const target = shell.firstElementChild as HTMLElement
  if (target && target !== old) collect(target)
  return {
    metrics,
    children: [...shell.childNodes],
    broken: shell.dataset.broken,
    update(f) {
      const departure = 1 - smooth(clamp(f / finish))
      for (const node of retire) node.style.opacity = String(departure)
      for (const node of shrink) node.style.transform = matrix(0, 0, departure)
      if (!e.highlight)
        for (const line of rules) line.style.transform = matrix(0, f * 0.72 * em, 1 - 0.85 * f)
      if (hold) {
        f = clamp((f - hold) / (1 - hold))
        // Join the initial pause with zero velocity and recover the requested rate.
        if (f < 0.15) f *= (f / 0.15) * (2 - f / 0.15)
      }
      // Delay matrix fences until every term has passed the outer arc.
      const arrival = grid
        ? smooth(clamp((f - 0.9) * 10))
        : smooth(clamp((f - enter) / Math.min(1 - enter, e.highlight ? 0.26 : 0.36)))
      if (grid) {
        f = clamp(f / 0.9)
        if (f > 0.85) {
          const d = 1 - f
          f = 1 - d * (d / 0.15) * (2 - d / 0.15)
        }
      }
      for (const node of fade) node.style.opacity = String(arrival)
      // Keep the new, colored proof term readable as it springs into place.
      for (const node of grow) node.style.transform = matrix(0, 0, arrival)
      for (const flight of flights) {
        const { node, start, end, ratio, cross, trail } = flight
        const [x, y] = alongPath(flight, f),
          k = scaleAt(flight, f)
        flight.moveMark(x, y, k)
        node.style.transform = matrix(x - end[0], y - end[1], k)
        if (cross) {
          cross.style.transform = matrix(x - start[0], y - start[1], k / ratio)
          node.style.opacity = String(clamp(f * 1.8))
        }
        trail.forEach((dot, j) => {
          const [u, v] = alongPath(flight, clamp(f - (j + 1) * 0.023))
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
