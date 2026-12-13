import { smooth } from "../easing.js"
import { type XY, add, sub, mix, dist, cross, mod, clamp, seq } from "../math.js"
import {
  quadratic,
  coordinatePolynomial,
  derivative,
  evalPoly,
  roots,
  product,
  sum,
} from "../geometry/polynomial.js"
import {
  type Curve,
  type PathGeometry,
  type Cubic,
  ArcLengthLUT,
  measured,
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
type Knot = [s: number, x: number, y: number]
function outline(l: ArcLengthLUT, normalize: boolean) {
  // Positive scaling and translation only multiply the phase-dependent
  // cross term by a positive constant. Normalize to two unit-speed curves.
  const p: Knot[] = []
  const origin = normalize ? l.points[0] : ([0, 0] as XY)
  const scale = (normalize && l.length) || 1
  for (let i = 0; i < l.points.length; i++) {
    const s = l.knots[i] / (l.length || 1)
    if (i && p.at(-1)![0] === s) continue
    const [x, y] = sub(l.points[i], origin)
    p.push([s, x / scale, y / scale])
  }
  if (p.length === 1) p.push([1, p[0][1], p[0][2]])
  return p
}
function coord(p: Knot[], i: number, s: number, k: 1 | 2) {
  const a = p[i],
    b = p[i + 1]
  return a[k] + ((s - a[0]) / (b[0] - a[0])) * (b[k] - a[k])
}

// Merge the two sorted partitions in one pass. The difference (u,v)
// varies affinely over each common interval. Its squared norm integrates
// exactly. next is the shift until a B knot crosses the preceding A knot.
function energy(a: Knot[], b: Knot[], phase: number) {
  let i = 0,
    j = 0,
    offset = -phase,
    time = 0,
    value = 0,
    slope = 0,
    next = 1,
    curvature = 0
  while (b[j + 1][0] <= phase && j + 2 < b.length) j++
  // An open source contributes the boundary term -2 ΔA · B'(phase).
  for (const k of [1, 2] as const)
    curvature -= (2 * (a.at(-1)![k] - a[0][k]) * (b[j + 1][k] - b[j][k])) / (b[j + 1][0] - b[j][0])
  let x = coord(b, j, phase, 1),
    y = coord(b, j, phase, 2)
  let u = a[0][1] - x,
    v = a[0][2] - y
  while (time < 1) {
    const l = a[i + 1][0],
      r = b[j + 1][0] + offset,
      t = Math.min(l, r)
    const X = coord(b, j, t - offset, 1),
      Y = coord(b, j, t - offset, 2)
    const U = coord(a, i, t, 1) - X,
      V = coord(a, i, t, 2) - Y
    value += ((t - time) * (u * u + v * v + u * U + v * V + U * U + V * V)) / 3
    slope -= (u + U) * (X - x) + (v + V) * (Y - y)
    if (t > time)
      curvature += (2 * ((U - u + X - x) * (X - x) + (V - v + Y - y) * (Y - y))) / (t - time)
    x = X
    y = Y
    u = U
    v = V
    time = t
    if (r <= l) {
      next = Math.min(next, r - a[i][0])
      if (++j + 1 === b.length) {
        j = 0
        offset++
      }
    }
    if (l <= r) i++
  }
  return { phase, value, slope, next, curvature }
}

/** Minimize integrated squared displacement over the full cyclic phase. */
export function cyclicAlignment(from: XY[], to: XY[]) {
  return seam(from, to, true)
}
function seam(from: XY[], to: XY[], closed: boolean) {
  const A = new ArcLengthLUT(from, closed),
    B = new ArcLengthLUT(to, true)
  const a = outline(A, true),
    b = outline(B, true)
  const bound = 1 + dist(A.points[0], A.points.at(-1)!) / (A.length || 1)
  let visits = 0,
    best = energy(a, b, 0)
  const consider = (phase: number) => {
    if ((visits += a.length + b.length) > 64000000) throw RangeError("Alignment budget exceeded")
    const f = energy(a, b, phase)
    if (f.value < best.value) best = f
    return f
  }
  const solve = (p: typeof best, q: typeof best) => {
    // E'' = 2 ∫ A'(s)·B'(s+phase) ds - 2 ΔA·B'(phase). On unit-speed
    // curves |E''| <= 2(1 + |ΔA|), including a cut that slides over a
    // corner of B. A parabola below the secant bounds the whole interval.
    const h = q.phase - p.phase
    const sag = h * h * bound
    const r = clamp(0.5 + (p.value - q.value) / (2 * sag))
    const lower = (1 - r) * p.value + r * q.value - r * (1 - r) * sag
    if (lower >= best.value) return
    if (h <= p.next || sag <= 9e-16) {
      // Between knot events E is cubic. Solve its Hermite derivative.
      // At the width limit the maximum secant error is 2.25e-16.
      const d = (q.value - p.value) / h
      for (const t of quadratic(
        p.slope,
        6 * d - 4 * p.slope - 2 * q.slope,
        3 * (p.slope + q.slope - 2 * d),
      ))
        if (t > 0 && t < 1) consider(p.phase + t * h)
    } else {
      const m = consider(p.phase + h / 2)
      if (p.value < q.value) {
        solve(p, m)
        solve(m, q)
      } else {
        solve(m, q)
        solve(p, m)
      }
    }
  }
  if (A.length && B.length && best.value) {
    solve(best, { ...best, phase: 1 })
    // Recover the last bits at a minimum located right at a knot.
    if (best.curvature > 0) {
      const q = energy(a, b, mod(best.phase - best.slope / best.curvature, 1))
      if (Math.abs(q.slope) < Math.abs(best.slope) && q.value <= best.value + 4e-16) best = q
    }
  }
  return { shift: best.phase, cost: energy(outline(A, false), outline(B, false), best.phase).value }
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
function unsafe(a: XY[], b: XY[], closed: boolean) {
  const n = a.length - 1
  const orientation = (i: number, j: number, k: number) => {
    const x = sub(a[j], a[i]),
      y = sub(a[k], a[i])
    const dx = sub(sub(b[j], b[i]), x),
      dy = sub(sub(b[k], b[i]), y)
    const A = cross(dx, dy),
      B = cross(dx, y) + cross(x, dy),
      C = cross(x, y)
    return { eval: (t: number) => (A * t + B) * t + C, roots: quadratic(C, B, A) }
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
      if (v.b < u.t || v.t > u.b || Math.abs(j - i) === 1 || (closed && Math.abs(j - i) === n - 1))
        continue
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
  return quadratic(y0, y1 - y0 - A, A).some((t) => t > 0 && t < 1)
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
  const a = geometryOf(from, options.closed),
    b = geometryOf(to, options.closed)
  const tol = options.tolerance ?? 0.18
  if (!a.closed || b.closed) return plan(a, b, tol)
  // Keep the cut on the closed side even when running the operation backwards.
  const p = plan(b, a, tol)
  return { ...p, source: p.target, target: p.source, at: (t: number) => p.at(1 - t) }
}

function plan(a: PathGeometry, b: PathGeometry, tol: number) {
  const closed = !!(a.closed && b.closed)
  if (!(tol > 0 && Number.isFinite(tol))) throw RangeError("Invalid morph tolerance")
  let reversed = false
  if (b.closed) reversed = signedArea(a.points) * signedArea(b.points) < 0
  else {
    const p = a.points,
      q = b.points
    reversed =
      dist(p[0], q.at(-1)!) + dist(p.at(-1)!, q[0]) < dist(p[0], q[0]) + dist(p.at(-1)!, q.at(-1)!)
  }
  if (reversed) b = reverse(b)
  const A = new ArcLengthLUT(a),
    B = new ArcLengthLUT(b)
  const { shift, cost } = b.closed ? seam(a.points, b.points, closed) : { shift: 0, cost: 0 }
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
  const guard =
    b.closed && A.length > 0 && B.length > 0 && unsafe(polygon(source), polygon(target), closed)
  const pivot = mix(center(a.points), center(b.points), 0.5),
    collapsed = lineCubic(pivot, pivot)
  function at(t: number): PathGeometry {
    if (t <= 0) return a
    if (t >= 1) return b
    // If the minimum-travel correspondence folds, leave the pivot
    // with the same zero velocity and acceleration used to reach it.
    const radius = smooth(Math.abs(2 * t - 1))
    const cubics = source.map((x, i) =>
      guard ? mixCubic(collapsed, t < 0.5 ? x : target[i], radius) : mixCubic(x, target[i], t),
    )

    return { points: flattenCubics(cubics, tol), cubics, closed }
  }
  return { shift, cost, reversed, source, target, at, strategy: guard ? "collapse" : "direct" }
}

// A component should grow from the outline itself, even when the closest
// point is far from any vertex. Minimise squared distance on each original
// span. Its derivative is linear on a segment and at most quintic on a cubic.
function nearestPoint(from: PathGeometry[], center: XY) {
  let best = from[0].points[0]
  for (const g of from) {
    const { points, cubics } = measured(g)
    if (dist(points[0], center) < dist(best, center)) best = points[0]
    for (let i = 1; i < points.length; i++) {
      const c = (cubics?.[i - 1] ?? [points[i - 1], points[i]]).map((p) => sub(p, center))
      const x = coordinatePolynomial(c, 0),
        y = coordinatePolynomial(c, 1)
      for (const u of roots(derivative(sum(product(x, x), product(y, y))))) {
        const p = add(center, [evalPoly(x, u), evalPoly(y, u)])
        if (dist(p, center) < dist(best, center)) best = p
      }
      if (dist(points[i], center) < dist(best, center)) best = points[i]
    }
  }
  return best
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
      parts[i] = { points: [nearestPoint(from, center(q.points))], closed: q.closed }
    }
    return opticalMorph(parts[i], q)
  })
  return (t: number) => (t <= 0 ? from : t >= 1 ? to : plans.map((plan) => plan.at(t)))
}
