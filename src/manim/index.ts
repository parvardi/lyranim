import { type XY, add, sub, perp, scale, unit, dist, count, finite, dot } from "../math.js"
import { type Color, type Primitive, type Timing, path, tex, text } from "../tape.js"

export * from "./boolean.js"
export {
  type Animation,
  type Draw,
  type RedrawOptions,
  type Update,
  ValueTracker,
  alwaysRedraw,
  always_redraw,
  addUpdater,
  add_updater,
  MovingCameraScene,
  ZoomedScene,
  LinearTransformationScene,
} from "../author.js"

type Display = { at?: XY; size?: number; color?: Color }
export type DecimalOptions = Display & { places?: number }
export function DecimalNumber(value: number, options?: DecimalOptions) {
  const { places = 2, at = [480, 270], size = 28, color = "ink" } = options ?? {}
  finite(value)
  count(places + 1, 21)
  if (Math.abs(value) >= 1e21) throw RangeError("Decimal out of range")
  return tex(value.toFixed(places), at, { size, color })
}

export type BraceOptions = {
  buff?: number
  depth?: number
  direction?: XY
  color?: Color
  width?: number
}
/** An oblique brace. A direction, if supplied, chooses the side. */
export function BraceBetweenPoints(a: XY, b: XY, options?: BraceOptions) {
  const { buff = 10, depth = 14, direction, color = "ink", width = 2.5 } = options ?? {}
  const u = unit(sub(b, a)),
    v = perp(u),
    l = dist(a, b),
    r = Math.min(l / 5, depth / 2)
  const sign = direction && dot(v, direction) < 0 ? -1 : 1
  const p = (x: number, y: number) => add(a, add(scale(u, x), scale(v, sign * (buff + depth * y))))
  return path(
    [p(0, 0), p(r, 0.5), p(l / 2 - r, 0.5), p(l / 2, 1), p(l / 2 + r, 0.5), p(l - r, 0.5), p(l, 0)],
    { color, width },
  )
}

export type BarOptions = {
  at?: XY
  width?: number
  height?: number
  names?: string[]
  colors?: Color[]
  range?: XY
}
/** Signed bars share a zero baseline. The range includes zero. */
export function BarChart(values: number[], options?: BarOptions) {
  const {
    at: [x, y] = [480, 250],
    width = 600,
    height = 300,
    names,
    colors = ["cyan", "amber", "violet"],
    range,
  } = options ?? {}
  const n = count(values.length, 256)
  const min = Math.min(...values, 0),
    max = Math.max(...values, 0),
    [lo, hi] = range ?? [min, max || (!min ? 1 : 0)]
  finite(...values, x, y, width, height, lo, hi)
  if (
    !(lo <= min && hi >= max && lo < hi && width > 0 && height > 0 && colors.length) ||
    (names && names.length !== n)
  )
    throw RangeError("Invalid chart")
  const dx = width / n,
    left = x - width / 2,
    bottom = y + height / 2,
    k = height / (hi - lo),
    base = bottom + lo * k
  const result: Primitive[] = [
    path(
      [
        [left, base],
        [left + width, base],
      ],
      { color: "muted" },
    ),
  ]
  values.forEach((value, i) => {
    const c = colors[i % colors.length],
      mid = left + dx * (i + 0.5),
      a = mid - 0.36 * dx,
      b = mid + 0.36 * dx,
      h = base - value * k
    if (value)
      result.push(
        path(
          [
            [a, base],
            [a, h],
            [b, h],
            [b, base],
          ],
          { closed: true, color: c, fill: c, fillOpacity: 0.45 },
        ),
      )
    if (names) result.push(text(names[i], [mid, bottom + 26], { size: 20 }))
  })
  return result
}

export type CodeOptions = Display & { focus?: (Timing & { line: number })[] }
/** Literal, selectable lines. Focus cues use one-based source line numbers. */
export function Code(source: string, options?: CodeOptions) {
  const { at: [x, y] = [130, 100], size = 22, color = "ink", focus = [] } = options ?? {}
  const lines = source.split(/\r?\n/)
  count(lines.length, 2048)
  const result = lines.map((line, i) => {
    const s = line.replaceAll("\t", "    "),
      body = s.trimStart()
    return text(
      body || "\u200b",
      [x + 0.61 * size * (s.length - body.length), y + 1.65 * size * i],
      { align: "left", size, color, family: "mono" },
    )
  })
  for (const { line, ...cue } of focus)
    (result[count(line, result.length) - 1].effects ??= []).push({ ...cue, kind: "indicate" })
  return result
}
