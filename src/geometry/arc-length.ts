import { type XY, clamp, dist, finite, mix, round } from "../math.js"
import { quadratic } from "./polynomial.js"

export type Cubic = [XY, XY, XY, XY]
export type Curve = XY[] | Cubic[]
export type PathGeometry = { points: XY[]; cubics?: Cubic[]; closed?: boolean }
export const isCubicChain = (p: Curve): p is Cubic[] => Array.isArray(p[0]?.[0])
export const lineCubic = (a: XY, b: XY): Cubic => [a, mix(a, b, 1 / 3), mix(a, b, 2 / 3), b]
export function cubicAt([a, b, c, d]: Cubic, u: number): XY {
  const v = 1 - u
  return [
    v * v * (a[0] * v + 3 * b[0] * u) + u * u * (3 * c[0] * v + d[0] * u),
    v * v * (a[1] * v + 3 * b[1] * u) + u * u * (3 * c[1] * v + d[1] * u),
  ]
}
export function splitCubic([a, b, c, d]: Cubic, u = 0.5): [Cubic, Cubic] {
  const e = mix(a, b, u),
    f = mix(b, c, u),
    g = mix(c, d, u)
  const h = mix(e, f, u),
    i = mix(f, g, u),
    j = mix(h, i, u)
  return [
    [a, e, h, j],
    [j, i, g, d],
  ]
}
export function subCubic(c: Cubic, a: number, b: number): Cubic {
  if (!a && b === 1) return c
  const right = a ? splitCubic(c, a)[1] : c
  return b === 1 ? right : splitCubic(right, (b - a) / (1 - a))[0]
}
/** Adaptive de Casteljau tessellation for collision geometry and polyline consumers.
 * Both controls must be close to the finite chord, including at loops and reversals. */
export function flattenCubics(chain: Cubic[], tolerance = 0.12) {
  if (!(tolerance > 0 && Number.isFinite(tolerance))) throw RangeError("Invalid flatness")
  const out: XY[] = []
  const visit = (p: Cubic, depth: number) => {
    const [a, b, c, d] = p,
      x = d[0] - a[0],
      y = d[1] - a[1]
    const flat = (q: XY) => {
      const t = clamp(((q[0] - a[0]) * x + (q[1] - a[1]) * y) / (x * x + y * y || 1))
      return Math.hypot(q[0] - a[0] - x * t, q[1] - a[1] - y * t) <= tolerance
    }
    if (flat(b) && flat(c)) {
      if (out.length >= 200000) throw RangeError("Curve budget exceeded")
      out.push(d)
    } else {
      if (depth >= 24) throw RangeError("Unresolved cubic")
      const [l, r] = splitCubic(p)
      visit(l, depth + 1)
      visit(r, depth + 1)
    }
  }
  for (const p of chain) {
    if (!out.length) out.push(p[0])
    else if (dist(out.at(-1)!, p[0]) > 1e-7) throw RangeError("Use separate paths across breaks")
    visit(p, 0)
  }
  return out
}
export function cubicData(chain: Cubic[], closed = false, offset: XY = [0, 0]) {
  if (!chain.length) return ""
  const pt = (p: XY) => round(p[0] + offset[0]) + " " + round(p[1] + offset[1])
  return (
    "M" +
    pt(chain[0][0]) +
    chain.map(([, a, b, c]) => "C" + pt(a) + " " + pt(b) + " " + pt(c)).join("") +
    (closed ? "Z" : "")
  )
}

// Positive nodes and weights of the symmetric 12-point Gauss–Legendre rule.
const nodes = [
  0.1252334085114689, 0.3678314989981802, 0.5873179542866175, 0.7699026741943047,
  0.9041172563704749, 0.9815606342467192,
]
const weights = [
  0.2491470458134028, 0.2334925365383548, 0.2031674267230659, 0.1600783285433462,
  0.1069393259953184, 0.04717533638651183,
]
function speed([a, b, c, d]: Cubic, t: number) {
  const u = 1 - t
  return (
    3 *
    Math.hypot(
      (b[0] - a[0]) * u * u + 2 * (c[0] - b[0]) * u * t + (d[0] - c[0]) * t * t,
      (b[1] - a[1]) * u * u + 2 * (c[1] - b[1]) * u * t + (d[1] - c[1]) * t * t,
    )
  )
}
function integrate(c: Cubic, a: number, b: number) {
  const m = (a + b) / 2,
    h = (b - a) / 2
  let s = 0
  for (let i = 0; i < nodes.length; i++) {
    const d = h * nodes[i]
    s += weights[i] * (speed(c, m - d) + speed(c, m + d))
  }
  return h * s
}
// A turn close to an endpoint can fall outside all the quadrature nodes
// of a panel *and* its two halves. Partition at component turning points
// first so an entire reversal cannot go unsampled.
function panels(c: Cubic) {
  const cuts = [0, 1]
  for (let j = 0; j < 2; j++) {
    const a = c[1][j] - c[0][j],
      b = c[2][j] - c[1][j],
      d = c[3][j] - c[2][j]
    const u = b - a,
      v = d - b - u
    for (const t of [...quadratic(a, 2 * u, v), -u / v]) if (t > 0 && t < 1) cuts.push(t)
  }
  return cuts.sort((a, b) => a - b)
}

type Interval = { i: number; a: number; b: number; start: number; end: number }

