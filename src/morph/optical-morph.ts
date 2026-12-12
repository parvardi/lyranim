import { type XY, sub, dot, mix, dist, cross, mod, clamp, seq } from "../math.js"
import {
  type Curve,
  type PathGeometry,
  type Cubic,
  ArcLengthLUT,
  flattenCubics,
  lineCubic,
  subCubic,
  isCubicChain,
} from "../geometry/arc-length.js"

export type MorphInput = Curve | PathGeometry
export function geometryOf(input: MorphInput, closed?: boolean): PathGeometry {
  if (!Array.isArray(input)) return { ...input, closed: closed ?? input.closed }
  const points = isCubicChain(input) ? flattenCubics(input) : input
  return {
    points,
    cubics: isCubicChain(input) ? input : undefined,
    closed: closed ?? (points.length > 2 && dist(points[0], points.at(-1)!) < 1e-8),
  }
}
export function signedArea(points: XY[]) {
  let a = 0
  for (let i = 1; i + 1 < points.length; i++)
    a += cross(sub(points[i], points[0]), sub(points[i + 1], points[0]))
  return a / 2
}
function reverse(g: PathGeometry): PathGeometry {
  return {
    points: g.points.slice().reverse(),
    closed: g.closed,
    cubics: g.cubics
      ?.slice()
      .reverse()
      .map(([a, b, c, d]) => [d, c, b, a]),
  }
}
const fractions = (l: ArcLengthLUT) => l.knots.map((s) => s / (l.length || 1))
function merge(a: number[], b: number[], phase: number) {
  const cuts = [...a, ...b.map((k) => mod(k - phase, 1)), 0, 1].sort((x, y) => x - y)
  const out = [0]
  for (const t of cuts) if (t - out.at(-1)! > 1e-11 && t < 1 - 1e-11) out.push(t)
  out.push(1)
  return out
}
function roots(a: number, b: number, c: number) {
  if (Math.abs(a) < 1e-13) return b ? [-c / b] : []
  const d = b * b - 4 * a * c
  if (d < 0) return []
  const q = -0.5 * (b + (b < 0 ? -1 : 1) * Math.sqrt(d))
  return q ? [q / a, c / q] : [0]
}

/** The two linear splines between consecutive joint arc knots have affine
 * displacement. Integrating its square is exact there. The result is piecewise
 * cubic as a function of a continuous cyclic phase. */
export function cyclicAlignment(from: XY[], to: XY[]) {
  const a = new ArcLengthLUT(from, true),
    b = new ArcLengthLUT(to, true)
  const u = fractions(a),
    v = fractions(b)
  const energy = (phase: number) => {
    const knots = merge(u, v, phase)
    let e = 0,
      last = sub(a.pointAt(0), b.pointAt(mod(phase, 1)))
    for (let i = 1; i < knots.length; i++) {
      const t = knots[i],
        q = sub(a.pointAt(t), b.pointAt(mod(t + phase, 1)))
      e += ((t - knots[i - 1]) * (dot(last, last) + dot(q, last) + dot(q, q))) / 3
      last = q
    }
    return e
  }
  let shift = 0,
    cost = energy(0)
  const consider = (phase: number, y = energy(phase)) => {
    if (y < cost) {
      shift = mod(phase, 1)
      cost = y
    }
    return y
  }
  if (!a.length || !b.length || !cost) return { shift, cost }
  if (u.length * v.length <= 4096) {
    const cuts = [0, ...u.flatMap((x) => v.map((y) => mod(y - x, 1))), 1].sort((x, y) => x - y)
    let start = 0,
      y0 = cost
    for (const stop of cuts) {
      const h = (stop - start) / 3
      if (h < 1e-11) continue
      const y1 = energy(start + h),
        y2 = energy(stop - h),
        y3 = consider(stop)
      const q = (y3 - 3 * y2 + 3 * y1 - y0) / 6,
        r = (y2 - 2 * y1 + y0) / 2 - 3 * q
      for (const z of roots(3 * q, 2 * r, y1 - y0 - q - r))
        if (z > 0 && z < 3) consider(start + h * z)
      start = stop
      y0 = y3
    }
  } else {
    // For dense outlines shortlist minima with a uniform cyclic correlation,
    // then optimize the actual integral, not vertex-to-vertex distances.
    const n = 256,
      p = seq(n, (i) => a.pointAt(i / n)),
      q = seq(n, (i) => b.pointAt(i / n))
    const scores = seq(n, (i) =>
      p.reduce((e, x, j) => {
        const d = sub(x, q[(i + j) % n])
        return e + dot(d, d)
      }, 0),
    )
    const best = seq(n, (i) => i)
      .filter((i) => scores[i] <= scores[(i + n - 1) % n] && scores[i] <= scores[(i + 1) % n])
      .sort((i, j) => scores[i] - scores[j])
    for (const i of best.slice(0, 4)) {
      let l = (i - 1) / n,
        r = (i + 1) / n
      consider(i / n)
      for (let j = 0; j < 44 && cost > 1e-20; j++) {
        const x = (2 * l + r) / 3,
          y = (l + 2 * r) / 3
        if (consider(x) < consider(y)) r = y
        else l = x
      }
    }
  }
  return { shift, cost }
}

