import { type XY, type Bounds, clamp, lerp } from "../math.js"
import { type Path, type Primitive, path, tex } from "../tape.js"
import { parametric, ticks, type Sampling } from "./curves.js"
export type AxisOptions = { range: XY; step?: number; mode?: "linear" | "pi" | "rational" | "log" }
export type ChartWindow = { x: number; y: number; width: number; height: number }
function axis({ range, step, mode }: AxisOptions) {
  const log = mode === "log",
    marks = ticks(range, step, mode)
  const value = (x: number) => (log ? Math.log10(x) : x)
  const [a, b] = range.map(value)
  return {
    marks,
    minor: (subdivisions: number) => {
      if (!Number.isInteger(subdivisions) || subdivisions < 1 || subdivisions > 100)
        throw RangeError("Invalid minor subdivisions")
      if (subdivisions === 1) return []
      if (log && (step ?? 1) === 1 && subdivisions === 10) {
        const offsets: number[] = []
        for (let p = Math.floor(a); p < b; p++)
          for (let k = 2; k < 10; k++) {
            const v = p + Math.log10(k)
            if (a <= v && v <= b) offsets.push((v - a) / (b - a))
          }
        return offsets
      }
      return ticks(range, (step ?? 1) / subdivisions, mode)
        .filter((t) => !marks.some((m) => Math.abs(m.position - t.position) < 1e-9))
        .map((t) => t.position)
    },
    project: (x: number) => (value(x) - a) / (b - a),
    invert: (t: number) => (log ? 10 ** lerp(a, b, t) : lerp(a, b, t)),
    origin: log ? 0 : clamp(-a / (b - a)),
  }
}
/** Graph in screen coordinates so tolerance remains in logical pixels even on logarithmic axes. */
export class Axes {
  readonly x
  readonly y
  constructor(
    x: AxisOptions,
    y: AxisOptions,
    public window: ChartWindow = { x: 96, y: 65, width: 780, height: 410 },
  ) {
    this.x = axis(x)
    this.y = axis(y)
  }
  point = ([u, v]: XY): XY => {
    const { x, y, width, height } = this.window
    return [x + width * this.x.project(u), y + height * (1 - this.y.project(v))]
  }
  inverse = ([u, v]: XY): XY => {
    const { x, y, width, height } = this.window
    return [this.x.invert((u - x) / width), this.y.invert(1 - (v - y) / height)]
  }
  grid(labels = true, subdivisions = 2) {
    const { x, y, width: w, height: h } = this.window
    const x0 = x + this.x.origin * w,
      y0 = y + h - this.y.origin * h
    const items: Primitive[] = []
    for (const f of this.x.minor(subdivisions))
      items.push(
        path(
          [
            [x + w * f, y],
            [x + w * f, y + h],
          ],
          { color: "minor", width: 0.8 },
        ),
      )
    for (const f of this.y.minor(subdivisions))
      items.push(
        path(
          [
            [x, y + h - h * f],
            [x + w, y + h - h * f],
          ],
          { color: "minor", width: 0.8 },
        ),
      )
    for (const { tex: value, position } of this.x.marks) {
      const p = x + w * position
      items.push(
        path(
          [
            [p, y],
            [p, y + h],
          ],
          { color: "major", width: 1 },
        ),
      )
      if (labels) items.push(tex(value, [p, y + h + 28], { size: 16, color: "muted" }))
    }
    for (const { tex: value, position } of this.y.marks) {
      const p = y + h - h * position
      items.push(
        path(
          [
            [x, p],
            [x + w, p],
          ],
          { color: "major", width: 1 },
        ),
      )
      if (labels) items.push(tex(value, [x - 18, p], { size: 16, color: "muted", align: "right" }))
    }
    items.push(
      path(
        [
          [x0, y + h],
          [x0, y],
        ],
        { color: "muted", width: 1.5, arrow: true },
      ),
      path(
        [
          [x, y0],
          [x + w, y0],
        ],
        { color: "muted", width: 1.5, arrow: true },
      ),
    )
    return items
  }
  plot(
    f: (x: number) => number,
    style: Omit<Path, "points" | "kind"> = { color: "cyan" },
    sampling: Sampling = {},
  ) {
    const { x, y, width, height } = this.window
    const bounds: Bounds = [x, x + width, y, y + height]
    const curves = parametric(
      (t) => {
        const u = this.x.invert(t)
        return this.point([u, f(u)])
      },
      [0, 1],
      { bounds, tolerance: 0.18, ...sampling, breaks: sampling.breaks?.map(this.x.project) },
    )
    return curves.map((p) => path(p, style))
  }
}
