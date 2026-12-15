import {
  type XY,
  TAU,
  add,
  sub,
  scale,
  dist,
  dot,
  cross,
  norm,
  unit,
  angle,
  cis,
  mod,
  clamp,
} from "../math.js"
import { type Box, type Barrier, solve } from "../layout/index.js"
import {
  type Circle,
  type Line as LineType,
  Line,
  Circle as circle,
  circumcircle,
  circumcenter,
  centroid,
  orthocenter,
  incircle,
  ninePointCircle,
  invertPoint,
  invertCircle,
  lineIntersection,
  perpendicularFoot,
  radicalAxis,
} from "./index.js"

// Constructive olympiad geometry. Every helper works in any Cartesian
// frame, including y-down screen pixels. Angles are in radians.

/** Lemoine point: barycentric a² : b² : c², the isogonal conjugate of G. */
export function symmedianPoint(a: XY, b: XY, c: XY): XY {
  const [x, y, z] = [dist(b, c) ** 2, dist(c, a) ** 2, dist(a, b) ** 2]
  if (!cross(sub(b, a), sub(c, a))) throw RangeError("Collinear triangle")
  return scale(add(add(scale(a, x), scale(b, y)), scale(c, z)), 1 / (x + y + z))
}

/** Common point of the three radical axes. */
export function radicalCenter(p: Circle, q: Circle, r: Circle): XY {
  const hit = lineIntersection(radicalAxis(p, q), radicalAxis(q, r))
  if (!hit) throw RangeError("Collinear centres have no radical centre")
  return hit
}

/** Invert a point, circle or line in the circle k. */
export function circleInversion(x: XY | Circle | LineType, k: Circle): XY | Circle | LineType {
  if (Array.isArray(x)) return invertPoint(x as XY, k)
  if (x.kind === "circle") return invertCircle(x, k)
  // A line through the centre is fixed. Any other line maps to a circle
  // through the centre whose diameter ends at the inverse of the foot.
  const foot = perpendicularFoot(k.center, Line(x.a, x.b))
  const d = dist(foot, k.center)
  if (d <= 1e-12 * Math.max(k.radius, norm(x.a), norm(x.b))) return { ...x, kind: "line" }
  const far = invertPoint(foot, k)
  return circle(scale(add(k.center, far), 0.5), dist(k.center, far) / 2)
}

/** Vertices on a circle at the given angles (radians, counterclockwise in y-up frames). */
export const cyclicPolygon = (k: Circle, angles: number[]): XY[] =>
  angles.map((t) => add(k.center, cis(t, k.radius)))

export const projectToCircle = (p: XY, k: Circle): XY =>
  add(k.center, scale(norm(sub(p, k.center)) ? unit(sub(p, k.center)) : [1, 0], k.radius))

const signedArea = (v: XY[]) => v.reduce((s, p, i) => s + cross(p, v[(i + 1) % v.length]), 0) / 2

/**
 * Move one vertex while preserving an invariant.
 * - `cyclic`: the vertex moves along the circumcircle (of `k`, or of the
 *   other vertices, or of the triangle itself) and stays strictly between its
 *   neighbours, so the polygon keeps its cyclic order and orientation.
 * - `convex`: the move is rejected if the polygon would become degenerate,
 *   change orientation or lose convexity.
 * Returns a new array. Rejected moves return a copy of the input.
 */
