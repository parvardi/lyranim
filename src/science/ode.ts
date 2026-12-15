import { type XY, type Bounds, clamp, finite, inside, count } from "../math.js"

export type Derivative = (time: number, state: number[]) => number[]
export type RK45Options = {
  rtol?: number
  atol?: number
  initialStep?: number
  minStep?: number
  maxStep?: number
  maxSteps?: number
  /** Stop at the first sign change. An event at the initial point is ignored. */
  event?: (time: number, state: number[]) => number
}
const nodes = [1 / 5, 3 / 10, 4 / 5, 8 / 9, 1, 1]
const rows = [
  [1 / 5],
  [3 / 40, 9 / 40],
  [44 / 45, -56 / 15, 32 / 9],
  [19372 / 6561, -25360 / 2187, 64448 / 6561, -212 / 729],
  [9017 / 3168, -355 / 33, 46732 / 5247, 49 / 176, -5103 / 18656],
  [35 / 384, 0, 500 / 1113, 125 / 192, -2187 / 6784, 11 / 84],
]
const error = [71 / 57600, 0, -71 / 16695, 71 / 1920, -17253 / 339200, 22 / 525, -1 / 40]
// Shampine's fourth-order continuous extension of the Dormand–Prince pair.
const dense = [
  -12715105075 / 11282082432,
  0,
  87487479700 / 32700410799,
  -10690763975 / 1880347072,
  701980252875 / 199316789632,
  -1453857185 / 822651844,
  69997945 / 29380423,
]
type Step = { h: number; delta: number[]; left: number[]; right: number[]; correction: number[] }
function interpolate(y: number[], step: Step, f: number) {
  const g = 1 - f
  return y.map(
    (v, i) =>
      v + f * (step.delta[i] + g * (step.left[i] + f * (step.right[i] + g * step.correction[i]))),
  )
}

// Use the same sequence of binary64 operations as Python's _inverse_fifth_root.
// Scaling by 2^5 is exact even for subnormals. One literal seed per octave
// keeps the initial error below 7.2% before six Newton iterations.
function inverseFifthRoot(x: number) {
  if (x === 0) return Infinity
  let factor = 1
  while (x < 0.5) {
    x *= 32
    factor *= 2
  }
  while (x >= 16) {
    x /= 32
    factor /= 2
  }
  let r = x < 1 ? 1.0718 : x < 2 ? 0.933 : x < 4 ? 0.8123 : x < 8 ? 0.7071 : 0.6156
  for (let i = 0; i < 6; i++) {
    const square = r * r
    r = (r * (6 - x * (square * square * r))) / 5
  }
  return r * factor
}

/** Adaptive nonstiff IVP integrator. Internal steps depend on the error
 * tolerances alone. Sampling more video frames never changes an orbit. */
export function rk45Trajectory(
  f: Derivative,
  initial: number[],
  span: number | XY,
  options: RK45Options = {},
) {
  const [start, end] = typeof span === "number" ? [0, span] : span
  const range = Math.abs(end - start),
    direction = Math.sign(end - start)
  const {
    rtol = 1e-7,
    atol = 1e-9,
    minStep = 0,
    maxStep = range || 1,
    initialStep = Math.min(maxStep, (range || 1) / 64),
    maxSteps = 100000,
    event,
  } = options
  const n = initial.length
  if (!n || n > 512) throw RangeError("Invalid state dimension")
  finite(start, end, range, rtol, atol, minStep, maxStep, initialStep, ...initial)
  if (
    rtol < 0 ||
    atol <= 0 ||
    minStep < 0 ||
    maxStep <= 0 ||
    minStep > maxStep ||
    initialStep <= 0 ||
    !Number.isInteger(maxSteps) ||
    maxSteps <= 0 ||
    maxSteps > 1000000
  )
    throw RangeError("Invalid RK45 controls")
  const times = [start],
    states = [initial.slice()],
    steps: Step[] = []
  let t = start,
    y = states[0],
    size = clamp(initialStep, minStep, maxStep),
    rejected = 0,
    evaluations = 0,
    stopped = false
  const evalF = (t: number, p: number[]) => {
    const v = f(t, p.slice())
    evaluations++
    if (v.length !== n || !v.every(Number.isFinite)) throw RangeError("Invalid derivative")
    return v.slice()
  }
  const value = (time: number, z: number[]) => {
    const v = event ? event(time, z.slice()) : 1
    finite(v)
    return v
  }
  let first = direction ? evalF(t, y) : [],
    last = value(t, y),
    retry = false
  while ((end - t) * direction > 0) {
    if (steps.length + rejected >= maxSteps || steps.length * n >= 2000000)
      throw RangeError("RK45 step budget exceeded")
    const final = size >= Math.abs(end - t)
    const h = final ? end - t : direction * size
    if (t + h === t || (!final && size < minStep)) throw RangeError("RK45 cannot achieve tolerance")
    const slopes = [first]
    const combine = (coeff: number[], i: number) => {
      let sum = 0
      for (let j = 0; j < coeff.length; j++) sum += coeff[j] * slopes[j][i]
      return h * sum
    }
    let next = y
    for (let j = 0; j < 6; j++) {
      next = y.map((v, i) => v + combine(rows[j], i))
      slopes.push(evalF(t + h * nodes[j], next))
    }
    let sq = 0
    for (let i = 0; i < n; i++) {
      const scaled = combine(error, i) / (atol + rtol * Math.max(Math.abs(y[i]), Math.abs(next[i])))
      sq += scaled * scaled
    }
    const ratio = Math.sqrt(sq / n)
    if (!Number.isFinite(ratio) || !next.every(Number.isFinite))
      throw RangeError("Non-finite RK45 step")
    const factor = clamp(0.9 * inverseFifthRoot(ratio), 0.2, retry ? 1 : 8)
    if (ratio > 1) {
      rejected++
      if (Math.abs(h) <= minStep) throw RangeError("RK45 minimum step reached")
      size = Math.max(minStep, Math.abs(h) * factor)
      retry = true
      continue
    }
    const delta = y.map((v, i) => next[i] - v)
    const left = delta.map((d, i) => h * slopes[0][i] - d)
    const right = delta.map((d, i) => d - h * slopes[6][i] - left[i])
    const step = { h, delta, left, right, correction: y.map((_, i) => combine(dense, i)) }
    let time = final ? end : t + h
    const v = value(time, next)
    if (event && last !== 0 && (v === 0 || v < 0 !== last < 0)) {
      let lo = 0,
        hi = 1
      for (let j = 0; j < 54; j++) {
        const d = (lo + hi) / 2,
          z = value(t + d * h, interpolate(y, step, d))
        if (z === 0) {
          lo = hi = d
          break
        }
        if (z < 0 === last < 0) lo = d
        else hi = d
      }
      const k = (lo + hi) / 2
      time = t + k * h
      next = interpolate(y, step, k)
      stopped = true
    }
    steps.push(step)
    times.push(time)
    states.push(next)
    if (stopped) break
    t = time
    y = next
    first = slopes[6]
    last = v
    size = clamp(Math.abs(h) * factor, minStep, maxStep)
    retry = false
  }
  const at = (time: number) => {
    finite(time)
    if ((time - start) * direction <= 0) return states[0].slice()
    if ((time - times.at(-1)!) * direction >= 0) return states.at(-1)!.slice()
    let i = 0,
      j = times.length - 1
    while (j - i > 1) {
      const m = (i + j) >> 1
      if ((time - times[m]) * direction >= 0) i = m
      else j = m
    }
    return interpolate(states[i], steps[i], (time - times[i]) / steps[i].h)
  }
  const sample = (n: number) => {
    const span = times.at(-1)! - start
    return Array.from({ length: count(n) + 1 }, (_, i) =>
      at(start + (Number.isFinite(span * i) ? (span * i) / n : span * (i / n))),
    )
  }
  return { times, states, at, sample, accepted: steps.length, rejected, evaluations, stopped }
}