/** Distance is in physical coordinates. Fractions passed to pointAt/draw are in [0,1]. */
export class ArcLengthLUT {
  readonly points: XY[]
  readonly cubics?: Cubic[]
  readonly length: number
  readonly knots = [0]
  private readonly cells: Interval[] = []
  constructor(input: Curve | PathGeometry, closed = false) {
    let curve: Curve
    if (Array.isArray(input)) curve = input
    else {
      curve = input.cubics ?? input.points
      closed = !!input.closed
    }
    if (!curve.length) throw RangeError("Empty path")
    let total = 0
    const push = (i: number, a: number, b: number, s: number) => {
      if (!Number.isFinite(s + total)) throw RangeError("Invalid length")
      if (total + s > total) this.cells.push({ i, a, b, start: total, end: (total += s) })
    }
    if (isCubicChain(curve)) {
      const chain = curve.slice()
      const end = chain.at(-1)![3],
        start = chain[0][0]
      if (closed && dist(start, end) > 0) chain.push(lineCubic(end, start))
      this.cubics = chain
      this.points = [start, ...chain.map((c) => c[3])]
      chain.forEach((c, i) => {
        for (const p of c) finite(...p)
        if (dist(c[0], this.points[i]) > 1e-7) throw RangeError("Discontinuous cubic chain")
        const visit = (a: number, b: number, whole: number, depth: number) => {
          const m = (a + b) / 2,
            l = integrate(c, a, m),
            r = integrate(c, m, b)
          if (!Number.isFinite(l + r)) throw RangeError("Invalid cubic")
          if (depth < 24 && Math.abs(l + r - whole) > 2e-12 * Math.max(1, l + r)) {
            visit(a, m, l, depth + 1)
            visit(m, b, r, depth + 1)
          } else {
            push(i, a, m, l)
            push(i, m, b, r)
          }
        }
        const cuts = panels(c)
        for (let j = 1; j < cuts.length; j++) {
          const a = cuts[j - 1],
            b = cuts[j]
          if (b > a) visit(a, b, integrate(c, a, b), 0)
        }
        this.knots.push(total)
      })
    } else {
      const pts = closed && dist(curve.at(-1)!, curve[0]) ? [...curve, curve[0]] : curve
      this.points = pts
      finite(...pts[0])
      for (let i = 1; i < pts.length; i++) {
        push(i - 1, 0, 1, dist(pts[i - 1], pts[i]))
        this.knots.push(total)
      }
    }
    this.length = total
  }
  /** Invert absolute arc length with bracketed Newton steps and bisection at cusps. */
  parameterAt(s: number) {
    finite(s)
    if (s <= 0 || !this.length) return { index: 0, u: 0 }
    if (s >= this.length) return { index: this.points.length - 2, u: 1 }
    let l = 0,
      r = this.cells.length - 1
    while (l < r) {
      const mid = (l + r) >>> 1
      if (this.cells[mid].end < s) l = mid + 1
      else r = mid
    }
    const { i, a, b, start, end } = this.cells[l],
      c = this.cubics?.[i]
    let lo = a,
      hi = b,
      u = a + (b - a) * ((s - start) / (end - start))
    if (c && s !== end)
      for (let j = 0; j < 42; j++) {
        const residual = integrate(c, a, u) - (s - start)
        if (Math.abs(residual) <= 1e-12 * Math.max(1, end - start)) break
        if (residual > 0) hi = u
        else lo = u
        const next = u - residual / speed(c, u)
        u = next > lo && next < hi ? next : (lo + hi) / 2
      }
    return { index: i, u: s === end ? b : u }
  }
  pointAt(fraction: number): XY {
    const { index: i, u } = this.parameterAt(clamp(fraction) * this.length)
    if (!this.length) return this.points[0]
    return this.cubics ? cubicAt(this.cubics[i], u) : mix(this.points[i], this.points[i + 1], u)
  }
  /** An exact cubic prefix, including a de Casteljau split at the moving tip. */
  prefix(fraction: number): Cubic[] {
    const { index: i, u } = this.parameterAt(clamp(fraction) * this.length)
    if (!this.length) return []
    const chain =
      this.cubics ?? this.points.slice(1, i + 2).map((p, j) => lineCubic(this.points[j], p))
    return [...chain.slice(0, i), splitCubic(chain[i], u)[0]]
  }
  draw(fraction: number, tolerance?: number): XY[] {
    if (!this.length || fraction <= 0) return [this.points[0]]
    if (this.cubics) return flattenCubics(this.prefix(fraction), tolerance)
    if (fraction >= 1) return this.points
    const { index: i, u } = this.parameterAt(fraction * this.length)
    return [...this.points.slice(0, i + 1), mix(this.points[i], this.points[i + 1], u)]
  }
}
/** Prefix at a fraction of total length. Reuse an ArcLengthLUT across frames. */
export function constantSpeedDraw(
  input: Curve | PathGeometry | ArcLengthLUT,
  fraction: number,
  tolerance?: number,
) {
  return (input instanceof ArcLengthLUT ? input : new ArcLengthLUT(input)).draw(fraction, tolerance)
}
// Immutable tape geometry is shared across forward playback and reverse seeking.
const cache = new WeakMap<Curve, ArcLengthLUT[]>()
export function measured(input: PathGeometry) {
  const key = input.cubics ?? input.points,
    index = Number(!!input.closed)
  let slots = cache.get(key)
  if (!slots) cache.set(key, (slots = []))
  return (slots[index] ??= new ArcLengthLUT(input))
}
/** Draw disjoint branches on a single length clock. No segment crosses a pole. */
export function drawBranches(curves: Curve[], fraction: number) {
  const parts = curves.filter((x) => x.length).map((p) => new ArcLengthLUT(p))
  let left = clamp(fraction) * parts.reduce((n, p) => n + p.length, 0)
  return parts.flatMap((p) => {
    const k = left / (p.length || 1)
    left -= p.length
    return k > 0 ? [p.draw(k)] : []
  })
}
