import { type XY, TAU, add, scale, sub, rotate, unit, finite, cis, cross } from "../math.js"
import { Line, perpendicularFoot } from "../geometry/index.js"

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
export type Transform = { o: XY; x: XY; y: XY }
export const identity: Transform = { o: [0, 0], x: [1, 0], y: [0, 1] }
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
    for (const k of ["|-", "-|"]) {
      const v = split(s, k)
      if (v.length === 2) {
        const a = read(v[0], depth + 1),
          b = read(v[1], depth + 1)
        return k === "|-" ? [a[0], b[1]] : [b[0], a[1]]
      }
    }
    const cart = split(s)
    if (cart.length === 2) return [scalar(cart[0]), scalar(cart[1])]
    const polar = split(s, ":")
    if (!s.includes("!") && polar.length === 2)
      return cis(degrees(scalar(polar[0])), scalar(polar[1]))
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
  let { x, y, o: origin } = m
  const n = (v: string) => pgfMath(v, vars)
  for (const [key, val] of o) {
    if (key === "scale" || key === "xscale") x = scale(x, n(val))
    if (key === "scale" || key === "yscale") y = scale(y, n(val))
    if (key === "xshift") origin = add(origin, scale(x, n(val)))
    if (key === "yshift") origin = add(origin, scale(y, n(val)))
    if (key === "shift") origin = tikzCoordinate(val, coords, vars, { x, y, o: origin })
    if (key === "rotate") {
      const t = degrees(n(val)),
        mat = { x, y, o: origin }
      x = vector(mat, cis(t))
      y = vector(mat, cis(t + Math.PI / 2))
    }
  }
  return { o: origin, x, y }
}
