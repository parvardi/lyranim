import { type XY, TAU, finite, count, seq, samples, clamp, lerp } from "../math.js"
import { type Primitive, path, dotAt, tex } from "../tape.js"

export type Density =
  | { type: "normal" | "laplace"; mean?: number; scale?: number }
  | { type: "uniform"; interval: XY }
  | { type: "exponential"; rate: number }
  | { type: "samples"; data: number[]; bandwidth: number }
export type DiscreteLaw =
  { type: "binomial"; trials: number; p: number } | { type: "poisson"; rate: number }
function gauss(x: number, s: number) {
  return Math.exp(-0.5 * (x / s) ** 2) / (Math.sqrt(TAU) * s)
}
export function probabilityDensity(x: number, law: Density = { type: "normal" }): number {
  finite(x)
  switch (law.type) {
    case "normal":
    case "laplace": {
      const { mean = 0, scale: s = 1 } = law
      finite(mean, s)
      if (s > 0)
        return law.type === "normal"
          ? gauss(x - mean, s)
          : Math.exp(-Math.abs(x - mean) / s) / (2 * s)
      break
    }
    case "uniform": {
      const [l, r] = law.interval
      finite(l, r)
      if (l < r) return x < l || x > r ? 0 : 1 / (r - l)
      break
    }
    case "exponential":
      finite(law.rate)
      if (law.rate > 0) return x < 0 ? 0 : law.rate * Math.exp(-law.rate * x)
      break
    case "samples":
      finite(law.bandwidth)
      if (
        law.bandwidth > 0 &&
        Array.isArray(law.data) &&
        law.data.length &&
        law.data.every(Number.isFinite)
      )
        return law.data.reduce((a, v) => a + gauss(x - v, law.bandwidth), 0) / law.data.length
  }
  throw RangeError("Invalid density")
}
export function densityCurve(law: Density, [l, r]: XY, n = 256) {
  finite(l, r)
  if (l >= r) throw RangeError("Invalid interval")
  return samples(n, (u): XY => {
    const x = lerp(l, r, u)
    return [x, probabilityDensity(x, law)]
  })
}
function logFactorial(n: number) {
  if (n < 32) {
    let sum = 0
    for (let i = 2; i <= n; i++) sum += Math.log(i)
    return sum
  }
  return (
    (n + 0.5) * Math.log(n) -
    n +
    0.5 * Math.log(TAU) +
    (1 / 12 - 1 / (360 * n * n) + 1 / (1260 * n ** 4)) / n
  )
}
export function probabilityMass(k: number, law: DiscreteLaw) {
  finite(k)
  if (law.type === "poisson") {
    finite(law.rate)
    if (law.rate < 0) throw RangeError("Invalid Poisson rate")
    if (!Number.isSafeInteger(k) || k < 0) return 0
    return !law.rate ? +(k === 0) : Math.exp(k * Math.log(law.rate) - law.rate - logFactorial(k))
  }
  const { trials: n, p } = law
  if (law.type !== "binomial" || !Number.isSafeInteger(n) || n < 0 || !(p >= 0 && p <= 1))
    throw RangeError("Invalid binomial law")
  if (!Number.isSafeInteger(k) || k < 0 || k > n) return 0
  if (p === 0 || p === 1) return +(k === n * p)
  return Math.exp(
    logFactorial(n) -
      logFactorial(k) -
      logFactorial(n - k) +
      k * Math.log(p) +
      (n - k) * Math.log1p(-p),
  )
}

function normalized(p: number[], n: number) {
  if (!Array.isArray(p) || p.length !== n || p.some((x) => !Number.isFinite(x) || x < 0))
    throw RangeError("Invalid probability")
  const total = p.reduce((a, b) => a + b, 0)
  if (Math.abs(total - 1) > 1e-10) throw RangeError("Mass must sum to one")
  return p.map((x) => x / total)
}
function stochastic(P: number[][]) {
  count(P.length, 512)
  return P.map((row) => normalized(row, P.length))
}
function step(p: number[], P: number[][]) {
  return normalized(
    p.map((_, j) => p.reduce((a, x, i) => a + x * P[i][j], 0)),
    p.length,
  )
}
/** Row distributions. Use integer steps. Exponentiation by squaring also
 * works for periodic chains that do not converge to equilibrium. */
