import { type XY, TAU, finite, seq, clamp, cis, hexMix, dot } from "../math.js"
import { fourierTransform } from "./fourier.js"

type Wave = { speed?: number }
type Heat = { diffusivity?: number }
type Quantum = { hbar?: number; mass?: number }
type Space = { size?: XY; laplacian?: "spectral" | "lattice" }
export type Evolution = Space &
  Wave &
  Heat &
  Quantum & { equation: "wave" | "heat" | "quantum"; velocity?: number[][] }
export type Quantity = "real" | "imaginary" | "density" | "modulus"
type Line = { length?: number; laplacian?: Space["laplacian"] }
type Grid = XY[][]

function transform(a: Grid, inverse = false) {
  const b = a.map((row) => fourierTransform(row, inverse))
  if (a.length === 1) return b
  const cols = seq(b[0].length, (i) =>
    fourierTransform(
      b.map((row) => row[i]),
      inverse,
    ),
  )
  return b.map((row, j) => row.map((_, i) => cols[i][j]))
}
function complex(data: number[][], imaginary?: number[][]): Grid {
  if (
    imaginary &&
    (imaginary.length !== data.length || imaginary.some((r, i) => r.length !== data[i].length))
  )
    throw RangeError("Incompatible field shape")
  return data.map((row, j) => row.map((v, i): XY => [v, imaginary?.[j][i] ?? 0]))
}
export function scalarComponent(p: XY, quantity: Quantity = "real") {
  return quantity === "density"
    ? dot(p, p)
    : quantity === "modulus"
      ? Math.hypot(...p)
      : quantity === "imaginary"
        ? p[1]
        : p[0]
}
const real = (g: Grid) => g.map((row) => row.map((p) => p[0]))
function wavenumber(i: number, n: number, l: number, kind: Space["laplacian"]) {
  const k = Math.min(i, n - i)
  return kind === "lattice" ? (2 * n * Math.sin((Math.PI * k) / n)) / l : (TAU * k) / l
}

/** Infinite-time sampling of a finite periodic Fourier expansion. The
 * second index advances along x. Samples exclude the repeated endpoint. */