export function dragVertex(
  vertices: XY[],
  index: number,
  to: XY,
  invariant: "cyclic" | "convex" = "convex",
  k?: Circle,
  gap = 0.02,
): XY[] {
  const n = vertices.length
  if (n < 3 || !(index >= 0 && index < n)) throw RangeError("Expected a polygon vertex")
  const out = vertices.map((p) => [...p] as XY)
  const s = Math.sign(signedArea(vertices))
  if (!s) throw RangeError("Degenerate polygon")
  if (invariant === "cyclic") {
    const others = vertices.filter((_, i) => i !== index)
    const ring =
      k ??
      (n > 3
        ? circumcircle(others[0], others[1], others[2])
        : circumcircle(...(vertices as [XY, XY, XY])))
    const o = ring.center
    const prev = angle(sub(vertices[(index + n - 1) % n], o)),
      next = angle(sub(vertices[(index + 1) % n], o))
    const span = mod(s * (next - prev), TAU)
    let u = mod(s * (angle(sub(to, o)) - prev), TAU)
    if (u > span) u = u - span < TAU - u ? span : 0
    out[index] = add(
      o,
      cis(
        prev + s * clamp(u, Math.min(gap, span / 2), Math.max(span - gap, span / 2)),
        ring.radius,
      ),
    )
    return out
  }
  out[index] = [...to]
  const scaleSq = Math.max(...vertices.map((p) => dist(p, vertices[0]))) ** 2
  for (let i = 0; i < n; i++) {
    const turn = cross(sub(out[i], out[(i + n - 1) % n]), sub(out[(i + 1) % n], out[i]))
    if (s * turn <= 1e-9 * scaleSq) return vertices.map((p) => [...p] as XY)
  }
  return out
}

export type OlympiadTriangle = {
  A: XY
  B: XY
  C: XY
  G: XY
  O: XY
  H: XY
  I: XY
  N: XY
  K: XY
  circumcircle: Circle
  incircle: Circle
  ninePointCircle: Circle
  /** Feet of the altitudes from A, B and C. */
  feet: [XY, XY, XY]
}
/** The classical centres of a triangle, recomputed on every drag. */
export function olympiadTriangle(A: XY, B: XY, C: XY): OlympiadTriangle {
  const nine = ninePointCircle(A, B, C)
  const inner = incircle(A, B, C)
  return {
    A,
    B,
    C,
    G: centroid(A, B, C),
    O: circumcenter(A, B, C),
    H: orthocenter(A, B, C),
    I: inner.center,
    N: nine.center,
    K: symmedianPoint(A, B, C),
    circumcircle: circumcircle(A, B, C),
    incircle: inner,
    ninePointCircle: nine,
    feet: [
      perpendicularFoot(A, Line(B, C)),
      perpendicularFoot(B, Line(C, A)),
      perpendicularFoot(C, Line(A, B)),
    ],
  }
}

/**
 * Place point labels with no overlap between labels, point markers and the
 * given ink. Each label prefers the direction away from the configuration's
 * centroid. Coordinates are screen pixels. Unplaceable labels keep their best
 * candidate, and `collisions` reports them.
 */
export function olympiadLabels(
  points: Record<string, XY>,
  ink: Barrier[] = [],
  { size = [20, 26] as XY, dot = 6, width = 960, height = 540 } = {},
): Record<string, Box> {
  const names = Object.keys(points)
  const mid = scale(
    names.reduce((s, k) => add(s, points[k]), [0, 0] as XY),
    1 / Math.max(1, names.length),
  )
  const markers: Barrier[] = names.map((k) => ({ a: points[k], b: points[k], radius: dot }))
  const boxes = solve(
    names.map((k) => {
      const away = sub(points[k], mid)
      return {
        anchor: points[k],
        w: size[0] * Math.max(1, k.length * 0.7),
        h: size[1],
        normal: norm(away) > 1e-9 ? unit(away) : ([0, -1] as XY),
        gap: dot + 4,
      }
    }),
    [...ink, ...markers],
    [],
    width,
    height,
  )
  return Object.fromEntries(names.map((k, i) => [k, boxes[i]]))
}

/** Power of a point with respect to a circle. Zero on the circle. */
export const power = (p: XY, k: Circle) => dot(sub(p, k.center), sub(p, k.center)) - k.radius ** 2

/** O and H determine the Euler line unless the triangle is equilateral. */
export function eulerLine(a: XY, b: XY, c: XY): LineType {
  const o = circumcenter(a, b, c),
    h = orthocenter(a, b, c)
  if (dist(o, h) <= 1e-12 * Math.max(dist(a, b), dist(b, c), dist(c, a)))
    throw RangeError("Indeterminate Euler line")
  return Line(o, h)
}
