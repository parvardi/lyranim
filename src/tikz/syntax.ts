import { type XY, TAU, add, scale, sub, rotate, unit, finite, cis, cross } from "../math.js"
import { Line, perpendicularFoot, lineIntersection } from "../geometry/index.js"

const pairs: Record<string, string> = { "(": ")", "{": "}", "[": "]" }
/** Balanced scanner. Delimiters in a braced label or quoted cd option are data. */
function boundary(s: string, start: number, separator: string) {
  const close: string[] = []
  let quote = false
  for (let i = start; i < s.length; i++) {
    const c = s[i]
    if (!quote && !close.length && s.startsWith(separator, i)) return i
    if (c === "\\") {
      i++
      continue
    }
    if (c === '"' && !close.length) {
      quote = !quote
      continue
    }
    if (quote) continue
    if (c === close.at(-1)) {
      close.pop()
      continue
    }
    if ((pairs[c] && close.at(-1) !== "}") || c === "{") close.push(pairs[c])
    if (close.length > 128) throw Error("Excessive nesting")
  }
  if (quote || close.length) throw Error("Unbalanced TikZ group")
  return s.length
}
export function split(s: string, separator = ",") {
  const result: string[] = []
  let i = 0
  while (i <= s.length) {
    const j = boundary(s, i, separator)
    result.push(s.slice(i, j).trim())
    i = j + separator.length
  }
  return result
}
export class Cursor {
  i = 0
  constructor(public s: string) {}
  get rest() {
    return this.s.slice(this.i)
  }
  skip() {
    while (/\s/.test(this.s[this.i] ?? "")) this.i++
    return this
  }
  take(re: RegExp) {
    const m = this.skip().rest.match(re)
    if (!m || m.index !== 0) return ""
    this.i += m[0].length
    return m[0]
  }
  eat(word: string) {
    if (this.skip().rest.startsWith(word)) {
      this.i += word.length
      return true
    }
    return false
  }
  expect(word: string) {
    if (!this.eat(word)) throw Error("Expected " + word + " near " + this.rest.slice(0, 32))
  }
  group(left = "{") {
    this.expect(left)
    const right = pairs[left],
      j = boundary(this.s, this.i, right)
    if (j >= this.s.length) throw Error("Missing " + right)
    const val = this.s.slice(this.i, j)
    this.i = j + 1
    return val.trim()
  }
  options() {
    return this.skip().rest.startsWith("[") ? this.group("[") : ""
  }
  until(delimiter: string) {
    const j = boundary(this.s, this.i, delimiter)
    const val = this.s.slice(this.i, j)
    this.i = j
    this.expect(delimiter)
    return val
  }
}
export const unwrap = (s: string) =>
  s.startsWith("{") && s.endsWith("}") ? s.slice(1, -1).trim() : s
