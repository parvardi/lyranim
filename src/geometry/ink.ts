import { type XY, add, sub, mix, dist, unit, perp, scale, angle, arc } from "../math.js"
import { type PathGeometry, type Cubic, measured, flattenCubics, subCubic } from "./arc-length.js"
import { coordinatePolynomial, evalPoly, product, roots, sum } from "./polynomial.js"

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
      // A straight segment leaving the centre meets the rim at r/length.
      if (box.radius && c.length === 2 && !c[0][0] && !c[0][1]) return at(r / Math.hypot(...c[1]))
      const x = coordinatePolynomial(c, 0),
        y = coordinatePolynomial(c, 1)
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
/** The arrow apex is the last point. Keep the round shaft cap behind it. */
export function arrowShapes(points: XY[], width: number, tip: ArrowTip = "latex", both = false) {
  return arrowGeometry({ points }, width, tip, both).heads
}

/** Inset each shaft on a circle around its intended tip. Use the exact
 * exit on a cubic to orient the arrow, even during a partial reveal.
 * The round cap has radius ≤ 0.25L. At x = 0.70L the distance to either
 * edge is 0.70L sin(atan(0.43)) > 0.27L. Both caps fit inside the heads. */
export function arrowGeometry(
  g: PathGeometry,
  width: number,
  tip: ArrowTip = "latex",
  both = false,
) {
  const heads: { points: XY[]; filled: boolean }[] = []
  const pts = g.points
  const start = pts[0],
    end = g.closed ? start : pts.at(-1)!
  const fraction = 0.85 / ((both ? 2 : 1) + (tip === "twohead" || tip === "hook" ? 0.72 : 0))
  let length = Math.max(7 + width, 2 * width)
  // Bound the span of short and folded strokes by the furthest point
  // reached in each direction. Do not use a whole loop's perimeter.
  function fit(at: XY, first: boolean) {
    let span = 0
    for (let j = 0; j < pts.length && span < length; j++)
      span = Math.max(span, dist(at, pts[first ? j : pts.length - 1 - j]) * fraction)
    length = Math.min(length, span)
  }
  fit(end, false)
  if (both || tip === "hook") fit(start, true)
  width = Math.min(width, length / 2)
  const pad = (at: XY) => ({ at, w: 0, h: 0, radius: 0.7 * length })
  const shaft =
    length > 1e-9 ? dockPath(g, both ? pad(start) : undefined, pad(end), 0) : { points: [] }
  function head(reverse: boolean) {
    const b = reverse ? start : end
    const a = reverse
      ? both
        ? shaft.points[0]
        : shaft.points.find((p) => dist(p, b) > 1e-9)
      : shaft.points.at(-1)
    if (!a) return
    const v = scale(unit(sub(b, a)), length),
      w = scale(perp(v), 0.43)
    const triangle = (q: XY) => {
      const p = sub(q, v),
        shape = [add(p, w), q, sub(p, w)]
      if (tip === "stealth") shape.push(mix(p, q, 0.25))
      heads.push({ points: shape, filled: true })
    }
    if (!reverse || both) triangle(b)
    if (!reverse && tip === "twohead") triangle(sub(b, scale(v, 0.72)))
    if (reverse && tip === "mapsto") heads.push({ points: [add(b, w), sub(b, w)], filled: false })
    if (reverse && tip === "hook")
      heads.push({
        points: arc(add(b, w), 0.43 * length, angle(scale(w, -1)), -Math.PI, 12),
        filled: false,
      })
  }
  head(false)
  if (both || tip === "mapsto" || tip === "hook") head(true)
  return { width, shaft, heads }
}
export function bend(a: XY, b: XY, radians: number): Cubic {
  const u = perp(sub(b, a)),
    h = scale(u, (Math.tan(radians / 2) * 2) / 3)
  return [a, add(mix(a, b, 1 / 3), h), add(mix(a, b, 2 / 3), h), b]
}
