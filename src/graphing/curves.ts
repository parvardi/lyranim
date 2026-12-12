import {
  type XY,
  type Bounds,
  TAU,
  lerp,
  mix,
  add,
  scale,
  sub,
  norm,
  unit,
  cis,
  dist,
  inside,
  seq,
  samples,
  count,
  hexMix,
} from "../math.js"
export type Scalar = (x: number, y: number) => number
export type Field = (p: XY) => XY
export type Sampling = {
  tolerance?: number
  depth?: number
  bounds?: Bounds
  seeds?: number
  breaks?: number[]
  budget?: number
}
export function clipSegment(a: XY, b: XY, [l, r, d, u]: Bounds): XY[] {
  let lo = 0,
    hi = 1
  const [x, y] = sub(b, a)
  for (const [p, q] of [
    [-x, a[0] - l],
    [x, r - a[0]],
    [-y, a[1] - d],
    [y, u - a[1]],
  ]) {
    if (p === 0 && q < 0) return []
    if (p < 0) lo = Math.max(lo, q / p)
    if (p > 0) hi = Math.min(hi, q / p)
    if (lo > hi) return []
  }
  return [mix(a, b, lo), mix(a, b, hi)]
}
/** A shared error-controlled tessellator. Unresolved intervals become gaps, never chords across poles. */
export function parametric(f: (t: number) => XY, range: XY, options: Sampling = {}): XY[][] {
  const { tolerance = 0.002, depth = 16, seeds = 16, bounds, breaks = [], budget = 80000 } = options
  count(seeds, 4096)
  count(depth, 30)
  count(budget, 2000000)
  if (!(
    range[1] > range[0] &&
    range.every(Number.isFinite) &&
    tolerance > 0 &&
    Number.isFinite(tolerance)
  ))
    throw RangeError("Invalid sampling interval")
  const out: XY[][] = []
  let run: XY[] = []
  let evaluations = 0
  const sample = (t: number) => {
    if (++evaluations > budget) throw RangeError("Sampling budget exceeded")
    return f(t)
  }
  const gap = () => {
    run = []
  }
  function visit(a: number, b: number, p: XY, q: XY, k: number) {
    const m = (a + b) / 2,
      mid = sample(m),
      extra = sample(lerp(a, b, 0.38196601125))
    const tests = [p, q, mid, extra],
      valid = tests.filter((v) => v.every(Number.isFinite))
    if (!valid.length) {
      gap()
      return
    }
    if (
      bounds &&
      valid.length === 4 &&
      k >= 2 &&
      [0, 1].some(
        (i) =>
          tests.every((v) => v[i] < bounds[2 * i]) || tests.every((v) => v[i] > bounds[2 * i + 1]),
      )
    ) {
      gap()
      return
    }
    // Midpoint alone aliases many periodic curves. Probe also at an irrational fraction.
    if (
      valid.length < 4 ||
      Math.max(dist(mid, mix(p, q, 0.5)), dist(extra, mix(p, q, 0.38196601125))) > tolerance
    ) {
      if (k >= depth || m === a || m === b) {
        gap()
        return
      }
      visit(a, m, p, mid, k + 1)
      visit(m, b, mid, q, k + 1)
      return
    }
    const [s, t] = bounds ? clipSegment(p, q, bounds) : [p, q]
    if (!s) {
      gap()
      return
    }
    if (!run.length || dist(run.at(-1)!, s) > 1e-8) {
      run = [s]
      out.push(run)
    }
    run.push(t)
  }
  const cuts = [
    range[0],
    ...[...new Set(breaks)].filter((t) => t > range[0] && t < range[1]).sort((x, y) => x - y),
    range[1],
  ]
  for (let i = 1; i < cuts.length; i++) {
    gap()
    let a = cuts[i - 1],
      p = sample(a)
    for (let j = 1; j <= seeds; j++) {
      const b = lerp(cuts[i - 1], cuts[i], j / seeds),
        q = sample(b)
      visit(a, b, p, q, 0)
      a = b
      p = q
    }
  }
  return out
}
export const plot = (f: (x: number) => number, range: XY, options: Sampling = {}) =>
  parametric((x) => [x, f(x)], range, options)
export const polar = (f: (t: number) => number, range: XY = [0, TAU], options?: Sampling) =>
  parametric((t) => cis(t, f(t)), range, options)
