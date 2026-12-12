import { type XY, add, sub, scale, dist, rotate, cross, dot, finite } from "../math.js"
import { lineCubic, type Cubic } from "./arc-length.js"

export type HobbyOptions = {
  tension?: number | (number | XY)[]
  curl?: number | XY
  cyclic?: boolean
  startAngle?: number
  endAngle?: number
}

function knots(input: XY[], loop: boolean) {
  const p = input.filter((v, i) => {
    finite(...v)
    return !i || dist(v, input[i - 1]) !== 0
  })
  if (loop && p.length > 1 && !dist(p[0], p.at(-1)!)) p.pop()
  if (p.length < (loop ? 3 : 2)) throw RangeError("Insufficient distinct knots")
  return p
}

// Thomas elimination. For a closed spline hold the final unknown aside,
// solve the open band for its affine dependence, then close the last row.
function band(a: number[], b: number[], c: number[], d: number[], loop: boolean) {
  const n = d.length - 1,
    m = loop ? n - 1 : n
  const e = d.map(() => 0)
  if (loop) {
    e[0] = -a[0]
    e[m] -= c[m]
  }
  for (let i = 1; i <= m; i++) {
    const q = a[i] / b[i - 1]
    b[i] -= q * c[i - 1]
    d[i] -= q * d[i - 1]
    e[i] -= q * e[i - 1]
  }
  for (let i = m; i >= 0; i--) {
    if (!b[i]) throw RangeError("Singular spline")
    d[i] = (d[i] - (i < m ? c[i] * d[i + 1] : 0)) / b[i]
    e[i] = (e[i] - (i < m ? c[i] * e[i + 1] : 0)) / b[i]
  }
  if (loop) {
    d[n] = (d[n] - a[n] * d[m] - c[n] * d[0]) / (b[n] + a[n] * e[m] + c[n] * e[0])
    for (let i = 0; i < n; i++) d[i] += e[i] * d[n]
  }
  return d
}

function velocity(a: number, b: number, tension: number) {
  const s = Math.sin(a),
    t = Math.sin(b),
    u = Math.cos(a),
    v = Math.cos(b)
  const h = (Math.sqrt(5) - 1) / 2
  return Math.min(
    4,
    (2 + Math.SQRT2 * (s - t / 16) * (t - s / 16) * (u - v)) /
      (3 * tension * (1 + h * u + (1 - h) * v)),
  )
}

/** Hobby's mock-curvature interpolation. Each tension pair is [departure,arrival]
 * on one edge. Curl is the ratio of endpoint to opposite mock curvature. */
export function hobbySpline(input: XY[], options: HobbyOptions = {}): Cubic[] {
  const { cyclic = false, tension = 1, curl = 1, startAngle, endAngle } = options
  const p = knots(input, cyclic),
    n = p.length
  const [first, last] = typeof curl === "number" ? [curl, curl] : curl
  finite(first, last, startAngle ?? 0, endAngle ?? 0)
  if (Math.min(first, last) < 0 || (cyclic && (startAngle != null || endAngle != null)))
    throw RangeError("Invalid end conditions")
  const edges = p.slice(0, cyclic ? n : n - 1).map((z, i) => {
    const t = typeof tension === "number" ? tension : tension[i]
    if (t == null) throw RangeError("Expected tension for every segment")
    const [a, b] = typeof t === "number" ? [t, t] : t
    finite(a, b)
    if (Math.min(a, b) < 0.75) throw RangeError("Tension must be at least 0.75")
    const end = p[(i + 1) % n],
      v = sub(end, z),
      d = dist(z, end)
    return {
      v,
      a,
      b,
      u: (a * a * (3 - 1 / b)) / d,
      w: (b * b) / (a * d),
      r: (a * a) / (b * d),
      x: (b * b * (3 - 1 / a)) / d,
    }
  })
  const turn = (a: XY, b: XY) => Math.atan2(cross(a, b), dot(a, b))
  const psi = p.map((_, i) =>
    !cyclic && (!i || i === n - 1) ? 0 : turn(edges[(i + n - 1) % n].v, edges[i].v),
  )
  const a: number[] = [],
    b: number[] = [],
    c: number[] = [],
    d: number[] = []
  for (let i = 0; i < n; i++) {
    const before = edges[(i + n - 1) % n],
      after = edges[i],
      next = psi[(i + 1) % n]
    if (!cyclic && !i) {
      a[i] = 0
      b[i] = after.u + first * after.w
      c[i] = after.r + first * after.x
      d[i] = -c[i] * next
      if (startAngle != null || (n === 2 && endAngle == null)) {
        b[i] = 1
        c[i] = 0
        d[i] = startAngle == null ? 0 : turn(after.v, [Math.cos(startAngle), Math.sin(startAngle)])
      }
    } else if (!cyclic && i === n - 1) {
      a[i] = before.w + last * before.u
      b[i] = before.x + last * before.r
      c[i] = d[i] = 0
      if (endAngle != null) {
        a[i] = 0
        b[i] = 1
        d[i] = turn(before.v, [Math.cos(endAngle), Math.sin(endAngle)])
      }
    } else {
      a[i] = before.w
      b[i] = before.x + after.u
      c[i] = after.r
      d[i] = -before.x * psi[i] - after.r * next
    }
  }
  const theta = band(a, b, c, d, cyclic)
  return edges.map(({ v, a, b }, i) => {
    const j = (i + 1) % n,
      u = theta[i],
      w = -psi[j] - theta[j]
    return [
      p[i],
      add(p[i], scale(rotate(v, u), velocity(u, w, a))),
      sub(p[j], scale(rotate(v, -w), velocity(w, u, b))),
      p[j],
    ]
  })
}

/** Nonuniform Catmull–Rom, centripetal by default. Alpha 0 and 1 give
 * uniform and chordal parameterizations. Endpoint tangents are one-sided. */
export function catmullRom(
  input: XY[],
  { alpha = 0.5, tension = 0, cyclic = false } = {},
): Cubic[] {
  if (!(alpha >= 0 && alpha <= 1 && tension >= 0 && tension <= 1))
    throw RangeError("Invalid spline controls")
  const p = knots(input, cyclic),
    n = p.length
  if (n === 2 && !tension) return [lineCubic(p[0], p[1])]
  const dt = (a: XY, b: XY) => dist(a, b) ** alpha
  const tangent = (i: number) => {
    const a = p[(i + n - 1) % n],
      b = p[i],
      c = p[(i + 1) % n],
      l = dt(a, b),
      r = dt(b, c)
    const u = scale(sub(b, a), 1 / l),
      v = scale(sub(c, b), 1 / r)
    return !cyclic && !i
      ? v
      : !cyclic && i === n - 1
        ? u
        : scale(add(scale(u, r), scale(v, l)), 1 / (l + r))
  }
  return p.slice(0, cyclic ? n : n - 1).map((a, i) => {
    const j = (i + 1) % n,
      b = p[j],
      s = (dt(a, b) * (1 - tension)) / 3
    return [a, add(a, scale(tangent(i), s)), sub(b, scale(tangent(j), s)), b]
  })
}