export function markovDistribution(initial: number[], transition: number[][], steps = 1) {
  if (!Number.isSafeInteger(steps) || steps < 0) throw RangeError("Invalid Markov step")
  let p = normalized(initial, transition.length),
    a = stochastic(transition)
  for (let k = steps; k > 0; k = Math.floor(k / 2)) {
    if (k % 2) p = step(p, a)
    if (k >= 2) a = a.map((r) => step(r, a))
  }
  return p
}
/** Solve πP = π with sum π_i = 1. Fail on a non-unique stationary law. */
export function stationaryDistribution(transition: number[][]) {
  const P = stochastic(transition),
    n = P.length
  const a = seq(n, (i) => seq(n + 1, (j) => (i === n - 1 ? 1 : j === n ? 0 : P[j][i] - +(j === i))))
  for (let j = 0; j < n; j++) {
    let p = j
    for (let i = j + 1; i < n; i++) if (Math.abs(a[i][j]) > Math.abs(a[p][j])) p = i
    ;[a[p], a[j]] = [a[j], a[p]]
    const d = a[j][j]
    if (Math.abs(d) < 1e-13) throw RangeError("Stationary law is non-unique or ill-conditioned")
    for (let k = j; k <= n; k++) a[j][k] /= d
    for (let i = 0; i < n; i++)
      if (i !== j) {
        const v = a[i][j]
        for (let k = j; k <= n; k++) a[i][k] -= v * a[j][k]
      }
  }
  return normalized(
    a.map((row) => Math.max(0, row[n])),
    n,
  )
}
export type ProbabilityModel = { span: number } & (
  | { type: "markov"; initial: number[]; transition: number[][]; steps: number; labels?: string[] }
  | { type: "density"; law: Density; domain: XY }
)
export function validateProbability(m: ProbabilityModel) {
  finite(m.span)
  if (m.span <= 0) throw RangeError("Invalid distribution width")
  if (m.type === "density") {
    if (m.domain.length !== 2 || (m.law.type === "samples" && m.law.data.length > 8192))
      throw RangeError("Invalid sample set")
    densityCurve(m.law, m.domain, 2)
  } else {
    count(m.steps, 1000000)
    count(m.transition.length, 64)
    markovDistribution(m.initial, m.transition, 0)
    if (
      m.labels &&
      (!Array.isArray(m.labels) ||
        m.labels.length !== m.initial.length ||
        m.labels.some((x) => typeof x !== "string" || x.length > 120))
    )
      throw RangeError("Invalid labels")
  }
}
const cached = new WeakMap<ProbabilityModel, XY[]>()
export function probabilityFrame(m: ProbabilityModel & { center: XY; scale: number }, k: number) {
  const [x, y] = m.center,
    l = x - m.span / 2,
    out: Primitive[] = []
  k = clamp(k)
  if (m.type === "density") {
    let pts = cached.get(m)
    if (!pts) {
      pts = densityCurve(m.law, m.domain).map(([u, v]): XY => [
        l + (m.span * (u - m.domain[0])) / (m.domain[1] - m.domain[0]),
        y - v * m.scale,
      ])
      cached.set(m, pts)
    }
    const u = lerp(...m.domain, k),
      tip: XY = [l + m.span * k, y - probabilityDensity(u, m.law) * m.scale]
    out.push(
      path(
        [
          [l, y],
          [l + m.span, y],
        ],
        { width: 1.25, color: "muted" },
      ),
    )
    if (k > 0)
      out.push(
        path([[l, y], ...pts.slice(0, Math.ceil((pts.length - 1) * k)), tip, [tip[0], y]], {
          closed: true,
          width: 0,
          fill: "cyan",
          fillOpacity: 0.21,
        }),
      )
    out.push(
      path(pts, { width: 2.5, color: "cyan" }),
      path([[tip[0], y], tip], { color: "amber", width: 1.5 }),
      dotAt(tip, { color: "amber", radius: 4.5, glow: true }),
    )
  } else {
    const stepIndex = Math.min(m.steps - 1, Math.floor(k * m.steps)),
      from = markovDistribution(m.initial, m.transition, stepIndex),
      to = step(from, m.transition)
    const t = k * m.steps - stepIndex,
      f = t * t * (3 - 2 * t),
      w = m.span / from.length
    from.forEach((a, i) => {
      const cx = l + (i + 0.5) * w,
        top = y - m.scale * lerp(a, to[i], f),
        d = 0.32 * w
      out.push(
        path(
          [
            [cx - d, y],
            [cx - d, top],
            [cx + d, top],
            [cx + d, y],
          ],
          { width: 0, closed: true, fill: "cyan", fillOpacity: 0.38 },
        ),
        path(
          [
            [cx - d, top],
            [cx + d, top],
          ],
          { color: "cyan", width: 2.5 },
        ),
      )
      if (m.labels) out.push(tex(m.labels[i], [cx, y + 24], { size: 18 }))
      m.transition[i].forEach((v, j) => {
        if (v * a && j !== i && t > 0 && t < 1)
          out.push(
            dotAt(
              [
                cx + w * (j - i) * f,
                y - m.scale * (lerp(a, to[j], f) + 0.12 * Math.sin(Math.PI * f)),
              ],
              { radius: 2 + 7 * Math.sqrt(v * a), color: "amber", opacity: Math.sin(Math.PI * f) },
            ),
          )
      })
    })
  }
  return out
}
