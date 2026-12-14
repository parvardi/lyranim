import {
  type XY,
  type XYZ,
  TAU,
  EPS,
  add,
  sub,
  dot,
  cross,
  norm,
  dist,
  perp,
  unit,
  scale,
  mix,
  angle,
  arc,
  cis,
  mod,
  samples,
  seq,
  clamp,
  finite,
} from "../math.js"

export type Point = XY
export type Line = { kind: "line" | "segment" | "ray"; a: XY; b: XY }
export type Circle = { kind: "circle"; center: XY; radius: number }
export const Point = (x: number, y: number): Point => {
  finite(x, y)
  return [x, y]
}
export function Line(a: XY, b: XY): Line {
  if (!dist(a, b)) throw RangeError("Coincident points")
  return { kind: "line", a, b }
}
export const Ray = (a: XY, b: XY): Line => ({ ...Line(a, b), kind: "ray" })
export const Segment = (a: XY, b: XY): Line => ({ ...Line(a, b), kind: "segment" })
export function Circle(center: XY, radius: number): Circle {
  finite(...center, radius)
  if (radius <= 0) throw RangeError("Positive radius required")
  return { kind: "circle", center, radius }
}
export const Arc = arc
export const Polygon = (...vertices: XY[]) => [...vertices, vertices[0]]
export const midpoint = (a: XY, b: XY) => mix(a, b, 0.5)
export const parallelThrough = (p: XY, l: Line) => Line(p, add(p, sub(l.b, l.a)))
export function perpendicularFoot(p: XY, l: Line) {
  const v = sub(l.b, l.a)
  return add(l.a, scale(v, dot(sub(p, l.a), v) / dot(v, v)))
}
export function lineIntersection(l: Line, m: Line): XY | null {
  const v = sub(l.b, l.a),
    w = sub(m.b, m.a),
    d = cross(v, w)
  if (Math.abs(d) <= Number.EPSILON * norm(v) * norm(w) * 4) return null
  const u = sub(m.a, l.a),
    s = cross(u, w) / d,
    t = cross(u, v) / d
  const ok = (l: Line, t: number) =>
    l.kind === "line" || (t >= -EPS && (l.kind === "ray" || t <= 1 + EPS))
  return ok(l, s) && ok(m, t) ? add(l.a, scale(v, s)) : null
}
export function radicalAxis(a: Circle, b: Circle): Line {
  const v = sub(b.center, a.center),
    d = norm(v)
  if (!d) throw RangeError("Concentric circles")
  const p = add(a.center, scale(v, (1 + (a.radius ** 2 - b.radius ** 2) / (d * d)) / 2))
  return Line(p, add(p, perp(v)))
}
export function circleIntersections(a: Circle, b: Circle): XY[] {
  const d = dist(a.center, b.center)
  const e = 8 * Number.EPSILON * Math.max(d, a.radius, b.radius)
  if (!d || d > a.radius + b.radius + e || d < Math.abs(a.radius - b.radius) - e) return []
  const axis = radicalAxis(a, b),
    p = axis.a,
    h2 = a.radius ** 2 - dist(p, a.center) ** 2
  if (h2 <= 2 * e * a.radius) return [p]
  const v = scale(unit(sub(axis.b, p)), Math.sqrt(h2))
  return [add(p, v), sub(p, v)]
}
export function circumcenter(a: XY, b: XY, c: XY) {
  const u = sub(b, a),
    v = sub(c, a),
    det = 2 * cross(u, v)
  if (!det) throw RangeError("Collinear triangle")
  return add(a, scale(sub(scale(perp(u), dot(v, v)), scale(perp(v), dot(u, u))), 1 / det))
}
export const centroid = (a: XY, b: XY, c: XY) => scale(add(add(a, b), c), 1 / 3)
export function circumcircle(a: XY, b: XY, c: XY) {
  const o = circumcenter(a, b, c)
  return Circle(o, dist(o, a))
}
export const orthocenter = (a: XY, b: XY, c: XY) =>
  sub(add(add(a, b), c), scale(circumcenter(a, b, c), 2))