export function periodicField(initial: Grid, options: Evolution) {
  const m = initial.length,
    n = initial[0]?.length
  const {
    size: [lx, ly] = [TAU, TAU],
    velocity,
    speed = 1,
    diffusivity = 1,
    hbar = 1,
    mass = 1,
    laplacian,
    equation,
  } = options
  finite(lx, ly, speed, diffusivity, hbar, mass)
  if (
    !n ||
    !m ||
    m * n > 1048576 ||
    initial.some((r) => r.length !== n || r.some((v) => v.length !== 2)) ||
    (velocity && (velocity.length !== m || velocity.some((r) => r.length !== n))) ||
    lx <= 0 ||
    ly <= 0 ||
    speed < 0 ||
    diffusivity < 0 ||
    mass <= 0 ||
    hbar <= 0 ||
    !["wave", "heat", "quantum"].includes(equation)
  )
    throw RangeError("Invalid periodic field")
  const base = transform(initial),
    slope = velocity ? transform(complex(velocity)) : undefined
  const x = seq(n, (i) => wavenumber(i, n, lx, laplacian) ** 2),
    y = seq(m, (i) => wavenumber(i, m, ly, laplacian) ** 2)
  const rates = y.map((v) =>
    x.map((u) =>
      equation === "heat"
        ? -diffusivity * (v + u)
        : equation === "wave"
          ? speed * Math.sqrt(v + u)
          : (-hbar * (v + u)) / (2 * mass),
    ),
  )
  return (time: number, columns = n) => {
    finite(time)
    if (equation === "heat" && time < 0) throw RangeError("The heat equation runs forward")
    const modes = base.map((row, j) =>
      row.map(([a, b], i): XY => {
        const omega = rates[j][i],
          phase = omega * time
        if (equation === "heat") {
          const k = Math.exp(phase)
          return [k * a, k * b]
        }
        const c = Math.cos(phase),
          s = Math.sin(phase)
        if (equation === "quantum") return [a * c - b * s, a * s + b * c]
        const scale = omega ? s / omega : time,
          v = slope?.[j][i]
        return [a * c + (v?.[0] ?? 0) * scale, b * c + (v?.[1] ?? 0) * scale]
      }),
    )
    if (columns === n) return transform(modes, true)
    if (!Number.isSafeInteger(columns) || columns < n || columns > 65536 || columns * m > 1048576)
      throw RangeError("Invalid spectral interpolation size")
    // Split the even Nyquist coefficient between the two symmetric bins.
    return transform(
      modes.map((row) =>
        seq(columns, (i): XY => {
          const k = i <= n / 2 ? i : i - columns
          if (Math.abs(k) > n / 2) return [0, 0]
          const v = row[k < 0 ? n + k : k]
          return Math.abs(k) === n / 2 ? [v[0] / 2, v[1] / 2] : v
        }),
      ),
      true,
    )
  }
}
export function waveField1D(
  initial: number[],
  time: number,
  options: Wave & Line & { velocity?: number[] } = {},
) {
  const { velocity, length = TAU, ...rest } = options
  return real(
    periodicField(complex([initial]), {
      ...rest,
      equation: "wave",
      size: [length, 1],
      velocity: velocity ? [velocity] : undefined,
    })(time),
  )[0]
}
export function waveField2D(
  initial: number[][],
  time: number,
  options: Wave & Space & { velocity?: number[][] } = {},
) {
  return real(periodicField(complex(initial), { ...options, equation: "wave" })(time))
}
export function heatDiffusion1D(initial: number[], time: number, options: Heat & Line = {}) {
  return real(
    periodicField(complex([initial]), {
      ...options,
      equation: "heat",
      size: [options.length ?? TAU, 1],
    })(time),
  )[0]
}
export function heatDiffusion2D(initial: number[][], time: number, options: Heat & Space = {}) {
  return real(periodicField(complex(initial), { ...options, equation: "heat" })(time))
}
export function schrodinger1D(initial: XY[], time: number, options: Quantum & Line = {}) {
  return periodicField([initial], {
    ...options,
    equation: "quantum",
    size: [options.length ?? TAU, 1],
  })(time)[0]
}
export function schrodinger2D(initial: Grid, time: number, options: Quantum & Space = {}) {
  return periodicField(initial, { ...options, equation: "quantum" })(time)
}
export type PacketOptions = Quantum & { sigma?: number; center?: number; waveNumber?: number }
/** A normalized freely propagating Gaussian on the real line. sigma is
 * the initial standard deviation of |ψ|², not of its amplitude. */
