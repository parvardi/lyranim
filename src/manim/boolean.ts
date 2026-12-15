import {
  type XY,
  sub,
  add,
  mix,
  scale,
  dist,
  perp,
  cross,
  dot,
  unit,
  angle,
  mod,
  TAU,
  count,
  finite,
} from "../math.js"
import { type Path, path } from "../tape.js"
import { signedArea } from "../morph/optical-morph.js"

export type Region = Path | XY[] | Path[]
export type BooleanStyle = Pick<Path, "width" | "color" | "fill" | "fillOpacity">

// A planar arrangement of the flattened contours. Split both operands at
// proper crossings and at the endpoints of collinear overlaps. A directed
// edge survives exactly when the Boolean predicate changes across it.
function edges(region: Region) {
  const parts = Array.isArray(region)
    ? !region.length || !Array.isArray(region[0])
      ? (region as Path[])
      : [path(region as XY[])]
    : [region]
  const hasStrokes = parts.some((p) => p.width !== 0)
  return parts
    .filter((p) => !hasStrokes || p.width !== 0)
    .flatMap(({ points: v }) => {
      if (v.length < 3) throw RangeError("Expected polygon")
      count(v.length, 2048)
      return v.flatMap((a, i) => {
        const b = v[(i + 1) % v.length]
        finite(...a)
        return dist(a, b) > 1e-8 ? [{ a, b, v: sub(b, a), cuts: [0, 1] }] : []
      })
    })
}

type Edges = ReturnType<typeof edges>
function inside([x, y]: XY, edges: Edges) {
  let hit = false
  for (const { a, b } of edges)
    if (a[1] > y !== b[1] > y && x < a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1])) hit = !hit
  return hit
}

function combine(
  op: (x: boolean, y: boolean) => boolean,
  left: Region,
  right: Region,
  style?: BooleanStyle,
): Path[] {
  const a = edges(left),
    b = edges(right)
  const all = [...a, ...b]
  if (!all.length) return []
  count(all.length, 2048)
  let budget = 12000000
  const cut = (p: Edges[number], t: number) => {
    if (t > 0 && t < 1) {
      if ((budget -= all.length) < 0) throw RangeError("Excessive intersections")
      p.cuts.push(t)
    }
  }
  for (const p of a)
    for (const q of b) {
      const d = sub(q.a, p.a),
        det = cross(p.v, q.v)
      if (Math.abs(det) > 1e-10) {
        const t = cross(d, q.v) / det,
          s = cross(d, p.v) / det
        if (t >= -1e-10 && t <= 1 + 1e-10 && s >= -1e-10 && s <= 1 + 1e-10) {
          cut(p, t)
          cut(q, s)
        }
      } else if (Math.abs(cross(d, p.v)) < 1e-10) {
        const project = (e: Edges[number], v: XY) => cut(e, dot(sub(v, e.a), e.v) / dot(e.v, e.v))
        project(p, q.a)
        project(p, q.b)
        project(q, p.a)
        project(q, p.b)
      }
    }
  const choose = (p: XY) => op(inside(p, a), inside(p, b))
  const key = ([x, y]: XY) => Math.round(1e7 * x) + "," + Math.round(1e7 * y)
  const vertices = new Map<string, XY>()
  const next = new Map<string, Map<string, XY>>()
  for (const p of all) {
    const cuts = p.cuts.sort((x, y) => x - y)
    const offset = scale(perp(unit(p.v)), 1e-7)
    for (let i = 1; i < cuts.length; i++) {
      let x = mix(p.a, p.b, cuts[i - 1]),
        y = mix(p.a, p.b, cuts[i])
      if (key(x) === key(y)) continue
      const m = mix(x, y, 0.5)
      const l = choose(add(m, offset))
      if (l === choose(sub(m, offset))) continue
      if (!l) [x, y] = [y, x]
      const id = key(x)
      vertices.set(id, x)
      if (!next.has(id)) next.set(id, new Map())
      next.get(id)!.set(key(y), y)
    }
  }
  // Trace faces with filled area on the left. At a shared vertex choose
  // the first outgoing half-edge clockwise from the reverse incoming ray.
  const rings: XY[][] = []
  while (next.size) {
    const [start, first] = next.entries().next().value!
    let id = start,
      p = first.values().next().value!
    const ring: XY[] = []
    do {
      const candidates = next.get(id)
      if (!candidates) throw RangeError("Open Boolean contour")
      if (ring.length) {
        const prev = ring.at(-1)!
        const rotation = (q: XY) =>
          mod(angle(sub(ring.at(-2) ?? vertices.get(start)!, prev)) - angle(sub(q, prev)), TAU)
        p = [...candidates.values()].reduce((a, b) => (rotation(a) < rotation(b) ? a : b))
      }
      ring.push(p)
      candidates.delete(key(p))
      if (!candidates.size) next.delete(id)
      id = key(p)
    } while (id !== start)
    if (ring.length >= 3) rings.push(ring)
  }
  const props = { ...style, closed: true }
  if (style?.fill && rings.some((r) => signedArea(r) < 0)) {
    // Opposite winding cuts a hole. Doubled bridges have zero signed
    // area and are never stroked. Keep visible outlines independent.
    const v = rings.flatMap((r) => [...r, r[0], rings[0][0]])
    return [
      path(v, { ...props, width: 0 }),
      ...(style.width === 0 ? [] : rings.map((r) => path(r, { ...props, fill: undefined }))),
    ]
  }
  return rings.map((r) => path(r, props))
}
export function Union(left: Region, right: Region, style?: BooleanStyle) {
  return combine((x, y) => x || y, left, right, style)
}
export function Intersection(left: Region, right: Region, style?: BooleanStyle) {
  return combine((x, y) => x && y, left, right, style)
}
export function Difference(left: Region, right: Region, style?: BooleanStyle) {
  return combine((x, y) => x && !y, left, right, style)
}
export function Exclusion(left: Region, right: Region, style?: BooleanStyle) {
  return combine((x, y) => x !== y, left, right, style)
}
