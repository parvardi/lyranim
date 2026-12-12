import {
  type XY,
  TAU,
  arc,
  count,
  finite,
  add,
  cis,
  norm,
  angle,
  dist,
  clamp,
  seq,
  samples,
} from "../math.js"
import {
  type PathGeometry,
  type Curve,
  ArcLengthLUT,
  isCubicChain,
} from "../geometry/arc-length.js"
import { parseSvgPath } from "../geometry/svg-path.js"
import { type Primitive, type Color, path, dotAt } from "../tape.js"

function radix2(x: Float64Array, y: Float64Array, inverse = false) {
  const n = x.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    while (j & bit) {
      j ^= bit
      bit >>= 1
    }
    j ^= bit
    if (i < j) {
      const a = x[i],
        b = y[i]
      x[i] = x[j]
      y[i] = y[j]
      x[j] = a
      y[j] = b
    }
  }
  for (let width = 2; width <= n; width *= 2) {
    const half = width >> 1
    for (let k = 0; k < half; k++) {
      const theta = ((inverse ? TAU : -TAU) * k) / width,
        c = Math.cos(theta),
        s = Math.sin(theta)
      for (let j = k; j < n; j += width) {
        const i = j + half,
          a = x[i] * c - y[i] * s,
          b = x[i] * s + y[i] * c
        x[i] = x[j] - a
        y[i] = y[j] - b
        x[j] += a
        y[j] += b
      }
    }
  }
  if (inverse)
    for (let i = 0; i < n; i++) {
      x[i] /= n
      y[i] /= n
    }
}
/** DFT with 1/N forward normalization, or an unscaled inverse. Arbitrary
 * lengths use a chirp convolution, without padding the input signal itself. */
export function fourierTransform(points: XY[], inverse = false): XY[] {
  const n = count(points.length, 65536)
  for (const p of points) finite(...p)
  const s = inverse ? -1 : 1
  const end = (a: number, b: number): XY => (inverse ? [a, -b] : [a / n, b / n])
  if (!(n & (n - 1))) {
    const x = Float64Array.from(points, (p) => p[0]),
      y = Float64Array.from(points, (p) => s * p[1])
    radix2(x, y)
    return seq(n, (i) => end(x[i], y[i]))
  }
  const m = 2 ** Math.ceil(Math.log2(2 * n - 1))
  const x = new Float64Array(m),
    y = new Float64Array(m),
    u = new Float64Array(m),
    v = new Float64Array(m)
  const chirp = seq(n, (j) => cis((Math.PI * ((j * j) % (2 * n))) / n))
  points.forEach(([a, b], j) => {
    const [c, h] = chirp[j]
    x[j] = a * c + s * b * h
    y[j] = s * b * c - a * h
    u[j] = c
    v[j] = h
    if (j) {
      u[m - j] = c
      v[m - j] = h
    }
  })
  radix2(x, y)
  radix2(u, v)
  for (let j = 0; j < m; j++) {
    const r = x[j] * u[j] - y[j] * v[j]
    y[j] = x[j] * v[j] + y[j] * u[j]
    x[j] = r
  }
  radix2(x, y, true)
  return chirp.map(([c, h], j) => end(x[j] * c + y[j] * h, y[j] * c - x[j] * h))
}

export type Harmonic = { frequency: number; amplitude: number; phase: number; coefficient: XY }
export type EpicycleOptions = { harmonics?: number; samples?: number }
export type EpicycleInput = Curve | PathGeometry | string
function contour(input: EpicycleInput, n?: number) {
  if (typeof input === "string") {
    const paths = parseSvgPath(input)
    if (paths.length > 1) throw Error("Use fourierContours for disconnected subpaths")
    input = paths[0]
  }
  if (!n && Array.isArray(input) && !isCubicChain(input)) {
    if (!input.length) throw RangeError("Empty signal")
    return input.length > 1 && dist(input[0], input.at(-1)!) === 0 ? input.slice(0, -1) : input
  }
  const countSamples = count(n ?? 512, 65536)
  const curve = new ArcLengthLUT(Array.isArray(input) ? input : { ...input, closed: true }, true)
  return seq(countSamples, (i) => curve.pointAt(i / countSamples))
}
/** Decompose a closed contour into phasors. One turn takes one unit of time. */
export function fourierEpicycles(input: EpicycleInput, options: EpicycleOptions = {}) {
  if (options.samples !== undefined) count(options.samples, 65536)
  const signal = contour(input, options.samples),
    n = signal.length
  const raw = fourierTransform(signal),
    center = raw[0]
  const terms: Harmonic[] = raw.slice(1).map((coefficient, j) => ({
    frequency: j + 1 <= n / 2 ? j + 1 : j + 1 - n,
    coefficient,
    amplitude: norm(coefficient),
    phase: angle(coefficient),
  }))
  terms.sort(
    (a, b) =>
      b.amplitude - a.amplitude ||
      Math.abs(a.frequency) - Math.abs(b.frequency) ||
      a.frequency - b.frequency,
  )
  const m = options.harmonics ?? Math.min(32, n - 1)
  if (!Number.isSafeInteger(m) || m < 0) throw RangeError("Invalid harmonic count")
  const kept = terms.slice(0, m)
  const rmsError = Math.sqrt(terms.slice(m).reduce((a, x) => a + x.amplitude * x.amplitude, 0))
  const at = (t: number): XY => {
    finite(t)
    let [x, y] = center
    for (const c of kept) {
      const a = (t % 1) * TAU * c.frequency + c.phase
      x += c.amplitude * Math.cos(a)
      y += c.amplitude * Math.sin(a)
    }
    return [x, y]
  }
  const chain = (t: number) => {
    finite(t)
    let end = center
    return kept.map((c) => {
      const start = end
      end = add(start, cis((t % 1) * TAU * c.frequency + c.phase, c.amplitude))
      return { ...c, start, end }
    })
  }
  const trace = (t = 1, steps = n) => samples(steps, (u) => at(t * u))
  return { center, terms: kept, rmsError, signal, at, chain, trace }
}
export function fourierContours(input: string | XY[][], options: EpicycleOptions = {}) {
  const contours = typeof input === "string" ? parseSvgPath(input) : input
  return contours.map((c) => fourierEpicycles(c, options))
}