export function quantumPacket(
  x: number,
  t: number,
  { sigma = 1, center = 0, waveNumber: k = 0, hbar = 1, mass = 1 }: PacketOptions = {},
) {
  finite(x, t, sigma, center, k, hbar, mass)
  if (sigma <= 0 || hbar <= 0 || mass <= 0) throw RangeError("Invalid wave packet")
  const v = (hbar * k) / mass,
    mean = center + v * t,
    tau = (hbar * t) / (2 * mass * sigma ** 2)
  const deviation = sigma * Math.hypot(1, tau),
    d = (x - mean) / deviation
  const density = Math.exp(-0.5 * d * d) / (Math.sqrt(TAU) * deviation)
  const phase = k * (x - center - 0.5 * v * t) + 0.25 * tau * d * d - 0.5 * Math.atan(tau)
  const psi = cis(phase, Math.sqrt(density))
  return { psi, density, phase, mean, deviation }
}
export function quantumPacket2D(
  [x, y]: XY,
  t: number,
  options: Quantum & { sigma?: XY; center?: XY; waveVector?: XY } = {},
) {
  const component = (x: number, i: number) =>
    quantumPacket(x, t, {
      sigma: options.sigma?.[i],
      center: options.center?.[i],
      waveNumber: options.waveVector?.[i],
      mass: options.mass,
      hbar: options.hbar,
    })
  const a = component(x, 0),
    b = component(y, 1),
    density = a.density * b.density,
    phase = a.phase + b.phase
  return {
    psi: cis(phase, Math.sqrt(density)),
    density,
    phase,
    mean: [a.mean, b.mean] as XY,
    deviation: [a.deviation, b.deviation] as XY,
  }
}
export type FieldSpec = Evolution & {
  initial: number[][]
  imaginary?: number[][]
  quantity?: Quantity
  horizon: number
}
type HeatColors = [string, string, ...string[]]
export type FieldMotion = FieldSpec & {
  limits: XY
  palette?: HeatColors
  timing: import("../tape.js").Timing
  slider?: string
}
export function validateField(m: FieldSpec) {
  const n = m.initial?.[0]?.length,
    h = m.initial?.length
  const matches = (g: number[][]) =>
    Array.isArray(g) &&
    g.length === h &&
    g.every((row) => Array.isArray(row) && row.length === n && row.every(Number.isFinite))
  if (
    !(
      Number.isSafeInteger(n) &&
      n >= 2 &&
      n <= (h === 1 ? 8192 : 256) &&
      h >= 1 &&
      h <= 256 &&
      matches(m.initial)
    ) ||
    (m.imaginary !== undefined && !matches(m.imaginary)) ||
    (m.velocity !== undefined && !matches(m.velocity)) ||
    !(Number.isFinite(m.horizon) && m.horizon > 0) ||
    !["heat", "wave", "quantum"].includes(m.equation) ||
    (m.quantity !== undefined &&
      !["real", "imaginary", "density", "modulus"].includes(m.quantity)) ||
    (m.laplacian !== undefined && !["spectral", "lattice"].includes(m.laplacian)) ||
    (m.size !== undefined &&
      (!Array.isArray(m.size) ||
        m.size.length !== 2 ||
        !m.size.every((x) => Number.isFinite(x) && x > 0))) ||
    [m.speed, m.diffusivity].some((q) => q !== undefined && !(Number.isFinite(q) && q >= 0)) ||
    [m.hbar, m.mass].some((q) => q !== undefined && !(Number.isFinite(q) && q > 0))
  )
    throw RangeError("Invalid field evolution")
}
const solvers = new WeakMap<FieldSpec, ReturnType<typeof periodicField>>()
export function fieldValues(spec: FieldSpec, t: number, columns?: number) {
  let fn = solvers.get(spec)
  if (!fn) {
    validateField(spec)
    solvers.set(spec, (fn = periodicField(complex(spec.initial, spec.imaginary), spec)))
  }
  const q = spec.quantity ?? (spec.equation === "quantum" ? "density" : "real")
  return fn(spec.horizon * clamp(t), columns).map((row) => row.map((p) => scalarComponent(p, q)))
}
const ramps = new WeakMap<FieldMotion, string[]>()
export function validatePalette(spec: FieldMotion) {
  const [a, b] = spec.limits,
    p = spec.palette ?? ["#111A36", "#394D96", "#21BCC4", "#FFDB87"]
  if (
    !Number.isFinite(b - a) ||
    b <= a ||
    !Array.isArray(p) ||
    p.length < 2 ||
    p.length > 64 ||
    p.some((c) => !/^#[\da-f]{6}$/i.test(c))
  )
    throw RangeError("Invalid color scale")
  return p
}
export function fieldColors(spec: FieldMotion, t: number) {
  const p = validatePalette(spec),
    [a, b] = spec.limits
  let ramp = ramps.get(spec)
  if (!ramp) {
    ramp = seq(1025, (i) => {
      const f = (i * (p.length - 1)) / 1024,
        j = Math.min(p.length - 2, Math.floor(f))
      return hexMix(p[j], p[j + 1], f - j)
    })
    ramps.set(spec, ramp)
  }
  const rows = fieldValues(spec, t).map((row) => {
    const colors = row.map((v) => ramp![Math.round(clamp((v - a) / (b - a)) * 1024)])
    colors.push(colors[0])
    return colors
  })
  rows.push([...rows[0]])
  return rows
}
