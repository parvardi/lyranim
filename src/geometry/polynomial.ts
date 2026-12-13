// Coefficients in ascending order. Isolate real roots on a bounded interval
// between consecutive derivative roots. Even-multiplicity contacts are kept.
import type { XY } from "../math.js"
export type Poly = number[]

/** One component of a line or cubic, in ascending powers of its parameter. */
export function coordinatePolynomial(points: XY[], axis: number) {
  const [a, b, c, d] = points.map((p) => p[axis])
  return points.length === 2
    ? [a, b - a]
    : [a, 3 * (b - a), 3 * (c - 2 * b + a), d - 3 * c + 3 * b - a]
}
export const times = (p: Poly, k: number) => p.map((x) => k * x)
export function sum(...parts: Poly[]) {
  const p: Poly = []
  for (const v of parts) for (let i = 0; i < v.length; i++) p[i] = (p[i] ?? 0) + v[i]
  return p
}
export function product(...parts: Poly[]) {
  return parts.reduce((p, q) => {
    const a = Array<number>(p.length + q.length - 1).fill(0)
    for (let i = 0; i < p.length; i++)
      if (p[i]) for (let j = 0; j < q.length; j++) a[i + j] += p[i] * q[j]
    return a
  })
}
export function evalPoly(p: Poly, t: number) {
  let v = 0
  for (let i = p.length - 1; i >= 0; i--) v = v * t + p[i]
  return v
}
export function derivative(p: Poly) {
  return p.slice(1).map((c, i) => c * (i + 1))
}
export function quadratic(c: number, b: number, a: number) {
  const d = b * b - 4 * a * c
  if (d < 0) return []
  if (!a) return b ? [-c / b] : []
  if (!d) return [-b / (2 * a)]
  const q = -(b + Math.sign(b || 1) * Math.sqrt(d)) / 2
  return [q / a, c / q]
}
export function roots(p: Poly, lo = 0, hi = 1): number[] {
  let size = 0
  const bound = Math.max(Math.abs(lo), Math.abs(hi))
  for (let i = p.length - 1; i > 0; i--) size = (size + Math.abs(p[i])) * bound
  if (Math.abs(p[0]) > size * (1 + 1e-14) || !size) return []
  let n = p.length
  while (n > 1 && Math.abs(p[n - 1]) * bound ** (n - 1) < size * 1e-16) n--
  if (n <= 3)
    return quadratic(p[0], p[1], n === 3 ? p[2] : 0)
      .filter((t) => t >= lo && t <= hi)
      .sort((a, b) => a - b)
  const q = p.slice(0, n)
  const cuts = [lo, ...roots(derivative(q), lo, hi), hi]
  const out: number[] = []
  let a = cuts[0],
    fa = evalPoly(q, a)
  if (Math.abs(fa) < size * 2e-14) out.push(a)
  for (let i = 1; i < cuts.length; i++) {
    const b = cuts[i],
      fb = evalPoly(q, b)
    if (fa < 0 !== fb < 0 && fa !== 0 && fb !== 0) {
      let x = a,
        y = b
      for (let j = 0; j < 53; j++) {
        const m = (x + y) / 2
        if (m === x || m === y) break
        if (evalPoly(q, m) < 0 === fa < 0) x = m
        else y = m
      }
      out.push((x + y) / 2)
    }
    if (Math.abs(fb) < size * 2e-14) out.push(b)
    a = b
    fa = fb
  }
  return out
}