export type FourierModel = {
  type: "fourier"
  contours: XY[][]
  harmonics: number
  samples?: number
  circles?: number
  guide?: boolean
  color?: Color
}
type Live = FourierModel & { center: XY; scale: number }
function prepare(m: Live) {
  const screen = ([x, y]: XY): XY => [m.center[0] + m.scale * x, m.center[1] - m.scale * y]
  const parts = m.contours.map((curve) => {
    const length = new ArcLengthLUT(curve, true).length
    const waves = fourierEpicycles(curve, { harmonics: m.harmonics, samples: m.samples ?? 512 })
    const guide = curve.map(screen),
      trace = waves.trace(1, Math.max(512, 2 * waves.signal.length)).map(screen)
    return { length, waves, guide, trace }
  })
  return { screen, parts, total: parts.reduce((s, p) => s + p.length, 0) }
}
const cache = new WeakMap<Live, ReturnType<typeof prepare>>()
export function epicycleFrame(m: Live, t: number): Primitive[] {
  let plan = cache.get(m)
  if (!plan) cache.set(m, (plan = prepare(m)))
  const { screen, parts, total } = plan
  const out: Primitive[] = []
  if (m.guide)
    for (const p of parts)
      out.push(
        path(p.guide, { closed: true, color: "muted", opacity: 0.32, width: 1.25, dash: "3 6" }),
      )
  let s = total * clamp(t)
  for (const p of parts) {
    const u = p.length ? clamp(s / p.length) : 1
    if (s > p.length) {
      out.push(path(p.trace, { color: m.color ?? "cyan", width: 2.7 }))
      s -= p.length
      continue
    }
    const chain = p.waves.chain(u),
      last = Math.min(chain.length, m.circles ?? 24)
    const arms: XY[] = [screen(p.waves.center)]
    for (const c of chain.slice(0, last)) {
      const r = m.scale * c.amplitude
      if (r > 0.5) {
        const n = Math.min(320, Math.max(12, Math.ceil(Math.PI * Math.sqrt(r / 0.18))))
        out.push(
          path(arc(screen(c.start), r, 0, TAU, n), {
            closed: true,
            color: "violet",
            opacity: 0.72 * clamp((r - 0.5) / 13, 0.06, 1),
            width: 1.25,
          }),
        )
      }
      arms.push(screen(c.end))
    }
    const head = screen(p.waves.at(u))
    if (last < chain.length) arms.push(head)
    const strong = Math.min(last, chain.filter((c) => c.amplitude * m.scale >= 6).length)
    if (strong)
      out.push(path(arms.slice(0, strong + 1), { color: "amber", width: 1.75, opacity: 0.96 }))
    if (last > 0 && arms.length > strong + 1)
      out.push(path(arms.slice(strong), { color: "amber", width: 1.1, opacity: 0.64 }))
    for (const x of arms.slice(0, Math.min(7, strong)))
      out.push(dotAt(x, { radius: 2.3, color: "amber" }))
    if (u > 0)
      out.push(
        path([...p.trace.slice(0, Math.floor((p.trace.length - 1) * u) + 1), head], {
          color: m.color ?? "cyan",
          width: 2.7,
        }),
      )
    out.push(dotAt(head, { radius: 4.8, color: "amber", glow: true }))
    break
  }
  return out
}
