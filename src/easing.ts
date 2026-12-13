import { clamp, lerp } from "./math.js"
export type Rate = (t: number) => number
export const linear: Rate = (t) => t
export const smooth: Rate = (t) => t * t * t * (10 + t * (6 * t - 15))
export function bezier(...ordinates: number[]): Rate {
  if (ordinates.length < 2) throw RangeError("Two or more ordinates required")
  return (t) => {
    const v = ordinates.slice()
    for (let n = v.length - 1; n > 0; n--)
      for (let i = 0; i < n; i++) v[i] = lerp(v[i], v[i + 1], t)
    return v[0]
  }
}
export const thereAndBack: Rate = (t) => smooth(1 - Math.abs(2 * t - 1))
export const rushInto: Rate = (t) => 2 * smooth(t / 2)
export const rushFrom: Rate = (t) => 2 * smooth(0.5 + t / 2) - 1
export const runningStart = bezier(0, 0, -0.45, 0.4, 1, 1)
export const wiggle: Rate = (t) => thereAndBack(t) * Math.sin(6 * Math.PI * t)
export const spring: Rate = (t) => (1 - (1 + 9 * t) * Math.exp(-9 * t)) / (1 - 10 * Math.exp(-9))
export const rates = {
  linear,
  smooth,
  thereAndBack,
  rushInto,
  rushFrom,
  runningStart,
  wiggle,
  spring,
}
export type Ease = keyof typeof rates | number[]
export function ease(e: Ease = "smooth", t: number) {
  return (Array.isArray(e) ? bezier(...e) : rates[e])(clamp(t))
}

/** Exact solution of x''+2ωx'+ω²(x−goal)=0 for a stationary target.
 * Retarget by passing the returned position and velocity to the next step. */
export function criticallyDampedSpring(
  value: number,
  velocity: number,
  target: number,
  dt: number,
  omega = 32,
) {
  if (!(dt >= 0 && omega > 0 && [value, velocity, target, dt, omega].every(Number.isFinite)))
    throw RangeError("Invalid spring")
  if (!dt) return { value, velocity }
  const d = value - target,
    b = velocity + omega * d,
    k = Math.exp(-omega * dt)
  if (!k) return { value: target, velocity: 0 }
  return { value: target + (d + b * dt) * k, velocity: (velocity - omega * b * dt) * k }
}

export class SpringTrack {
  target: number
  constructor(
    public value: number,
    public velocity = 0,
    public omega = 32,
  ) {
    this.target = value
    criticallyDampedSpring(value, velocity, value, 0, omega)
  }
  retarget(goal: number) {
    if (!Number.isFinite(goal)) throw RangeError("Invalid target")
    this.target = goal
    return this
  }
  advance(seconds: number) {
    const p = criticallyDampedSpring(this.value, this.velocity, this.target, seconds, this.omega)
    this.value = p.value
    this.velocity = p.velocity
    return this.value
  }
  get settled() {
    return Math.abs(this.value - this.target) + Math.abs(this.velocity) / this.omega < 1e-6
  }
}