export function areaBetween(
  f: (x: number) => number,
  g: (x: number) => number,
  range: XY,
  options?: Sampling,
) {
  const a = plot(f, range, options),
    b = plot(g, range, options)
  if (
    a.length !== 1 ||
    b.length !== 1 ||
    [a[0], b[0]].some((p) => p[0][0] !== range[0] || Math.abs(p.at(-1)![0] - range[1]) > 1e-8)
  )
    throw RangeError("Split the integration interval at discontinuities")
  return [...a[0], ...b[0].reverse(), a[0][0]]
}
export type SumMode = "left" | "right" | "midpoint" | "trapezoid" | "lower" | "upper"
/** Supply a range oracle for certified Darboux bounds, e.g. include known stationary points. */
export function riemann(
  f: (x: number) => number,
  [a, b]: XY,
  n: number,
  mode: SumMode = "midpoint",
  extrema?: (l: number, r: number) => XY,
) {
  if (!(b > a && Number.isFinite(b - a))) throw RangeError("Invalid quadrature interval")
  const dx = (b - a) / count(n)
  const cells = seq(n, (i) => {
    const l = a + i * dx,
      r = i === n - 1 ? b : a + (i + 1) * dx
    let y: number, z: number
    if (mode === "lower" || mode === "upper") {
      if (extrema) {
        const [lo, hi] = extrema(l, r)
        if (!(lo <= hi && Number.isFinite(lo) && Number.isFinite(hi)))
          throw RangeError("Invalid extrema")
        y = z = mode === "lower" ? lo : hi
      } else {
        const runs = plot(f, [l, r], { seeds: 4, tolerance: 1e-5 })
        if (
          runs.length !== 1 ||
          runs[0][0][0] !== l ||
          Math.abs(runs[0].at(-1)![0] - r) > 1e-10 * Math.max(1, Math.abs(r))
        )
          throw RangeError("Unresolved cell. Supply an extrema oracle.")
        const select = mode === "lower" ? Math.min : Math.max
        y = z = runs[0].reduce((v, p) => select(v, p[1]), runs[0][0][1])
      }
    } else if (mode === "midpoint") y = z = f((l + r) / 2)
    else if (mode === "right") y = z = f(r)
    else if (mode === "left") z = y = f(l)
    else if (mode === "trapezoid") {
      y = f(l)
      z = f(r)
    } else throw RangeError("Unknown sum method")
    if (!Number.isFinite(y) || !Number.isFinite(z)) throw RangeError("Non-finite quadrature sample")
    return {
      points: [
        [l, 0],
        [l, y],
        [r, z],
        [r, 0],
        [l, 0],
      ] as XY[],
      area: (dx * (y + z)) / 2,
    }
  })
  return { cells, sum: cells.reduce((s, c) => s + c.area, 0) }
}
function lattice(
  [l, r, b, t]: Bounds,
  n: number,
  m: number,
  fn: (p: XY[], i: number, j: number) => void,
) {
  count(n, 1500)
  count(m, 1500)
  const at = (i: number, j: number): XY => [lerp(l, r, i / n), lerp(b, t, j / m)]
  for (let j = 0; j < m; j++)
    for (let i = 0; i < n; i++) fn([at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)], i, j)
}
function root(f: Scalar, a: XY, b: XY, u: number, v: number, cubic: boolean) {
  let t = u / (u - v)
  if (cubic && t > 0 && t < 1) {
    // Cubic Hermite edge interpolant with safeguarded Newton steps.
    const h = 0.0001,
      du = (f(...mix(a, b, h)) - u) / h,
      dv = (v - f(...mix(a, b, 1 - h))) / h
    const A = 2 * (u - v) + du + dv,
      B = 3 * (v - u) - 2 * du - dv
    for (let i = 0; i < 5; i++) {
      const d = (3 * A * t + 2 * B) * t + du
      if (Math.abs(d) < 1e-12) break
      const next = t - (((A * t + B) * t + du) * t + u) / d
      if (!(next >= 0 && next <= 1)) break
      t = next
    }
  }
  return mix(a, b, t)
}
export function implicit(
  fn: Scalar,
  bounds: Bounds,
  n = 80,
  level = 0,
  interpolation: "linear" | "cubic" = "linear",
) {
  const f: Scalar = (x, y) => fn(x, y) - level,
    edges: XY[][] = []
  lattice(bounds, n, n, (p) => {
    const v = p.map((x) => f(...x))
    if (!v.every(Number.isFinite)) return
    const hits: XY[] = []
    v.forEach((u, i) => {
      const j = (i + 1) % 4
      if (u < 0 !== v[j] < 0) hits.push(root(f, p[i], p[j], u, v[j], interpolation === "cubic"))
    })
    // Asymptotic decider resolves the two checkerboard cases.
    if (hits.length === 4 && v[0] * v[2] < v[1] * v[3]) hits.push(hits.shift()!)
    for (let i = 0; i < hits.length; i += 2)
      if (dist(hits[i], hits[i + 1]) > 1e-12) edges.push([hits[i], hits[i + 1]])
  })
  return stitch(edges)
}
function stitch(edges: XY[][]) {
  const key = ([x, y]: XY) => Math.round(x * 1e8) + "," + Math.round(y * 1e8)
  const incident = new Map<string, number[]>(),
    used = new Set<number>()
  edges.forEach((e, i) =>
    e.forEach((p) => {
      const k = key(p)
      if (!incident.has(k)) incident.set(k, [])
      incident.get(k)!.push(i)
    }),
  )
  const result: XY[][] = []
  edges.forEach((e, i) => {
    if (used.has(i)) return
    const run = [...e]
    used.add(i)
    for (let s = 0; s < 2; s++) {
      run.reverse()
      while (true) {
        const k = key(run.at(-1)!),
          j = incident.get(k)!.find((j) => !used.has(j))
        if (j === undefined) break
        used.add(j)
        const [a, b] = edges[j]
        run.push(key(a) === k ? b : a)
      }
    }
    result.push(run)
  })
  return result
}
export const contours = (f: Scalar, bounds: Bounds, levels: number[], n = 80) =>
  levels.map((level) => ({ level, curves: implicit(f, bounds, n, level) }))
