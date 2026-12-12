import { type XY, add, sub, mix, dist, unit, perp, scale, angle, arc } from "../math.js"
import { type PathGeometry, type Cubic, measured, flattenCubics, subCubic } from "./arc-length.js"
import { evalPoly, product, roots, sum } from "./polynomial.js"

export type Dock = { at: XY; w: number; h: number; radius?: number }
export type ArrowTip = "stealth" | "latex" | "mapsto" | "hook" | "twohead"
export function dockPath(g: PathGeometry, from?: Dock, to?: Dock, pad = 7): PathGeometry {
  if (g.points.length < 2 || (!from && !to)) return g
  const { points, cubics } = g.closed ? measured(g) : g
  const n = cubics?.length ?? points.length - 1
  // Intersect the actual Bézier polynomial with the four box edges, or
  // its squared distance with the circular rim. Sampling by distance can
  // jump across a short excursion near a bend or a grazing contact.
  function cut(box: Dock | undefined, reverse: boolean) {
    const end = reverse ? { index: n - 1, u: 1 } : { index: 0, u: 0 }
    if (!box) return end
    const r = (box.radius ?? 0) + pad,
      w = box.w / 2 + pad,
      h = box.h / 2 + pad
    const inside = ([x, y]: XY) =>
      box.radius ? x * x + y * y <= r * r : Math.abs(x) <= w && Math.abs(y) <= h
    for (let j = 0; j < n; j++) {
      const index = reverse ? n - 1 - j : j
      const c = (cubics?.[index] ?? [points[index], points[index + 1]]).map((p) => sub(p, box.at))
      if (c.every(inside)) continue
      if (reverse) c.reverse()
      const at = (u: number) => ({ index, u: reverse ? 1 - u : u })
      if (!inside(c[0])) return at(0)
      const polynomial = (axis: number) => {
        const [a, b, d, e] = c.map((p) => p[axis])
        return cubics ? [a, 3 * (b - a), 3 * (d - 2 * b + a), e - 3 * d + 3 * b - a] : [a, b - a]
      }
      const x = polynomial(0),
        y = polynomial(1)
      const edges = box.radius
        ? [sum(product(x, x), product(y, y), [-r * r])]
        : [sum(x, [w]), sum(x, [-w]), sum(y, [h]), sum(y, [-h])]
      const times = [0, ...edges.flatMap((p) => roots(p)).sort((a, b) => a - b), 1]
      for (let i = 1; i < times.length; i++) {
        const t = (times[i - 1] + times[i]) / 2
        if (times[i] > times[i - 1] && !inside([evalPoly(x, t), evalPoly(y, t)]))
          return at(times[i - 1])
      }
    }
    return reverse ? { index: 0, u: 0 } : { index: n - 1, u: 1 }
  }
  const a = cut(from, false),
    b = cut(to, true)
  // The two endpoint pads can cover the entire stroke during a live drag.
  if (a.index + a.u >= b.index + b.u - 1e-13) return { points: [] }
  if (cubics) {
    const chain = cubics
      .slice(a.index, b.index + 1)
      .map((c, i) => subCubic(c, i === 0 ? a.u : 0, i + a.index === b.index ? b.u : 1))
    return { points: flattenCubics(chain), cubics: chain }
  }
  const position = ({ index, u }: typeof a) => mix(points[index], points[index + 1], u)
  return { points: [position(a), ...points.slice(a.index + 1, b.index + 1), position(b)] }
}
/** Use a full head-length tangent, independent of tessellation density. */
export function arrowShapes(points: XY[], width: number, tip: ArrowTip = "latex", both = false) {
  const shapes: { points: XY[]; filled: boolean }[] = []
  function head(reverse: boolean) {
    const b = points[reverse ? 0 : points.length - 1],
      length = 7 + width,
      fraction = 0.85 / ((both ? 2 : 1) + (tip === "twohead" || tip === "hook" ? 0.72 : 0))
    let a = b
    for (let j = 1; j < points.length && dist(a, b) < length / fraction; j++)
      a = points[reverse ? j : points.length - 1 - j]
    if (!dist(a, b)) return
    const v = scale(unit(sub(b, a)), Math.min(length, dist(a, b) * fraction))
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
