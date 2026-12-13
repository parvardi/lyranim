import { type XYZ, TAU, clamp, finite } from "../math.js"
import { add3, scale3, unit3, dot3, cross3 } from "../geometry/index.js"
import { path, type Path } from "../tape.js"
import type { Face } from "./index.js"
import {
  type VisibilitySpan,
  type View,
  type Observer,
  observer,
  origin,
  minus,
  at3,
  norm2,
  knots,
  appendSpan,
  curvedSpans,
  tol,
} from "./visibility.js"
import { type TorusOccluder, torusBlocker } from "./torus.js"
import { quadratic } from "../geometry/polynomial.js"
export { viewDirection, type VisibilitySpan } from "./visibility.js"
export { torusFlux, type TorusOccluder } from "./torus.js"

export type SphereOccluder = { kind: "sphere"; center?: XYZ; radius?: number }
export type PlaneOccluder = { kind: "plane"; point: XYZ; normal: XYZ }
export type Occluder = Face | PlaneOccluder | SphereOccluder | TorusOccluder
type Blocker = { hits: (a: XYZ, v: XYZ) => number[]; back: (p: XYZ) => boolean }

/** The eye sees an offset sphere through the cap n·(E−C) ≥ radius.
 * At an infinite viewing distance this becomes a great-circle equator. */
function sphereHorizon(stage: View, { center = origin, radius = 1 }: Partial<SphereOccluder>) {
  const { eye, direction } = observer(stage)
  finite(...center, radius)
  const axis = eye ? minus(eye, center) : direction
  const rim = eye ? radius / Math.hypot(...axis) : 0
  if (!(radius > 0 && rim < 1)) throw RangeError("Camera must be outside the sphere")
  return { axis: unit3(axis), rim, center, radius }
}
type Horizon = ReturnType<typeof sphereHorizon>
function onGreatCircle(stage: View, view: Horizon, a: XYZ, b: XYZ, full: boolean) {
  const { axis, rim, center, radius } = view
  const u = unit3(a),
    v = unit3(b),
    normal = cross3(u, v),
    sine = Math.hypot(...normal),
    cosine = dot3(u, v)
  if (sine < 1e-14) {
    if (cosine < 0 || full)
      throw RangeError("Choose two non-collinear directions to define a great circle")
    const p = stage.project(at3(center, u, radius)).p
    return [{ back: dot3(u, axis) < rim, from: 0, to: 1, points: [p, p] }]
  }
  const w = cross3(unit3(normal), u),
    angle = full ? TAU : Math.atan2(sine, cosine)
  return circleSpans(stage, view, u, w, angle)
}
function circleSpans(
  stage: View,
  { axis, rim, center, radius }: Horizon,
  u: XYZ,
  w: XYZ,
  angle: number,
  offset: XYZ = origin,
) {
  const A = dot3(axis, u),
    B = dot3(axis, w),
    length = Math.hypot(A, B),
    events: number[] = []
  const level = rim - dot3(axis, offset)
  if (length > 1e-14 && length >= Math.abs(level)) {
    const phase = Math.atan2(B, A),
      delta = Math.acos(clamp(level / length, -1, 1))
    for (const t of [phase + delta, phase - delta])
      for (const turn of [-TAU, 0, TAU]) events.push((t + turn) / angle)
  }
  const curve = (t: number) =>
    at3(
      at3(center, offset, radius),
      add3(scale3(u, Math.cos(t * angle)), scale3(w, Math.sin(t * angle))),
      radius,
    )
  return curvedSpans(
    stage,
    curve,
    events,
    (p) => dot3(minus(p, center), axis) < radius * (rim - 1e-14),
    Math.PI / (8 * angle),
  )
}
/** A constant angular distance from the axis, including latitude circles. */
export function sphericalCircleVisibility(
  stage: View,
  pole: XYZ,
  colatitude: number,
  sphere: Partial<SphereOccluder> = {},
) {
  if (!(colatitude > 0 && colatitude < Math.PI))
    throw RangeError("Expected colatitude between zero and π")
  const n = unit3(pole),
    u = scale3(unit3(cross3(n, Math.abs(n[0]) > 0.7 ? [0, 1, 0] : [1, 0, 0])), Math.sin(colatitude))
  return circleSpans(
    stage,
    sphereHorizon(stage, sphere),
    u,
    cross3(n, u),
    TAU,
    scale3(n, Math.cos(colatitude)),
  )
}
/** a and b are directions from the sphere's centre. `full` uses their
 * orientation for one full positive revolution starting at a. */
