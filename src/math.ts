export type XY = [number, number]
export type XYZ = [number, number, number]
export type Bounds = [number, number, number, number] // xmin, xmax, ymin, ymax
export const TAU = Math.PI * 2,
  EPS = 1e-10
export const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x))
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
export const mix = (a: XY, b: XY, t: number): XY => [lerp(a[0], b[0], t), lerp(a[1], b[1], t)]
export const add = ([x, y]: XY, [u, v]: XY): XY => [x + u, y + v]
export const sub = ([x, y]: XY, [u, v]: XY): XY => [x - u, y - v]
export const scale = ([x, y]: XY, t: number): XY => [x * t, y * t]
export const dot = ([x, y]: XY, [u, v]: XY) => x * u + y * v
export const cross = ([x, y]: XY, [u, v]: XY) => x * v - y * u
export const norm = ([x, y]: XY) => Math.hypot(x, y)
export const dist = (a: XY, b: XY) => norm(sub(a, b))
export const unit = (a: XY): XY => {
  const n = norm(a)
  if (!n) throw RangeError("Zero vector")
  return scale(a, 1 / n)
}
export const perp = ([x, y]: XY): XY => [-y, x]
export const angle = ([x, y]: XY) => Math.atan2(y, x)
export const cis = (t: number, r = 1): XY => [r * Math.cos(t), r * Math.sin(t)]
export const rotate = (p: XY, t: number) => add(scale(p, Math.cos(t)), scale(perp(p), Math.sin(t)))
export const inside = ([x, y]: XY, [l, r, b, t]: Bounds) => x >= l && x <= r && y >= b && y <= t
export function count(n: number, max = 100000) {
  if (!Number.isInteger(n) || n < 1 || n > max) throw RangeError("Invalid subdivision count")
  return n
}
export const seq = <T>(n: number, fn: (i: number) => T) => {
  count(n)
  const a: T[] = []
  for (let i = 0; i < n; i++) a.push(fn(i))
  return a
}
export function samples<T>(n: number, fn: (t: number) => T) {
  return seq(count(n) + 1, (i) => fn(i / n))
}
export function arc(
  c: XY,
  r: number,
  a = 0,
  sweep = TAU,
  n = Math.max(4, Math.ceil(Math.abs(sweep) * 24)),
) {
  return samples(n, (t) => add(c, cis(a + sweep * t, r)))
}
export function finite(...ns: number[]) {
  if (!ns.every(Number.isFinite)) throw RangeError("Expected finite coordinates")
}
export function mod(x: number, m: number) {
  return ((x % m) + m) % m
}
export const round = (x: number) => Math.round(x * 1000) / 1000
// Each projected ordinate has one of a thousand suffixes. Reuse the
// shortest decimal spelling without a floating-point conversion per knot.
// Restrict the integer shortcut to nonnegative screen coordinates.
const suffix = seq(1000, (i) => (i ? String(i / 1000).slice(1) : ""))
function coordinate(x: number) {
  const n = Math.round(1000 * x)
  return n >= 0 && n < 0x80000000 ? ((n / 1000) | 0) + suffix[n % 1000] : String(n / 1000)
}
export const pathData = (pts: XY[], close = false) => {
  let d = ""
  for (let i = 0; i < pts.length; i++) {
    const [x, y] = pts[i]
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw RangeError("Expected finite coordinates")
    d += (i ? "L" : "M") + coordinate(x) + " " + coordinate(y)
  }
  return close && d ? d + "Z" : d
}
export function hexMix(a: string, b: string, t: number) {
  const k = clamp(t)
  if (/^#[\da-f]{6}$/i.test(a) && /^#[\da-f]{6}$/i.test(b) && !Number.isNaN(k)) {
    const x = parseInt(a.slice(1), 16),
      y = parseInt(b.slice(1), 16)
    const c = (i: number) => Math.round(lerp((x >> i) & 255, (y >> i) & 255, k))
    return "#" + (0x1000000 + (c(16) << 16) + (c(8) << 8) + c(0)).toString(16).slice(1)
  }
  // Preserve the v1 result for strings outside the six-digit paint grammar.
  return (
    "#" +
    [1, 3, 5]
      .map((i) =>
        Math.round(lerp(parseInt(a.slice(i, i + 2), 16), parseInt(b.slice(i, i + 2), 16), k))
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  )
}