export const lorenz = (_t: number, [x, y, z]: number[], sigma = 10, rho = 28, beta = 8 / 3) => [
  sigma * (y - x),
  x * (rho - z) - y,
  x * y - beta * z,
]
export const pendulum = (_t: number, [angle, v]: number[], gOverL = 1, damping = 0) => [
  v,
  -gOverL * Math.sin(angle) - damping * v,
]
export const lotkaVolterra = (
  _t: number,
  [x, y]: number[],
  alpha = 1.5,
  beta = 1,
  delta = 1,
  gamma = 3,
) => [x * (alpha - beta * y), y * (delta * x - gamma)]
export const vanDerPol = (_t: number, [x, v]: number[], mu = 1) => [v, mu * (1 - x * x) * v - x]
export const odeSystems = { lorenz, pendulum, lotkaVolterra, vanDerPol }
export type SystemName = keyof typeof odeSystems

export const boundaryDistance = ([l, r, b, t]: Bounds, [x, y]: number[]) =>
  Math.min(x - l, r - x, y - b, t - y)
/** Planar vector field convention matches v1 streamplot. Integrate both
 * time directions and retain seed order when several curves are requested. */
export function odeStreamplot(
  field: (p: XY, t: number) => XY,
  seeds: XY[],
  bounds: Bounds,
  options: Omit<RK45Options, "event"> & {
    duration?: number
    direction?: "both" | "forward" | "backward"
    samples?: number
  } = {},
) {
  const { duration = 6, direction = "both", samples: n = 160 } = options
  finite(...bounds, duration)
  if (duration <= 0 || bounds[1] <= bounds[0] || bounds[3] <= bounds[2])
    throw RangeError("Invalid phase window")
  return seeds.map((seed) => {
    if (!inside(seed, bounds)) throw RangeError("Seed outside phase window")
    function run(sign: number) {
      const v = field(seed, 0)
      finite(...v)
      if (
        boundaryDistance(bounds, seed) === 0 &&
        !inside([seed[0] + v[0] * sign * 1e-9, seed[1] + v[1] * sign * 1e-9], bounds)
      )
        return [seed]
      const s = rk45Trajectory((t, [x, y]) => field([x, y], t), seed, duration * sign, {
        maxStep: duration / 32,
        ...options,
        event: (_, p) => boundaryDistance(bounds, p),
      })
      if (s.states.every((z) => z[0] === seed[0] && z[1] === seed[1])) return [seed]
      return s
        .sample(n)
        .map(([x, y]): XY => [clamp(x, bounds[0], bounds[1]), clamp(y, bounds[2], bounds[3])])
    }
    if (direction === "forward") return run(1)
    if (direction === "backward") return run(-1)
    return [...run(-1).reverse().slice(0, -1), ...run(1)]
  })
}
