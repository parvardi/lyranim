import { type XY, clamp } from "../math.js"
import { type Color, type ColorField, type Primitive, path, progress } from "../tape.js"
import { type FieldMotion, type FieldSpec, fieldValues, fieldColors } from "./fields.js"

export type SignalModel = FieldSpec & {
  type: "signal"
  span: number
  color?: Color
  shade?: boolean
}
export function signalFrame(
  m: SignalModel & { center: XY; scale: number },
  t: number,
): Primitive[] {
  const [x, y] = m.center,
    a = x - m.span / 2,
    values = fieldValues(m, t, Math.max(512, m.initial[0].length))[0],
    color = m.color ?? "cyan"
  const points = values.map((v, i): XY => [a + (i * m.span) / values.length, y - m.scale * v])
  points.push([a + m.span, points[0][1]])
  const outline = path(points, { color, width: 2.6 })
  return m.shade
    ? [
        path([[a, y], ...points, [a + m.span, y]], {
          closed: true,
          width: 0,
          fill: color,
          fillOpacity: 0.14,
        }),
        outline,
      ]
    : [outline]
}

/** A seekable periodic scalar field with the initial color ramp as its poster. */
export function pdeField(
  evolution: FieldMotion,
  at: XY,
  width: number,
  height: number,
): ColorField {
  if (evolution.initial.length < 2) throw RangeError("Use a signal model for a single row")
  return { kind: "field", at, width, height, evolution, rows: fieldColors(evolution, 0) }
}
export function fieldProgress(m: FieldMotion, t: number, params: Record<string, number>) {
  return clamp(
    m.slider && Object.hasOwn(params, m.slider) ? params[m.slider] : progress(t, m.timing),
  )
}
export function evolvedField(p: ColorField, t: number, params: Record<string, number>) {
  const m = p.evolution
  return m ? { ...p, rows: fieldColors(m, fieldProgress(m, t, params)) } : p
}
