import { type XYZ, TAU, finite } from "../math.js"
import { dot3, scale3, unit3 } from "../geometry/index.js"
import {
  type View,
  type Observer,
  observer,
  origin,
  minus,
  curvedSpans,
  norm2,
} from "./visibility.js"
import {
  type Poly,
  sum,
  times,
  product as mul,
  quadratic,
  roots,
  derivative,
  evalPoly,
} from "../geometry/polynomial.js"

export type TorusOccluder = {
  kind: "torus"
  major: number
  minor: number
  axis?: XYZ
  center?: XYZ
}
function validate(R: number, r: number) {
  finite(R, r)
  if (!(R > r && r > 0)) throw RangeError("Expected a ring torus with R > r > 0")
}

/** Express (|p|²−R²−r²)² + 4 R² (z²−r²) along a family of rays
 * p = o(t) + h v(t). Each coefficient of h is a polynomial in t. */
function quartic(A: Poly, B: Poly, C: Poly, Z: Poly, W: Poly, F: number) {
  const g = sum(times(mul(A, C), 2), times(mul(W, W), F))
  const c = sum(mul(B, B), g)
  const d = sum(times(mul(A, B), 2), times(mul(Z, W), 2 * F))
  return { c, d, g }
}
function discriminant4([a, b, c, d, e]: Poly[]) {
  const i = sum(times(mul(a, e), 12), times(mul(b, d), -3), mul(c, c))
  const j = sum(
    times(mul(a, c, e), 72),
    times(mul(b, c, d), 9),
    times(mul(a, d, d), -27),
    times(mul(b, b, e), -27),
    times(mul(c, c, c), -2),
  )
  return sum(times(mul(i, i, i), 4), times(mul(j, j), -1))
}

/** Surface and silhouette intersections for a straight segment. The
 * discriminant includes complex tangencies too, so classify each interval
 * with the actual ray to the eye before merging adjacent pieces. */
export function torusBlocker(view: Observer, shape: TorusOccluder) {
  const { major: R, minor: r, center = origin } = shape
  validate(R, r)
  const axis = unit3(shape.axis ?? [0, 0, 1]),
    F = 4 * R * R,
    H = R * R + r * r
  const eye = view.eye && minus(view.eye, center)
  const A = (p: XYZ, v: XYZ) => [norm2(p) - H, 2 * dot3(p, v), norm2(v)]
  const Z = (p: XYZ, v: XYZ) => [dot3(p, axis), dot3(v, axis)]
  function hits(a: XYZ, v: XYZ) {
    const p = minus(a, center),
      x = A(p, v),
      z = Z(p, v)
    const e = sum(mul(x, x), times(mul(z, z), F), [-F * r * r])
    const dir = view.direction
    const b = eye
      ? times(sum([dot3(eye, p) - H, dot3(eye, v)], times(x, -1)), 2)
      : [2 * dot3(p, dir), 2 * dot3(v, dir)]
    const c = eye ? sum([norm2(eye) - H], times(b, -1), times(x, -1)) : [1]
    const w = eye ? sum([dot3(eye, axis)], times(z, -1)) : [dot3(dir, axis)]
    const ray = quartic(x, b, c, z, w, F)
    const silhouette = discriminant4([mul(c, c), times(mul(b, c), 2), ray.c, ray.d, e])
    return [...roots(e), ...roots(silhouette)]
  }
  function back(a: XYZ) {
    const p = minus(a, center),
      d = eye ? unit3(minus(eye, p)) : view.direction
    const limit = eye ? Math.hypot(...minus(eye, p)) : Math.hypot(...p) + R + r
    // Scale the ray to a unit interval for bounded root isolation.
    const v = scale3(d, limit),
      x = A(p, v),
      z = Z(p, v)
    const q = sum(mul(x, x), times(mul(z, z), F), [-F * r * r])
    // At a surface point just past grazing incidence the ray minimum is
    // second order in the angle. Its first derivative still has full precision.
    if (Math.abs(q[0]) < 64 * Number.EPSILON * R ** 4 && q[1] < -1e-12 * R ** 3 * limit) return true
    return [0, 1, ...roots(derivative(q))].some((s) => evalPoly(q, s) < -1e-10 * R ** 4)
  }
  return { hits, back }
}