export function ninePointCircle(a: XY, b: XY, c: XY) {
  const { center, radius } = circumcircle(a, b, c)
  return Circle(midpoint(center, orthocenter(a, b, c)), radius / 2)
}
function contact(a: XY, b: XY, c: XY, sign: number) {
  const x = sign * dist(b, c),
    y = dist(a, c),
    z = dist(a, b),
    s = x + y + z
  return Circle(
    scale(add(add(scale(a, x), scale(b, y)), scale(c, z)), 1 / s),
    Math.abs(cross(sub(b, a), sub(c, a))) / s,
  )
}
export const incircle = (a: XY, b: XY, c: XY) => contact(a, b, c, 1)
export const incenter = (a: XY, b: XY, c: XY) => incircle(a, b, c).center
/** Excircle opposite the first argument. */
export const excircle = (a: XY, b: XY, c: XY) => contact(a, b, c, -1)
export function invertPoint(p: XY, k: Circle) {
  const v = sub(p, k.center)
  if (!norm(v)) throw RangeError("Inversion pole")
  return add(k.center, scale(v, k.radius ** 2 / dot(v, v)))
}
export function invertCircle(c: Circle, k: Circle): Circle | Line {
  const v = sub(c.center, k.center),
    d = dot(v, v) - c.radius ** 2
  if (Math.abs(d) < EPS * c.radius ** 2) {
    const p = add(k.center, scale(v, k.radius ** 2 / (2 * dot(v, v))))
    return Line(p, add(p, perp(v)))
  }
  const q = k.radius ** 2 / d
  return Circle(add(k.center, scale(v, q)), Math.abs(c.radius * q))
}
export function angleMarker(
  a: XY,
  o: XY,
  b: XY,
  r: number,
  style: "single" | "double" | "right" = "single",
) {
  const u = scale(unit(sub(a, o)), r),
    v = scale(unit(sub(b, o)), r)
  if (style === "right") return [[add(o, u), add(add(o, u), v), add(o, v)]]
  const sweep = Math.atan2(cross(u, v), dot(u, v))
  return seq(style === "double" ? 2 : 1, (i) => arc(o, r * (1 + i * 0.24), angle(u), sweep))
}
export function tickMarks(a: XY, b: XY, n = 1, len = 10) {
  const d = unit(sub(b, a)),
    v = scale(perp(d), len / 2)
  return seq(n, (i) => {
    const m = add(midpoint(a, b), scale(d, (i - (n - 1) / 2) * len * 0.45))
    return [sub(m, v), add(m, v)]
  })
}
export class TracedPath {
  points: XY[] = []
  constructor(
    public limit = 2048,
    public spacing = 0.001,
  ) {}
  push(p: XY) {
    finite(...p)
    if (!this.points.length || dist(this.points.at(-1)!, p) > this.spacing) this.points.push([...p])
    if (this.points.length > this.limit) this.points.shift()
    return this.points
  }
  reset() {
    this.points = []
  }
}
function through(a: XY, b: XY, o: XY, valid: (p: XY) => boolean, tolerance?: number) {
  const r = dist(a, o)
  if (tolerance !== undefined) {
    // The geodesic in the disk is the minor arc. Test a single chord
    // first to avoid trigonometry for the shortest sides near the rim.
    const q = sub(a, b)
    if (tolerance >= r || dot(q, q) <= 4 * tolerance * (2 * r - tolerance)) return [a, b]
  }
  const start = angle(sub(a, o)),
    delta = mod(angle(sub(b, o)) - start, TAU)
  const sweep = valid(add(o, cis(start + delta / 2, r))) ? delta : delta - TAU
  if (tolerance === undefined) return arc(o, r, start, sweep)
  // The sagitta of a span of angle h is 2r sin²(h/4). The sine
  // formulation stays accurate near a diameter (huge circle radius).
  const h = 4 * Math.asin(Math.sqrt(Math.min(1, tolerance / (2 * r))))
  const n = Math.max(1, Math.ceil(Math.abs(sweep) / h))
  if (n === 1) return [a, b]
  // Most edges of a tessellation are short. Keep the exact shared
  // endpoints and only evaluate trigonometric functions for interior knots.
  return seq(n + 1, (i) => (i === 0 ? a : i === n ? b : add(o, cis(start + sweep * (i / n), r))))
}
export function diskGeodesic(a: XY, b: XY, tolerance: number | undefined = undefined) {
  if (tolerance !== undefined && !(Number.isFinite(tolerance) && tolerance > 0))
    throw RangeError("Invalid chord tolerance")
  if (Math.max(norm(a), norm(b)) > 1 + EPS) throw RangeError("Outside unit disk")
  const d = 2 * cross(a, b)
  if (Math.abs(d) < EPS) return [a, b]
  // Solve 2a·o = 1+|a|² and 2b·o = 1+|b|² without allocating
  // temporary vectors per edge. Keep the same rounding at the disk rim.
  const u = 1 + dot(a, a),
    v = 1 + dot(b, b),
    s = 1 / d
  const o: XY = [(b[1] * u - a[1] * v) * s, (a[0] * v - b[0] * u) * s]
  return through(a, b, o, (p) => norm(p) <= 1, tolerance)
}
export const hyperbolicPolygon = (v: XY[]) =>
  v.flatMap((a, i) => diskGeodesic(a, v[(i + 1) % v.length]))