export function greatCircleVisibility(
  stage: View,
  a: XYZ,
  b: XYZ,
  options: Partial<SphereOccluder> & { full?: boolean } = {},
) {
  return onGreatCircle(stage, sphereHorizon(stage, options), a, b, !!options.full)
}
export function sphericalVisibility(
  stage: View,
  vertices: XYZ[],
  sphere: Partial<SphereOccluder> = {},
) {
  const view = sphereHorizon(stage, sphere),
    result: VisibilitySpan[] = []
  const n = vertices.length - 1
  if (!n) {
    const p = unit3(vertices[0])
    return [
      {
        from: 0,
        to: 1,
        back: dot3(p, view.axis) < view.rim,
        points: [stage.project(at3(view.center, p, view.radius)).p],
      },
    ]
  }
  for (let i = 0; i < n; i++)
    for (const s of onGreatCircle(stage, view, vertices[i], vertices[i + 1], false))
      appendSpan(result, (i + s.from) / n, (i + s.to) / n, s.back, s.points)
  return result
}

function ball(view: Observer, s: SphereOccluder): Blocker {
  const { center = origin, radius = 1 } = s
  finite(radius, ...center)
  const eye = view.eye && minus(view.eye, center),
    r2 = radius ** 2
  if (!(radius > 0) || (eye && norm2(eye) <= r2))
    throw RangeError("Invalid sphere or eye inside sphere")
  const d = eye ?? view.direction
  return {
    hits(a, v) {
      const p = minus(a, center)
      const u = cross3(p, d),
        w = cross3(v, d)
      const far = eye ? minus(p, eye) : view.direction
      // Entry/exit through the ball and tangencies to its projected limb.
      return [
        ...quadratic(norm2(p) - r2, 2 * dot3(p, v), norm2(v)),
        ...quadratic(
          norm2(u) - r2 * norm2(far),
          2 * (dot3(u, w) - (eye ? r2 * dot3(v, far) : 0)),
          norm2(w) - (eye ? r2 * norm2(v) : 0),
        ),
      ]
    },
    back(x) {
      const p = minus(x, center),
        z = eye ? minus(eye, p) : d
      if (Math.abs(norm2(p) - r2) < 32 * Number.EPSILON * r2)
        return dot3(p, z) < -1e-13 * radius * Math.hypot(...z)
      const k = clamp(-dot3(p, z) / norm2(z), 0, eye ? 1 : Infinity)
      return norm2(at3(p, z, k)) < r2 * (1 - tol)
    },
  }
}
function plane(
  view: Observer,
  a: XYZ,
  n: XYZ,
  edges: { a: XYZ; n: XYZ }[] = [],
): Blocker | undefined {
  const sign = Math.sign(dot3(n, view.eye ? minus(view.eye, a) : view.direction))
  if (!sign) return
  const face = scale3(n, sign)
  return {
    hits(p, v) {
      let l = 0,
        r = 1
      const half = (d: number, k: number) => {
        if (!k) return d >= 0
        if (k > 0) l = Math.max(l, -d / k)
        else r = Math.min(r, -d / k)
        return r > l
      }
      if (!half(dot3(face, minus(a, p)), -dot3(face, v))) return []
      for (const e of edges) if (!half(dot3(e.n, minus(p, e.a)), dot3(e.n, v))) return []
      return [l, r]
    },
    back(x) {
      return dot3(face, minus(a, x)) > tol && edges.every((e) => dot3(e.n, minus(x, e.a)) >= -tol)
    },
  }
}
function facet(view: Observer, a: XYZ, b: XYZ, c: XYZ) {
  const n = cross3(minus(b, a), minus(c, a)),
    l = Math.hypot(...n)
  if (!l) return
  const d = view.eye ? minus(view.eye, a) : view.direction
  if (Math.abs(dot3(n, d)) <= tol * l * Math.hypot(...d)) return
  // Perspective edge planes pass through the eye. Orthographic planes
  // contain the common parallel viewing direction.
  const vs = [a, b, c]
  const edges = vs.map((p, i) => {
    const q = vs[(i + 1) % 3],
      r = vs[(i + 2) % 3]
    const normal = unit3(cross3(minus(q, p), view.eye ? minus(view.eye, p) : view.direction))
    return { a: p, n: dot3(normal, minus(r, p)) > 0 ? normal : scale3(normal, -1) }
  })
  return plane(view, a, unit3(n), edges)
}
function prepare(view: Observer, shapes: Occluder[]) {
  const blocks: Blocker[] = []
  for (const s of shapes) {
    if ("vertices" in s) {
      const v = s.vertices
      for (let i = 2; i < v.length; i++) {
        const b = facet(view, v[0], v[i - 1], v[i])
        if (b) blocks.push(b)
      }
    } else if (s.kind === "plane") {
      const b = plane(view, s.point, unit3(s.normal))
      if (b) blocks.push(b)
    } else if (s.kind === "sphere") blocks.push(ball(view, s))
    else blocks.push(torusBlocker(view, s))
  }
  return blocks
}

/** Exact interval clipping for linear edges. Build once per camera pose,
 * then test many curves or wire edges. Faces are convex triangle fans. */
