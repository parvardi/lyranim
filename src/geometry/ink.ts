import { type XY, add, sub, mix, dist, unit, perp, scale, angle, arc } from "../math.js"
import {
  type PathGeometry,
  type Cubic,
  ArcLengthLUT,
  flattenCubics,
  subCubic,
} from "./arc-length.js"

export type Dock = { at: XY; w: number; h: number; radius?: number }
export type ArrowTip = "stealth" | "latex" | "mapsto" | "hook" | "twohead"
export function dockPath(g: PathGeometry, from?: Dock, to?: Dock, pad = 7): PathGeometry {
  if (g.points.length < 2 || (!from && !to)) return g
  const lut = new ArcLengthLUT(g)
  if (!lut.length) return g
  function cut(box: Dock, reverse: boolean) {
    const inside = (t: number) => {
      const p = lut.pointAt(reverse ? 1 - t : t)
      return box.radius
        ? dist(p, box.at) < box.radius + pad
        : Math.abs(p[0] - box.at[0]) < box.w / 2 + pad &&
            Math.abs(p[1] - box.at[1]) < box.h / 2 + pad
    }
    if (!inside(0)) return 0
    let lo = 0,
      hi = Math.min(1, 1 / lut.length)
    while (hi < 1 && inside(hi)) {
      lo = hi
      hi = Math.min(1, hi * 1.25)
    }
    if (inside(hi)) return 1
    for (let i = 0; i < 30; i++) {
      const t = (lo + hi) / 2
      if (inside(t)) lo = t
      else hi = t
    }
    return hi
  }
  const start = from ? cut(from, false) : 0,
    end = to ? 1 - cut(to, true) : 1
  if (start >= end) throw RangeError("No space between arrow endpoints")
  const a = lut.parameterAt(start * lut.length),
    b = lut.parameterAt(end * lut.length)
  if (lut.cubics) {
    const cubics = lut.cubics
      .slice(a.index, b.index + 1)
      .map((c, i) => subCubic(c, i === 0 ? a.u : 0, i + a.index === b.index ? b.u : 1))
    return { points: flattenCubics(cubics), cubics }
  }
  return {
    points: [lut.pointAt(start), ...g.points.slice(a.index + 1, b.index + 1), lut.pointAt(end)],
  }
}
/** Use a full head-length tangent, independent of tessellation density. */
export function arrowShapes(points: XY[], width: number, tip: ArrowTip = "latex", both = false) {
  const shapes: { points: XY[]; filled: boolean }[] = []
  function head(reverse: boolean) {
    const b = points[reverse ? 0 : points.length - 1],
      length = 7 + width
    let a = b
    for (let j = 1; j < points.length && dist(a, b) < length / 0.85; j++)
      a = points[reverse ? j : points.length - 1 - j]
    if (!dist(a, b)) return
    const v = scale(unit(sub(b, a)), Math.min(length, dist(a, b) * 0.85))
    const w = scale(perp(v), 0.43),
      o = sub(b, v)
    const triangle = (q: XY) => {
      const p = sub(q, v),
        shape = [add(p, w), q, sub(p, w)]
      if (tip === "stealth") shape.push(mix(p, q, 0.25))
      shapes.push({ points: shape, filled: true })
    }
    if (!reverse || both) triangle(b)
    if (!reverse && tip === "twohead") triangle(mix(b, o, 0.72))
    if (reverse && tip === "mapsto") shapes.push({ points: [add(b, w), sub(b, w)], filled: false })
    if (reverse && tip === "hook")
      shapes.push({
        points: arc(add(b, w), dist(b, add(b, w)), angle(scale(w, -1)), -Math.PI, 12),
        filled: false,
      })
  }
  head(false)
  if (both || tip === "mapsto" || tip === "hook") head(true)
  return shapes
}
export function bend(a: XY, b: XY, radians: number): Cubic {
  const u = perp(sub(b, a)),
    h = scale(u, (Math.tan(radians / 2) * 2) / 3)
  return [a, add(mix(a, b, 1 / 3), h), add(mix(a, b, 2 / 3), h), b]
}