function piece(l: ArcLengthLUT, start: number, end: number): Cubic {
  if (!l.length) return lineCubic(l.points[0], l.points[0])
  const i = l.parameterAt((start + end) * 0.5 * l.length).index
  const parameter = (t: number) => {
    const p = l.parameterAt(clamp(t) * l.length)
    return p.index < i ? 0 : p.index > i ? 1 : p.u
  }
  const s = parameter(start),
    t = parameter(end)
  if (l.cubics) return subCubic(l.cubics[i], s, t)
  return lineCubic(mix(l.points[i], l.points[i + 1], s), mix(l.points[i], l.points[i + 1], t))
}
const mixCubic = (a: Cubic, b: Cubic, t: number) => a.map((p, i) => mix(p, b[i], t)) as Cubic
const flat = ([a, b, c, d]: Cubic) => Math.max(dist(b, mix(a, d, 1 / 3)), dist(c, mix(a, d, 2 / 3)))

/** A moving edge orientation is quadratic in time. A proper crossing can
 * only enter/leave at a root. Test every open interval of constant signs. */
function unsafe(a: XY[], b: XY[]) {
  const n = a.length - 1
  const orientation = (i: number, j: number, k: number) => {
    const x = sub(a[j], a[i]),
      y = sub(a[k], a[i])
    const dx = sub(sub(b[j], b[i]), x),
      dy = sub(sub(b[k], b[i]), y)
    const A = cross(dx, dy),
      B = cross(dx, y) + cross(x, dy),
      C = cross(x, y)
    return { eval: (t: number) => (A * t + B) * t + C, roots: roots(A, B, C) }
  }
  const bounds = seq(n, (i) => {
    const u = [a[i], a[i + 1], b[i], b[i + 1]]
    const x = u.map((p) => p[0]),
      y = u.map((p) => p[1])
    return { l: Math.min(...x), r: Math.max(...x), t: Math.min(...y), b: Math.max(...y), i }
  }).sort((p, q) => p.l - q.l)
  for (let s = 0; s < n; s++) {
    const u = bounds[s],
      i = u.i
    for (let k = s + 1; k < n && bounds[k].l <= u.r; k++) {
      const v = bounds[k],
        j = v.i
      if (v.b < u.t || v.t > u.b || Math.abs(j - i) === 1 || Math.abs(j - i) === n - 1) continue
      const o = [
        orientation(i, i + 1, j),
        orientation(i, i + 1, j + 1),
        orientation(j, j + 1, i),
        orientation(j, j + 1, i + 1),
      ]
      const cuts = [0, ...o.flatMap((p) => p.roots.filter((t) => t > 0 && t < 1)), 1].sort(
        (x, y) => x - y,
      )
      for (let f = 1; f < cuts.length; f++) {
        const t = (cuts[f - 1] + cuts[f]) / 2
        const signs = o.map((p) => p.eval(t))
        if (
          signs[0] * signs[1] < 0 &&
          signs[2] * signs[3] < 0 &&
          signs.every((x) => Math.abs(x) > 1e-10)
        )
          return true
      }
    }
  }
  const y0 = signedArea(a),
    ym = signedArea(a.map((p, i) => mix(p, b[i], 0.5))),
    y1 = signedArea(b)
  const A = 2 * (y0 - 2 * ym + y1)
  return roots(A, y1 - y0 - A, y0).some((t) => t > 0 && t < 1)
}
function center(p: XY[]): XY {
  let x = 0,
    y = 0
  for (const q of p) {
    x += q[0]
    y += q[1]
  }
  return [x / p.length, y / p.length]
}

