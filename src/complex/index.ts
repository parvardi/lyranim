import {
  type XY,
  type Bounds,
  TAU,
  scale,
  add,
  sub,
  angle,
  norm,
  dot,
  cross,
  cis,
  mix,
  seq,
  count,
  clamp,
  mod,
} from "../math.js"
import { parametric, heatmap, type Sampling } from "../graphing/index.js"
export type Complex = XY
export type ComplexMap = (z: Complex) => Complex
export const multiply = ([x, y]: XY, [u, v]: XY): XY => [x * u - y * v, x * v + y * u]
export const divide = (a: XY, b: XY): XY => scale([dot(a, b), cross(b, a)], 1 / dot(b, b))
export const reciprocal = (z: XY) => divide([1, 0], z)
export const square = (z: XY) => multiply(z, z)
export const expComplex = ([x, y]: XY) => cis(y, Math.exp(x))
export const logComplex = (z: XY): XY => [Math.log(norm(z)), angle(z)]
export const mobius = (a: XY, b: XY, c: XY, d: XY): ComplexMap => {
  if (!norm(sub(multiply(a, d), multiply(b, c)))) throw RangeError("Singular Möbius transformation")
  return (z) => divide(add(multiply(a, z), b), add(multiply(c, z), d))
}
export function homotopy(z: XY, f: ComplexMap, t: number, log = false): XY {
  if (t === 0) return z
  const w = f(z)
  if (t === 1) return w
  return log ? multiply(z, expComplex(scale(logComplex(divide(w, z)), t))) : mix(z, w, t)
}
export class ConformalGrid {
  constructor(
    public f: ComplexMap,
    public domain: Bounds = [-2, 2, -2, 2],
    public divisions = 12,
  ) {}
  warp(alpha: number, options: Sampling & { log?: boolean } = {}) {
    const [l, r, b, t] = this.domain,
      n = count(this.divisions, 512)
    return seq(2 * (n + 1), (i) => {
      const u = (i % (n + 1)) / n,
        vertical = i <= n
      const lines = parametric(
        (s) =>
          homotopy(
            vertical ? [l + (r - l) * u, s] : [s, b + (t - b) * u],
            this.f,
            alpha,
            options.log,
          ),
        vertical ? [b, t] : [l, r],
        { bounds: this.domain, ...options },
      )
      return { vertical, lines }
    })
  }
}
export function phaseColor(z: XY) {
  const h = angle(z) / TAU,
    r = norm(z)
  if (!Number.isFinite(r)) return "#ffffff"
  if (!r) return "#000000"
  const value = 0.55 + 0.34 * Math.tanh(r) + 0.1 * Math.cos(TAU * Math.log2(r))
  return (
    "#" +
    [0, 4, 2]
      .map((i) =>
        Math.round(255 * value * (0.25 + 0.75 * clamp(Math.abs(mod(h * 6 + i, 6) - 3) - 1)))
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  )
}
export function domainColoring(f: ComplexMap, bounds: Bounds, n = 64) {
  return heatmap(() => 0, bounds, n).map(({ points }) => ({
    points,
    color: phaseColor(f(mix(points[0], points[2], 0.5))),
  }))
}
export function phasors([sigma, t]: XY, n: number, alternating = false) {
  const pts: XY[] = [[0, 0]]
  for (let i = 1; i <= count(n); i++)
    pts.push(
      add(pts.at(-1)!, cis(-t * Math.log(i), (alternating && i % 2 === 0 ? -1 : 1) * i ** -sigma)),
    )
  return pts
}
export const dirichletSum = (s: XY, n = 100) => phasors(s, n).at(-1)!
/** Locus of the final partial sum as the imaginary part changes. */
export function phasorTrace(
  sigma: number,
  heights: XY,
  n: number,
  alternating = false,
  options: Sampling = {},
) {
  const [a, b] = heights
  const value = (t: number) => phasors([sigma, t], n, alternating).at(-1)!
  if (a === b) return [[value(a)]]
  return parametric((u) => value(a + (b - a) * u), [0, 1], options)
}
/** Euler transform of Dirichlet eta divided by 1 - 2^(1-s). */
export function zeta(s: XY, n = 48) {
  const values = seq(count(n, 512), (i) => cis(-s[1] * Math.log(i + 1), (i + 1) ** -s[0]))
  let sum: XY = [0, 0]
  for (let i = 0; i < n; i++) {
    sum = add(sum, scale(values[0], 2 ** (-i - 1)))
    for (let j = 0; j < n - i - 1; j++) values[j] = sub(values[j], values[j + 1])
  }
  return divide(sum, sub([1, 0], expComplex(scale(sub([1, 0], s), Math.LN2))))
}
export function criticalStrip(tRange: XY, zeros: XY[]) {
  return {
    boundary: [0, 0.5, 1].map((x) => tRange.map((y) => [x, y] as XY)),
    zeros: zeros.filter(([x, y]) => x > 0 && x < 1 && y >= tRange[0] && y <= tRange[1]),
  }
}
export const rootsOfUnity = (n: number, phase = 0) => seq(n, (i) => cis((TAU * i) / n + phase))
export function farey(n: number) {
  count(n, 1024)
  let a = 0,
    b = 1,
    c = 1,
    d = n
  const pairs: XY[] = [[a, b]]
  while (c <= n) {
    pairs.push([c, d])
    const k = Math.floor((n + b) / d)
    ;[a, b, c, d] = [c, d, k * c - a, k * d - b]
  }
  return pairs
}
export const fordCircles = (n: number) =>
  farey(n).map(([p, q]) => {
    const radius = 1 / (2 * q * q)
    return { p, q, radius, center: [p / q, radius] as XY }
  })