/** cos(m angle), sin(m angle) as rational functions of a bounded local
 * half-angle variable. Bounded arcs keep high powers well conditioned. */
function trig(m: number, phase: number, h: number) {
  const n = 2 * Math.abs(m),
    cos: Poly = [],
    sin: Poly = []
  let coefficient = 1
  for (let i = 0; i <= n; i++) {
    const a = phase + (Math.sign(m) * i * Math.PI) / 2
    cos.push(coefficient * Math.cos(a))
    sin.push(coefficient * Math.sin(a))
    coefficient *= (h * (n - i)) / (i + 1)
  }
  const den: Poly = [1]
  for (let i = 0; i < n / 2; i++) den.push(0, (den.at(-1)! * h * h * (n / 2 - i)) / (i + 1))
  return { cos, sin, den }
}

/** Analytic visibility events for a (p,q) flux line ON the torus. Deflate
 * the known root at the surface. Visibility can only change when the
 * remaining cubic has a double root or a root crosses the origin. */
export function torusFlux(stage: View, R = 1, r = 0.4, p = 2, q = 5, phase = 0) {
  validate(R, r)
  finite(p, q, phase)
  const order = Math.abs(p) + Math.abs(q)
  if (!Number.isInteger(p) || !Number.isInteger(q) || !order || order > 64)
    throw RangeError("Use integer windings with 1 ≤ |p| + |q| ≤ 64")
  const { direction, eye } = observer(stage),
    view = eye ?? direction
  if (eye && stage.camera.focal <= R + r)
    throw RangeError("Eye must be outside the bounding sphere")
  const F = 4 * R * R,
    H = R * R + r * r,
    T = 2 * R * r
  const curve = (u: number): XYZ => {
    const a = TAU * u * p,
      b = TAU * u * q + phase,
      m = R + r * Math.cos(b)
    return [m * Math.cos(a), m * Math.sin(a), r * Math.sin(b)]
  }
  function back(x: XYZ) {
    const v = eye ? minus(eye, x) : direction
    const A = norm2(x) - H,
      B = 2 * dot3(x, v),
      C = norm2(v)
    const a = C * C,
      b = 2 * B * C,
      c = B * B + 2 * A * C + F * v[2] ** 2,
      d = 2 * A * B + 2 * F * x[2] * v[2]
    if (d < 0) return true
    return quadratic(c, 2 * b, 3 * a).some(
      (h) => h > 0 && (!eye || h < 1) && ((a * h + b) * h + c) * h + d < -1e-11 * R ** 3,
    )
  }
  const n = Math.max(8, order * 2),
    h = Math.tan(Math.PI / (2 * n)),
    events: number[] = []
  for (let i = 0; i < n; i++) {
    const u = (i + 0.5) / n,
      U = trig(p, TAU * p * u, h),
      V = trig(q, TAU * q * u + phase, h)
    const den = mul(U.den, V.den)
    const rho = sum(times(V.den, R), times(V.cos, r))
    const x = mul(rho, U.cos),
      y = mul(rho, U.sin),
      z = times(mul(U.den, V.sin), r)
    const A = times(mul(U.den, V.cos), T)
    const pos = sum(A, times(den, H))
    const D = sum(times(x, view[0]), times(y, view[1]), times(z, view[2]))
    const B = times(eye ? sum(D, times(pos, -1)) : D, 2)
    const C = eye ? sum(times(den, norm2(eye)), times(D, -2), pos) : den
    const W = sum(times(den, view[2]), eye ? times(z, -1) : [0])
    const { c, d, g } = quartic(A, B, C, z, W, F)
    // C is the squared ray length times the positive local denominator.
    // With h = s/C the deflated cubic becomes s³ + 2Bs² + cs + Cd.
    // Dividing its original discriminant by C² keeps every real event.
    // Use g = c − B² directly to avoid cancellation near a silhouette.
    const cd = mul(C, d)
    const disc = sum(
      times(mul(g, c, c), -4),
      mul(cd, sum(times(mul(B, sum(c, times(g, 8))), 4), times(cd, -27))),
    )
    for (const x of [...roots(d, -1, 1), ...roots(disc, -1, 1)])
      events.push(u + (2 * Math.atan(h * x)) / TAU)
    events.push(i / n)
  }
  return curvedSpans(stage, curve, events, back, 1 / (order * 12))
}