export function halfPlaneGeodesic(a: XY, b: XY) {
  if (Math.min(a[1], b[1]) < 0) throw RangeError("Below real axis")
  if (a[0] === b[0]) return [a, b]
  return through(a, b, [(dot(a, a) - dot(b, b)) / (2 * (a[0] - b[0])), 0], (p) => p[1] >= 0)
}
/** Real fractional-linear action with positive determinant on the upper half-plane. */
export function halfPlaneIsometry([x, y]: XY, [[a, b], [c, d]]: [XY, XY]): XY {
  finite(x, y, a, b, c, d)
  const det = a * d - b * c
  if (y <= 0 || det <= 0)
    throw RangeError("Upper half-plane isometries require y and determinant positive")
  const u = c * x + d,
    v = c * y,
    q = u * u + v * v
  return [((a * x + b) * u + a * y * v) / q, (det * y) / q]
}
export const halfPlanePolygon = (vertices: XY[]) =>
  vertices.flatMap((p, i) => halfPlaneGeodesic(p, vertices[(i + 1) % vertices.length]))
export function diskIsometry(z: XY, p: XY, theta = 0): XY {
  if (norm(p) >= 1) throw RangeError("Center must be inside disk")
  const u = sub(z, p),
    d: XY = [1 - dot(p, z), -cross(p, z)],
    [c, s] = cis(theta, 1 / dot(d, d)),
    x = dot(u, d),
    y = cross(d, u)
  return [c * x - s * y, s * x + c * y]
}
export const dot3 = (a: XYZ, b: XYZ) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const scale3 = ([x, y, z]: XYZ, s: number): XYZ => [x * s, y * s, z * s]
export const add3 = ([x, y, z]: XYZ, [a, b, c]: XYZ): XYZ => [x + a, y + b, z + c]
export const cross3 = ([x, y, z]: XYZ, [a, b, c]: XYZ): XYZ => [
  y * c - z * b,
  z * a - x * c,
  x * b - y * a,
]
export function unit3(p: XYZ) {
  const n = Math.hypot(...p)
  if (!n) throw RangeError("Zero direction")
  return scale3(p, 1 / n)
}
export function greatCircle(a: XYZ, b: XYZ, n = 80) {
  a = unit3(a)
  b = unit3(b)
  const d = Math.acos(clamp(dot3(a, b), -1, 1))
  if (Math.PI - d < EPS) throw RangeError("Antipodes have no unique minor arc")
  if (d < EPS) return [a, b]
  return samples(n, (t) =>
    scale3(add3(scale3(a, Math.sin((1 - t) * d)), scale3(b, Math.sin(t * d))), 1 / Math.sin(d)),
  )
}
export type SphericalTriangle = [XYZ, XYZ, XYZ]
export function polarDual([a, b, c]: SphericalTriangle): SphericalTriangle {
  const s = Math.sign(dot3(a, cross3(b, c)))
  if (!s) throw RangeError("Degenerate spherical triangle")
  return [cross3(b, c), cross3(c, a), cross3(a, b)].map((p) =>
    scale3(unit3(p), s),
  ) as SphericalTriangle
}
export function sphericalExcess(tri: SphericalTriangle) {
  const [a, b, c] = tri.map(unit3)
  return 2 * Math.atan2(Math.abs(dot3(a, cross3(b, c))), 1 + dot3(a, b) + dot3(b, c) + dot3(c, a))
}
export * from "./arc-length.js"
export * from "./hobby.js"
export { type Dock, type ArrowTip, dockPath, arrowShapes, bend } from "./ink.js"
export * from "./non-euclidean.js"
export * from "./svg-path.js"
export * from "./olympiad.js"
