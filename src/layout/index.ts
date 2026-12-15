import { type XY, TAU, cis, clamp, angle, add, sub, norm } from "../math.js"
export type Box = { x: number; y: number; w: number; h: number }
export type Barrier = { a: XY; b: XY; radius: number }
export type Placement = {
  anchor: XY
  w: number
  h: number
  normal?: XY
  gap?: number
  preserve?: boolean
}
export const boxAt = ([x, y]: XY, w: number, h: number): Box => ({
  x: x - w / 2,
  y: y - h / 2,
  w,
  h,
})
export const expand = ({ x, y, w, h }: Box, p: number) => ({
  x: x - p,
  y: y - p,
  w: w + 2 * p,
  h: h + 2 * p,
})
export const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
export const clipped = (a: Box, w = 960, h = 540, p = 0) =>
  a.x < p || a.y < p || a.x + a.w > w - p || a.y + a.h > h - p
export function intersects(box: Box, { a, b, radius: r }: Barrier) {
  // Most segments have both endpoints beyond the same side of a candidate.
  if (
    (a[0] < box.x - r && b[0] < box.x - r) ||
    (a[0] > box.x + box.w + r && b[0] > box.x + box.w + r) ||
    (a[1] < box.y - r && b[1] < box.y - r) ||
    (a[1] > box.y + box.h + r && b[1] > box.y + box.h + r)
  )
    return false
  let l = 0,
    u = 1
  for (let i = 0; i < 2; i++) {
    const d = b[i] - a[i],
      x = (i ? box.y : box.x) - r - a[i],
      y = x + (i ? box.h : box.w) + 2 * r
    if (!d) {
      if (x > 0 || y < 0) return false
      continue
    }
    l = Math.max(l, (d < 0 ? y : x) / d)
    u = Math.min(u, (d < 0 ? x : y) / d)
    if (l > u) return false
  }
  return true
}
export function barriers(points: XY[], width: number, closed = false): Barrier[] {
  const seg: Barrier[] = []
  for (let i = 1; i < points.length; i++)
    seg.push({ a: points[i - 1], b: points[i], radius: width / 2 })
  if (closed && points.length) seg.push({ a: points.at(-1)!, b: points[0], radius: width / 2 })
  return seg
}
export function collisions(boxes: Box[], ink: Barrier[], width = 960, height = 540) {
  const overlapsFound: string[] = [],
    clippedBoxes: number[] = []
  boxes.forEach((b, i) => {
    if (clipped(b, width, height, -0.01)) clippedBoxes.push(i)
    for (let j = 0; j < i; j++) if (overlaps(b, boxes[j])) overlapsFound.push(i + " × " + j)
    const hit = ink.findIndex((s) => intersects(b, s))
    if (hit !== -1) overlapsFound.push(i + " × stroke " + hit)
  })
  return { overlaps: overlapsFound, clipped: clippedBoxes }
}
/** Relax discrete candidate placements in stable order. Retain residual errors for audit. */
export function solve(
  labels: Placement[],
  ink: Barrier[] = [],
  fixed: Box[] = [],
  width = 960,
  height = 540,
) {
  const result: Box[] = [],
    options = labels.map(({ w, h, anchor, normal, gap = 9, preserve }) => {
      const neighborhood = boxAt(anchor, w * 2 + 230 + 2 * gap, h * 2 + 230 + 2 * gap)
      const nearby = ink.filter((s) => intersects(neighborhood, s))
      let force: XY = [0, 0]
      for (const { a, b } of nearby) {
        const v = sub(anchor, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]),
          d = norm(v)
        if (d > 0 && d < 90) force = add(force, [v[0] / d ** 2, v[1] / d ** 2])
      }
      const base = normal ? angle(normal) : norm(force) > 0.001 ? angle(force) : -Math.PI / 2
      // Defer exact stroke tests until a placement can beat the best
      // already found. The cheap angular/radial cost is a lower bound.
      const candidates: { box: Box; cost: number; extra?: number; ink?: Barrier[] }[] = []
      if (preserve) {
        const original = boxAt(anchor, w, h),
          pad = expand(original, 2)
        if (
          !clipped(pad, width, height) &&
          !nearby.some((s) => intersects(pad, s)) &&
          !fixed.some((b) => overlaps(pad, b))
        ) {
          candidates.push({ box: original, cost: -1 })
          if (!labels.some((l) => l.anchor !== anchor && overlaps(pad, boxAt(l.anchor, l.w, l.h))))
            return candidates
        }
      }
      for (const r of [0, 7, 16, 28, 44, 66, 92])
        for (let i = 0; i < 24; i++) {
          const theta = base + (TAU * i) / 24,
            [dx, dy] = cis(theta),
            len = gap + r + Math.min(w / (2 * Math.abs(dx)), h / (2 * Math.abs(dy)))
          const box = boxAt(add(anchor, [dx * len, dy * len]), w, h)
          if (clipped(box, width, height, 4)) continue
          candidates.push({ box, cost: r + 14 * (1 - Math.cos(theta - base)), ink: nearby })
        }
      if (!candidates.length) candidates.push({ box: boxAt(anchor, w, h), cost: 1e6 })
      return candidates.sort((a, b) => a.cost - b.cost)
    })
  for (let pass = 0; pass < 8; pass++) {
    let changes = 0
    for (let k = 0; k < labels.length; k++) {
      const i = pass % 2 ? labels.length - 1 - k : k
      let best = Infinity,
        next = result[i]
      for (const candidate of options[i]) {
        const { cost, box, ink } = candidate
        if (cost >= best) break
        if (candidate.extra == null && ink) {
          const padded = expand(box, 3),
            halo = expand(box, 7)
          let hit = fixed.some((b) => overlaps(padded, b)),
            density = 0
          for (const segment of ink) {
            if (!intersects(halo, segment)) continue
            density++
            if (!hit && intersects(padded, segment)) hit = true
          }
          candidate.extra = (hit ? 10000 : 0) + density * 0.35
        }
        const energy =
          cost +
          (candidate.extra ?? 0) +
          result.reduce((s, b, j) => s + (j !== i && overlaps(expand(box, 5), b) ? 1000 : 0), 0)
        if (energy < best) {
          best = energy
          next = box
        }
      }
      if (result[i] !== next) {
        result[i] = next
        changes++
      }
    }
    if (!changes) break
  }
  return result
}
function light(hex: string) {
  if (!/^#[\da-f]{6}$/i.test(hex)) throw Error("Expected #rrggbb")
  return [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
}
const luminance = ([r, g, b]: number[]) => 0.2126 * r + 0.7152 * g + 0.0722 * b
const ratio = (x: number, y: number) => (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
export function contrast(a: string, b: string) {
  return ratio(luminance(light(a)), luminance(light(b)))
}
// Machado, Oliveira & Fernandes (2009), severity 1, doi:10.1109/TVCG.2009.113.
// Work in linear sRGB and clip channels before computing relative luminance.
export type Hex = string
export function cvdContrast(foreground: Hex, background: Hex) {
  const a = light(foreground),
    b = light(background)
  function compare(matrix: number[][]) {
    const simulate = ([r, g, b]: number[]) =>
      luminance(matrix.map(([x, y, z]) => clamp(x * r + y * g + z * b)))
    return ratio(simulate(a), simulate(b))
  }
  return {
    deuteranopia: compare([
      [0.367322, 0.860646, -0.227968],
      [0.280085, 0.672501, 0.047413],
      [-0.01182, 0.04294, 0.968881],
    ]),
    protanopia: compare([
      [0.152286, 1.052583, -0.204868],
      [0.114503, 0.786281, 0.099216],
      [-0.003882, -0.048116, 1.051998],
    ]),
  }
}
export type CvdContrast = ReturnType<typeof cvdContrast>
export * from "./temporal-solver.js"
export * from "./configuration.js"