export function region(f: Scalar, bounds: Bounds, n = 40) {
  const polygons: XY[][] = []
  lattice(bounds, n, n, (p) => {
    const c = mix(p[0], p[2], 0.5)
    for (let i = 0; i < 4; i++) {
      const triangle = [c, p[i], p[(i + 1) % 4]],
        part: XY[] = []
      const values = triangle.map((p) => f(...p))
      if (!values.every(Number.isFinite)) continue
      triangle.forEach((a, j) => {
        const b = triangle[(j + 1) % 3],
          u = values[j],
          v = values[(j + 1) % 3]
        if (u <= 0) part.push(a)
        if (u <= 0 !== v <= 0) part.push(root(f, a, b, u, v, false))
      })
      if (part.length >= 3) polygons.push(part)
    }
  })
  return polygons
}
export function heatmap(
  f: Scalar,
  bounds: Bounds,
  n = 32,
  m = n,
  palette = (v: number) => hexMix("#14244d", "#44efcf", v),
) {
  const cells: { points: XY[]; value: number; color: string }[] = []
  lattice(bounds, n, m, (points) => {
    const value = f(...mix(points[0], points[2], 0.5))
    cells.push({ points, value, color: palette(value) })
  })
  return cells
}
export function rk4(f: Field, p: XY, h: number) {
  const a = f(p),
    b = f(add(p, scale(a, h / 2))),
    c = f(add(p, scale(b, h / 2))),
    d = f(add(p, scale(c, h)))
  return add(p, scale(add(add(a, d), scale(add(b, c), 2)), h / 6))
}
export function streamplot(f: Field, seeds: XY[], bounds: Bounds, steps = 200, h = 0.02) {
  return seeds.map((seed) => {
    const pts = [seed]
    for (let i = 0; i < count(steps); i++) {
      const p = pts.at(-1)!,
        q = rk4(f, p, h)
      if (!inside(q, bounds) || dist(p, q) < 1e-10) break
      pts.push(q)
    }
    return pts
  })
}
export function vectorField(f: Field, bounds: Bounds, n = 16, m = n) {
  const out: { a: XY; b: XY; speed: number; color: string }[] = [],
    size = 0.8 * Math.min((bounds[1] - bounds[0]) / n, (bounds[3] - bounds[2]) / m)
  lattice(bounds, n, m, (p) => {
    const a = mix(p[0], p[2], 0.5),
      v = f(a),
      speed = norm(v),
      k = Math.tanh(speed)
    if (speed && Number.isFinite(speed))
      out.push({
        a,
        b: add(a, scale(unit(v), size * k)),
        speed,
        color: hexMix("#54d9ff", "#ffc45e", k),
      })
  })
  return out
}
export function fraction(x: number, pi = false, max = 24) {
  const v = pi ? x / Math.PI : x
  let n = Math.round(v),
    d = 1
  for (let i = 2; i <= max; i++)
    if (Math.abs(Math.round(v * i) / i - v) + 1e-10 < Math.abs(n / d - v)) {
      n = Math.round(v * i)
      d = i
    }
  const top = (pi && Math.abs(n) === 1 ? "" : String(Math.abs(n))) + (pi && n ? "\\pi" : "")
  return (n < 0 ? "-" : "") + (d === 1 ? top : "\\frac{" + top + "}{" + d + "}")
}
export function ticks([a, b]: XY, step = 1, mode: "linear" | "pi" | "rational" | "log" = "linear") {
  if (!(step > 0 && a < b) || (mode === "log" && a <= 0)) throw RangeError("Invalid tick range")
  const log = mode === "log",
    s = step * (mode === "pi" ? Math.PI : 1)
  const start = Math.ceil((log ? Math.log10(a) : a) / s - 1e-10),
    end = Math.floor((log ? Math.log10(b) : b) / s + 1e-10)
  if (end < start) return []
  return seq(end - start + 1, (i) => {
    const x = +(s * (start + i)).toPrecision(13)
    return {
      value: log ? 10 ** x : x,
      position: log ? (x - Math.log10(a)) / (Math.log10(b) - Math.log10(a)) : (x - a) / (b - a),
      tex: log ? "10^{" + x + "}" : mode === "linear" ? String(x) : fraction(x, mode === "pi"),
    }
  })
}
export function polarAxes(radius: number, rings = 4, spokes = 12) {
  return {
    rings: seq(rings, (i) => samples(120, (t) => cis(TAU * t, (radius * (i + 1)) / rings))),
    spokes: seq(spokes, (i) => ({
      end: cis((TAU * i) / spokes, radius),
      tex: fraction((TAU * i) / spokes, true),
    })),
  }
}