export function occlusion(stage: View, shapes: Occluder[]) {
  const blocks = prepare(observer(stage), shapes)
  const back = (p: XYZ) => blocks.some((b) => b.back(p))
  function split(points: XYZ[]) {
    const result: VisibilitySpan[] = [],
      n = points.length - 1
    if (!n) return [{ from: 0, to: 1, back: back(points[0]), points: [stage.project(points[0]).p] }]
    for (let i = 0; i < n; i++) {
      const a = points[i],
        v = minus(points[i + 1], a)
      const hits: number[] = [],
        active: Blocker[] = []
      for (const b of blocks) {
        const cuts = b.hits(a, v)
        if (cuts.length || b.back(a) || b.back(points[i + 1])) {
          active.push(b)
          hits.push(...cuts)
        }
      }
      const t = knots(hits)
      let first = stage.project(a).p
      for (let j = 1; j < t.length; j++) {
        const l = t[j - 1],
          r = t[j],
          last = stage.project(at3(a, v, r)).p
        const mid = at3(a, v, (l + r) / 2)
        appendSpan(
          result,
          (i + l) / n,
          (i + r) / n,
          active.some((b) => b.back(mid)),
          [first, last],
        )
        first = last
      }
    }
    return result
  }
  return { back, split }
}
export function hiddenLine(stage: View, points: XYZ[], shapes: Occluder[]) {
  return occlusion(stage, shapes).split(points)
}

export type StrokeStyle = Omit<Path, "kind" | "points" | "cubics">
export function visibilityPaths(
  spans: Pick<VisibilitySpan, "back" | "points">[],
  front: StrokeStyle = {},
  hidden: StrokeStyle = {},
) {
  return spans
    .filter((g) => g.points.length > 1)
    .sort((a, b) => +b.back - +a.back)
    .map(({ points, back }) =>
      path(points, {
        color: "cyan",
        ...front,
        ...(back ? { dash: "5 5", opacity: 0.38 * (front.opacity ?? 1), ...hidden } : {}),
      }),
    )
}

/** Split both sides of a convex polygon at a general plane. Vertices
 * on the plane belong to both cuts. Coplanar faces are returned once. */
export function splitAtPlane(faces: Face[], point: XYZ, normal: XYZ) {
  const n = unit3(normal),
    above: Face[] = [],
    below: Face[] = [],
    coplanar: Face[] = []
  for (const f of faces) {
    const vertices = f.vertices,
      d = vertices.map((p) => dot3(n, minus(p, point)))
    const top = d.some((x) => x > tol),
      bottom = d.some((x) => x < -tol)
    if (!top || !bottom) {
      ;(top ? above : bottom ? below : coplanar).push(f)
      continue
    }
    const a: XYZ[] = [],
      b: XYZ[] = []
    for (let i = 0; i < vertices.length; i++) {
      const j = (i + 1) % vertices.length
      if (d[i] >= -tol) a.push(vertices[i])
      if (d[i] <= tol) b.push(vertices[i])
      if (Math.min(d[i], d[j]) < -tol && Math.max(d[i], d[j]) > tol) {
        const q = at3(vertices[i], minus(vertices[j], vertices[i]), d[i] / (d[i] - d[j]))
        a.push(q)
        b.push(q)
      }
    }
    if (a.length >= 3) above.push({ ...f, vertices: a })
    if (b.length >= 3) below.push({ ...f, vertices: b })
  }
  return { above, below, coplanar }
}

/** Painter order for intersecting convex, planar faces. Each partition
 * physically cuts straddling polygons before ordering them. */
export function orderedFaces(stage: View, faces: Face[], budget = 50000) {
  const { direction, eye } = observer(stage)
  const result: Face[] = []
  const stack: { faces: Face[]; emit?: boolean }[] = [{ faces }]
  while (stack.length) {
    const { faces: list, emit } = stack.pop()!
    if (!list.length) continue
    if (emit || list.length === 1) {
      for (const f of list) result.push(f)
      continue
    }
    if ((budget -= list.length) < 0) throw RangeError("Facet partition budget exceeded")
    const index = list.length >> 1,
      vs = list[index].vertices,
      a = vs[0]
    let n = origin
    for (let i = 2; i < vs.length && norm2(n) === 0; i++)
      n = cross3(minus(vs[i - 1], a), minus(vs[i], a))
    if (!norm2(n)) {
      stack.push({ faces: list.filter((_, i) => i !== index) })
      continue
    }
    const { above, below, coplanar } = splitAtPlane(list, a, n)
    if (!coplanar.length) throw RangeError("Triangulate non-planar faces before partitioning")
    const front = dot3(n, eye ? minus(eye, a) : direction) > 0
    stack.push(
      { faces: front ? above : below },
      { faces: coplanar, emit: true },
      { faces: front ? below : above },
    )
  }
  return result
}