export function opticalMorph(
  from: MorphInput,
  to: MorphInput,
  options: { closed?: boolean; tolerance?: number } = {},
) {
  const a = geometryOf(from, options.closed)
  let b = geometryOf(to, options.closed)
  const closed = !!(a.closed && b.closed),
    tol = options.tolerance ?? 0.18
  if (!(tol > 0 && Number.isFinite(tol))) throw RangeError("Invalid morph tolerance")
  let reversed = false
  if (closed) reversed = signedArea(a.points) * signedArea(b.points) < 0
  else if (!a.closed && !b.closed) {
    const p = a.points,
      q = b.points
    reversed =
      dist(p[0], q.at(-1)!) + dist(p.at(-1)!, q[0]) < dist(p[0], q[0]) + dist(p.at(-1)!, q.at(-1)!)
  }
  if (reversed) b = reverse(b)
  const A = new ArcLengthLUT(a),
    B = new ArcLengthLUT(b)
  const { shift, cost } = closed ? cyclicAlignment(a.points, b.points) : { shift: 0, cost: 0 }
  const knots = merge(fractions(A), fractions(B), shift)
  const source: Cubic[] = [],
    target: Cubic[] = []
  const visit = (l: number, r: number, depth: number) => {
    const phase = shift - Math.floor((l + r) / 2 + shift)
    const x = piece(A, l, r),
      y = piece(B, l + phase, r + phase)
    if ((flat(x) > tol || flat(y) > tol) && depth < 18) {
      const m = (l + r) / 2
      visit(l, m, depth + 1)
      visit(m, r, depth + 1)
    } else {
      if (source.length >= 200000) throw RangeError("Morph budget exceeded")
      source.push(x)
      target.push(y)
    }
  }
  for (let i = 1; i < knots.length; i++) visit(knots[i - 1], knots[i], 0)
  const polygon = (c: Cubic[]) => [...c.map((p) => p[0]), c.at(-1)![3]]
  const guard = closed && A.length > 0 && B.length > 0 && unsafe(polygon(source), polygon(target))
  const pivot = mix(center(a.points), center(b.points), 0.5),
    collapsed = lineCubic(pivot, pivot)
  function at(t: number): PathGeometry {
    if (t <= 0) return a
    if (t >= 1) return b
    // Collapse and grow when even the minimum-travel correspondence folds.
    const cubics = source.map((x, i) =>
      !guard
        ? mixCubic(x, target[i], t)
        : t < 0.5
          ? mixCubic(x, collapsed, 2 * t)
          : mixCubic(collapsed, target[i], 2 * t - 1),
    )
    return { points: flattenCubics(cubics, tol), cubics, closed }
  }
  return { shift, cost, reversed, source, target, at, strategy: guard ? "collapse" : "direct" }
}

/** Preserve existing component order. Open strokes split by destination length;
 * new closed components grow from the nearest source outline. */
export function morphComponents(from: PathGeometry[], to: PathGeometry[]) {
  if (!from.length || !to.length) throw RangeError("Missing morph component")
  if (from.length > to.length) {
    const plan = morphComponentsForward(to, from)
    return (t: number) => plan(1 - t)
  }
  return morphComponentsForward(from, to)
}
function morphComponentsForward(from: PathGeometry[], to: PathGeometry[]) {
  const parts = from.slice()
  if (from.length === 1 && to.length > 1 && !from[0].closed) {
    const line = new ArcLengthLUT(from[0]),
      lens = to.map((q) => new ArcLengthLUT(q).length || 1)
    const sum = lens.reduce((a, b) => a + b, 0)
    let start = 0
    for (let i = 0; i < to.length; i++) {
      const stop = start + lens[i] / sum,
        cuts = [start, ...fractions(line).filter((t) => t > start && t < stop), stop]
      const cubics = cuts.slice(1).map((t, j) => piece(line, cuts[j], t))
      parts[i] = { cubics, points: flattenCubics(cubics) }
      start = stop
    }
  }
  const plans = to.map((q, i) => {
    if (!parts[i]) {
      const c = center(q.points),
        p = from.flatMap((x) => x.points).reduce((a, b) => (dist(c, a) < dist(c, b) ? a : b))
      parts[i] = { points: [p], closed: q.closed }
    }
    return opticalMorph(parts[i], q)
  })
  return (t: number) => (t <= 0 ? from : t >= 1 ? to : plans.map((plan) => plan.at(t)))
}
