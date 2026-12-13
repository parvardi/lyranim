import { type XY, type XYZ, finite } from "../math.js"
import { add3, scale3, dot3 } from "../geometry/index.js"
import type { ThreeDStage } from "./index.js"

export type View = Pick<ThreeDStage, "camera" | "project" | "zoom" | "center">
export type VisibilitySpan = { from: number; to: number; back: boolean; points: XY[] }
export const minus = (p: XYZ, q: XYZ) => add3(p, scale3(q, -1))
export const at3 = (p: XYZ, v: XYZ, t: number) => add3(p, scale3(v, t))
export const norm2 = (v: XYZ) => dot3(v, v)
export const origin: XYZ = [0, 0, 0]
export const tol = 1e-11
export function viewDirection(stage: View): XYZ {
  const { theta, phi } = stage.camera
  return [Math.sin(theta) * Math.cos(phi), Math.cos(theta) * Math.cos(phi), Math.sin(phi)]
}
export function observer(stage: View) {
  const direction = viewDirection(stage)
  const { projection, focal } = stage.camera
  finite(...direction, ...stage.center, stage.zoom, focal)
  if (!(stage.zoom > 0 && focal > 0)) throw RangeError("Invalid camera")
  return { direction, eye: projection === "perspective" ? scale3(direction, focal) : undefined }
}
export type Observer = ReturnType<typeof observer>

export function knots(events: number[]) {
  const times = [0]
  for (const t of events.sort((a, b) => a - b))
    if (t > times.at(-1)! + tol && t < 1 - tol) times.push(t)
  times.push(1)
  return times
}

export function appendSpan(
  result: VisibilitySpan[],
  from: number,
  to: number,
  back: boolean,
  points: XY[],
) {
  if (to <= from || points.length < 2) return
  const last = result.at(-1)
  if (last) points[0] = last.points.at(-1)!
  if (last?.back === back) {
    last.to = to
    for (let i = 1; i < points.length; i++) last.points.push(points[i])
  } else result.push({ from, to, back, points })
}

/** Break at analytic events, classify open intervals and only then tessellate
 * in screen space. step bounds the angular interval before the flatness test. */
export function curvedSpans(
  stage: View,
  curve: (t: number) => XYZ,
  events: number[],
  hidden: (v: XYZ) => boolean,
  step: number,
  error = 0.1,
) {
  const result: VisibilitySpan[] = [],
    t = knots(events)
  const project = (u: number) => stage.project(curve(u)).p
  let p = project(0)
  for (let i = 1; i < t.length; i++) {
    const a = t[i - 1],
      b = t[i],
      q = project(b),
      pts: XY[] = [p]
    function subdivide(x: number, y: number, u: XY, v: XY, depth: number) {
      const center = (x + y) / 2,
        w = project(center)
      if (
        depth < 18 &&
        (y - x > step || Math.hypot(w[0] - (u[0] + v[0]) / 2, w[1] - (u[1] + v[1]) / 2) > error)
      ) {
        subdivide(x, center, u, w, depth + 1)
        subdivide(center, y, w, v, depth + 1)
      } else pts.push(v)
    }
    subdivide(a, b, p, q, 0)
    appendSpan(result, a, b, hidden(curve((a + b) / 2)), pts)
    p = q
  }
  return result
}