export type Vars = Record<string, number>
const rad = TAU / 360
const units: Vars = {
  cm: 1,
  mm: 0.1,
  in: 2.54,
  pt: 2.54 / 72.27,
  bp: 2.54 / 72,
  px: 2.54 / 96,
  r: 1 / rad,
}
const fns: Record<string, (x: number) => number> = {
  cos: (x) => Math.cos(x * rad),
  sin: (x) => Math.sin(x * rad),
  tan: (x) => Math.tan(x * rad),
  acos: (x) => Math.acos(x) / rad,
  asin: (x) => Math.asin(x) / rad,
  atan: (x) => Math.atan(x) / rad,
  abs: Math.abs,
  sqrt: Math.sqrt,
  ln: Math.log,
  log: Math.log10,
  exp: Math.exp,
  deg: (x) => x / rad,
  rad: (x) => x * rad,
  floor: Math.floor,
  ceil: Math.ceil,
  round: Math.round,
}
/** A bounded arithmetic grammar. No TeX expansion, JS evaluation or I/O. */
export function pgfMath(source: string, vars: Vars = {}) {
  if (!source || source.length > 4096) throw Error("Expected a finite expression")
  const s = new Cursor(source.replace(/[{}]/g, (c) => (c === "{" ? "(" : ")")))
  function expr(level = 0, depth = 0): number {
    if (depth > 64) throw Error("Expression nesting exceeded")
    let n: number
    const num = s.take(/^(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/i)
    if (num) n = Number(num)
    else if (s.eat("(")) {
      n = expr(0, depth + 1)
      s.expect(")")
    } else if (s.eat("-")) n = -expr(3, depth + 1)
    else if (s.eat("+")) n = expr(3, depth + 1)
    else {
      const key = s.take(/^\\?[a-zA-Z][\w]*/).replace(/^\\/, "")
      if (Object.hasOwn(vars, key)) n = vars[key]
      else if (key === "pi") n = Math.PI
      else if (key === "e") n = Math.E
      else if (Object.hasOwn(fns, key)) {
        s.expect("(")
        n = fns[key](expr(0, depth + 1))
        s.expect(")")
      } else throw Error("Unsupported PGF expression " + source)
    }
    const unit = s.take(/^(?:cm|pt|mm|in|bp|px|r)\b/)
    if (unit) n *= units[unit]
    for (;;) {
      const op = s.skip().rest[0],
        weight = op === "^" ? 3 : op === "*" || op === "/" ? 2 : op === "+" || op === "-" ? 1 : 0
      if (!weight || weight < level) return n
      s.i++
      const q = expr(weight + (op === "^" ? 0 : 1), depth + 1)
      n = op === "^" ? n ** q : op === "/" ? n / q : op === "*" ? n * q : op === "+" ? n + q : n - q
    }
  }
  const n = expr()
  if (s.skip().rest || !Number.isFinite(n)) throw Error("Invalid PGF expression " + source)
  return n
}
/** `o`, `x`, `y` map local coordinates to picture space. `b` holds the
 * xyz vectors X, Y, Z in local coordinates (TikZ x=, y=, z= keys). */
export type Transform = { o: XY; x: XY; y: XY; b?: readonly [XY, XY, XY] }
export const identity: Transform = { o: [0, 0], x: [1, 0], y: [0, 1] }
// TikZ's default z vector is (-3.85mm, -3.85mm).
const flat: readonly [XY, XY, XY] = [
  [1, 0],
  [0, 1],
  [-0.385, -0.385],
]
/** The xyz coordinate system: x X + y Y + z Z, in local coordinates. */
export function xyz(m: Transform, x: number, y: number, z = 0): XY {
  const [X, Y, Z] = m.b ?? flat
  return [X[0] * x + Y[0] * y + Z[0] * z, X[1] * x + Y[1] * y + Z[1] * z]
}
/** tikz-3dplot's display rotation (tikz-3dplot.sty, \tdplotcalctransformmainscreen)
 * and, for the rotated frame, the product with its z-y-z Euler matrix. */
export function tdplotBasis(vars: Vars, rotated = false): [XY, XY, XY] {
  const need = (k: string) => {
    if (!Object.hasOwn(vars, k))
      throw Error("Missing \\tdplotset" + (rotated ? "rotated" : "main") + "coords")
    return vars[k] * rad
  }
  const t = need("tdplotmaintheta"),
    f = need("tdplotmainphi")
  const main = [
    [Math.cos(f), Math.sin(f), 0],
    [-Math.cos(t) * Math.sin(f), Math.cos(t) * Math.cos(f), Math.sin(t)],
  ]
  let m = main
  if (rotated) {
    const [ca, sa] = [Math.cos(need("tdplotalpha")), Math.sin(need("tdplotalpha"))]
    const [cb, sb] = [Math.cos(need("tdplotbeta")), Math.sin(need("tdplotbeta"))]
    const [cg, sg] = [Math.cos(need("tdplotgamma")), Math.sin(need("tdplotgamma"))]
    const euler = [
      [ca * cb * cg - sa * sg, -ca * cb * sg - sa * cg, ca * sb],
      [sa * cb * cg + ca * sg, -sa * cb * sg + ca * cg, sa * sb],
      [-sb * cg, sb * sg, cb],
    ]
    m = main.map((row) =>
      [0, 1, 2].map((j) => row[0] * euler[0][j] + row[1] * euler[1][j] + row[2] * euler[2][j]),
    )
  }
  return [0, 1, 2].map((j) => [m[0][j], m[1][j]] as XY) as [XY, XY, XY]
}
export const vector = (m: Transform, [x, y]: XY) => add(scale(m.x, x), scale(m.y, y))
export const apply = (m: Transform, p: XY) => add(m.o, vector(m, p))
// TikZ records names in picture space. Calc, distances and orthogonal
// elbows use the axes of the current scope, including nonuniform scaling.
export function localPoint(m: Transform, point: XY): XY {
  const p = sub(point, m.o),
    d = cross(m.x, m.y)
  if (!d) throw Error("Singular TikZ transformation")
  return [cross(p, m.y) / d, cross(m.x, p) / d]
}
export const elbow = (m: Transform, a: XY, b: XY) =>
  apply(m, [localPoint(m, a)[0], localPoint(m, b)[1]])
export const degrees = (n: number) => n * rad
export function tikzCoordinate(
  expression: string,
  coords: Record<string, XY> = {},
  vars: Vars = {},
  m = identity,
): XY {
  const scalar = (x: string) => pgfMath(x, vars)
  function read(s: string, depth = 0): XY {
    if (depth > 32) throw Error("Coordinate nesting exceeded")
    s = s.trim()
    if (s.startsWith("(")) {
      const cur = new Cursor(s)
      const inner = cur.group("(")
      if (!cur.skip().rest) s = inner
    }
    const name = Object.hasOwn(coords, s) ? s : s.replace(/\.(?:center|north|south|west|east)$/, "")
    if (Object.hasOwn(coords, name)) return localPoint(m, coords[name])
    if (s.startsWith("$") && s.endsWith("$")) s = s.slice(1, -1).trim()
    // (barycentric cs:A=1,B=2,C=3) is the weighted mean of named points.
    const bary = /^barycentric\s+cs\s*:\s*([\s\S]+)$/.exec(s)
    if (bary) {
      let sum: XY = [0, 0],
        total = 0
      for (const part of split(bary[1])) {
        const eq = part.lastIndexOf("=")
        if (eq < 0) throw Error("Expected name=weight in " + s)
        const w = scalar(part.slice(eq + 1))
        sum = add(sum, scale(read(part.slice(0, eq), depth + 1), w))
        total += w
      }
      if (!total) throw Error("Barycentric weights sum to zero")
      return scale(sum, 1 / total)
    }
    // Line-line intersections: the 2.x "intersection of" form and the
    // intersection coordinate system.
    const cs = /^intersection\s+cs\s*:\s*([\s\S]+)$/.exec(s)
    const of = /^intersection\s+(?:\d+\s+)?of\s+([\s\S]+?)\s+and\s+([\s\S]+)$/.exec(s)
    if (cs || of) {
      const lines = cs
        ? ["first line", "second line"].map((k) => {
            const o = options(cs[1])
            if (!o.has(k)) throw Error("Expected " + k)
            return o.get(k)!
          })
        : [of![1], of![2]]
      const [l, k] = lines.map((spec) => {
        const ends = split(spec, "--")
        if (ends.length !== 2) throw Error("Expected a line A--B in " + spec)
        const [a, b] = ends.map((e) => read(e, depth + 1))
        return Line(a, b)
      })
      const hit = lineIntersection(l, k)
      if (!hit) throw Error("Parallel lines do not intersect")
      return hit
    }
    for (const k of ["|-", "-|"]) {
      const v = split(s, k)
      if (v.length === 2) {
        const a = read(v[0], depth + 1),
          b = read(v[1], depth + 1)
        return k === "|-" ? [a[0], b[1]] : [b[0], a[1]]
      }
    }
    const cart = split(s)
    if (cart.length === 2 || cart.length === 3) {
      const [x, y, z] = cart.map(scalar)
      return xyz(m, x, y, z)
    }
    const polar = split(s, ":")
    if (!s.includes("!") && polar.length === 2) {
      const p = cis(degrees(scalar(polar[0])), scalar(polar[1]))
      // A dimensionless radius is measured with the x and y vectors.
      return /[a-z]\s*$/i.test(polar[1]) ? p : xyz(m, p[0], p[1])
    }
    if (s.includes("!") || s.startsWith("(") || /\*\s*\(/.test(s)) {
      let value: XY = [0, 0]
      const c = new Cursor(s)
      while (c.skip().rest) {
        const sign = c.eat("-") ? -1 : (c.eat("+"), 1)
        const factor = c.take(/^[^()!]+?\*\s*(?=\()/)
        let p = read(c.group("("), depth + 1)
        while (c.eat("!")) {
          const modifier = c.until("!").trim()
          const turn = c.take(/^[^()!]+?:/),
            q = read(c.group("("), depth + 1)
          const d = rotate(sub(q, p), turn ? degrees(scalar(turn.slice(0, -1))) : 0)
          p = modifier.startsWith("(")
            ? perpendicularFoot(read(modifier, depth + 1), Line(p, add(p, d)))
            : add(p, scale(/(?:cm|mm|pt|bp|px|in)$/.test(modifier) ? unit(d) : d, scalar(modifier)))
        }
        value = add(value, scale(p, sign * (factor ? scalar(factor.trim().slice(0, -1)) : 1)))
        if (c.skip().rest && !/^[+-]/.test(c.rest)) throw Error("Unsupported calc expression " + s)
      }
      return value
    }
    throw Error("Unknown coordinate " + s)
  }
  const p = apply(m, read(expression))
  finite(...p)
  return p
}
export type Options = Map<string, string>
export function options(
  list: string,
  styles: Map<string, string> = new Map(),
  parent: Options = new Map(),
  depth = 0,
): Options {
  if (depth > 12) throw Error("Recursive TikZ style")
  let out = new Map(parent)
  for (const part of split(list)) {
    if (!part) continue
    // A quoted pic or tikz-cd label can itself contain an equality.
    const i = part.startsWith('"') ? -1 : part.indexOf("="),
      key = (i < 0 ? part : part.slice(0, i)).trim(),
      value = i < 0 ? "" : unwrap(part.slice(i + 1).trim())
    if (key.endsWith("/.style")) styles.set(key.slice(0, -7), value)
    else if (styles.has(key)) out = options(styles.get(key)!, styles, out, depth + 1)
    else out.set(key, value)
  }
  return out
}
export function transform(o: Options, m: Transform, coords: Record<string, XY>, vars: Vars) {
  let { x, y, o: origin, b } = m
  const n = (v: string) => pgfMath(v, vars)
  for (const [key, val] of o) {
    if (key === "scale" || key === "xscale") x = scale(x, n(val))
    if (key === "scale" || key === "yscale") y = scale(y, n(val))
    if (key === "xshift") origin = add(origin, scale(x, n(val)))
    if (key === "yshift") origin = add(origin, scale(y, n(val)))
    if (key === "shift") origin = tikzCoordinate(val, coords, vars, { x, y, o: origin, b })
    if (key === "tdplot_main_coords") b = tdplotBasis(vars)
    if (key === "tdplot_rotated_coords") {
      b = tdplotBasis(vars, true)
      if (Object.hasOwn(vars, "tdplotrotatedoriginx"))
        origin = [vars.tdplotrotatedoriginx, vars.tdplotrotatedoriginy]
    }
    if (key === "rotate") {
      const t = degrees(n(val)),
        mat = { x, y, o: origin }
      x = vector(mat, cis(t))
      y = vector(mat, cis(t + Math.PI / 2))
    }
  }
  return b ? { o: origin, x, y, b } : { o: origin, x, y }
}
