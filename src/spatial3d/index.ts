import {
  type XY,
  type XYZ,
  type Bounds,
  TAU,
  seq,
  samples,
  lerp,
  clamp,
  hexMix,
  count,
} from "../math.js"
import {
  type SphericalTriangle,
  add3,
  scale3,
  unit3,
  cross3,
  dot3,
  greatCircle,
} from "../geometry/index.js"
export type Camera = {
  phi: number
  theta: number
  gamma: number
  focal: number
  projection: "orthographic" | "perspective"
}
export type Face = { vertices: XYZ[]; color: string; wire?: string }
export type Projection = { points: XY[]; depth: number; fill: string; stroke?: string }
export const camera: Camera = {
  phi: 0.52,
  theta: 0.7,
  gamma: 0,
  focal: 6,
  projection: "orthographic",
}
export function orbitCamera(from: Partial<Camera>, to: Partial<Camera>, t: number): Camera {
  const a = { ...camera, ...from },
    b = { ...a, ...to }
  return {
    ...a,
    projection: t === 1 ? b.projection : a.projection,
    phi: lerp(a.phi, b.phi, t),
    theta: lerp(a.theta, b.theta, t),
    gamma: lerp(a.gamma, b.gamma, t),
    focal: lerp(a.focal, b.focal, t),
  }
}
const delta = (a: XYZ, b: XYZ) => add3(a, scale3(b, -1))
export function surface(
  f: (u: number, v: number) => XYZ,
  [l, r, b, t]: Bounds,
  n = 28,
  m = 20,
  color = "#38d8d3",
  wire = "#152843",
) {
  const points = seq(count(n, 512) + 1, (i) =>
    seq(count(m, 512) + 1, (j) => f(lerp(l, r, i / n), lerp(b, t, j / m))),
  )
  return seq(n, (i) =>
    seq(m, (j) => ({
      vertices: [points[i][j], points[i + 1][j], points[i + 1][j + 1], points[i][j + 1]],
      color,
      wire,
    })),
  ).flat()
}
export const heightField = (
  f: (x: number, y: number) => number,
  bounds: Bounds,
  n = 28,
  m = n,
  color?: string,
) => surface((x, y) => [x, y, f(x, y)], bounds, n, m, color)
export const torus = (R = 1, r = 0.4, n = 36, m = 18) =>
  surface(
    (u, v) => [
      (R + r * Math.cos(v)) * Math.cos(u),
      (R + r * Math.cos(v)) * Math.sin(u),
      r * Math.sin(v),
    ],
    [0, TAU, 0, TAU],
    n,
    m,
  )
export function fluxLine(R: number, r: number, p: number, q: number, phase = 0) {
  return samples(360, (t) => {
    const a = TAU * t * p,
      b = TAU * t * q + phase
    return [
      (R + r * Math.cos(b)) * Math.cos(a),
      (R + r * Math.cos(b)) * Math.sin(a),
      r * Math.sin(b),
    ] as XYZ
  })
}
export function tangentPlane(f: (x: number, y: number) => number, [x, y]: XY, r = 0.5, h = 1e-5) {
  const u = (f(x + h, y) - f(x - h, y)) / (2 * h),
    v = (f(x, y + h) - f(x, y - h)) / (2 * h)
  return heightField(
    (a, b) => f(x, y) + u * (a - x) + v * (b - y),
    [x - r, x + r, y - r, y + r],
    1,
    1,
    "#ffc76b",
  )[0]
}
export function levelSlice(faces: Face[], z: number) {
  return faces.flatMap(({ vertices: v }) => {
    const pts: XYZ[] = []
    v.forEach((a, i) => {
      const b = v[(i + 1) % v.length]
      if (a[2] < z !== b[2] < z) pts.push(add3(a, scale3(delta(b, a), (z - a[2]) / (b[2] - a[2]))))
    })
    return pts.length === 4 ? [pts.slice(0, 2), pts.slice(2)] : pts.length === 2 ? [pts] : []
  })
}
export const polyhedron = (vertices: XYZ[], indices: number[][], color = "#74bcfe"): Face[] =>
  indices.map((face) => ({ vertices: face.map((i) => vertices[i]), color, wire: "#17223c" }))
export function crystalLattice(
  basis: XYZ[] = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ],
  n = 1,
) {
  const [a, b, c] = basis
  const p = (i: number, j: number, k: number) =>
    add3(add3(scale3(a, i - n / 2), scale3(b, j - n / 2)), scale3(c, k - n / 2))
  const atoms: XYZ[] = [],
    bonds: XYZ[][] = []
  for (let i = 0; i <= count(n, 32); i++)
    for (let j = 0; j <= n; j++)
      for (let k = 0; k <= n; k++) {
        const u = p(i, j, k)
        atoms.push(u)
        if (i < n) bonds.push([u, p(i + 1, j, k)])
        if (j < n) bonds.push([u, p(i, j + 1, k)])
        if (k < n) bonds.push([u, p(i, j, k + 1)])
      }
  return { atoms, bonds }
}
export class ThreeDStage {
  camera: Camera
  light: XYZ = unit3([-0.4, -0.5, 1])
  constructor(
    view: Partial<Camera> = {},
    public center: XY = [480, 270],
    public zoom = 120,
  ) {
    this.camera = { ...camera, ...view }
  }
  orbit(dx: number, dy: number) {
    this.camera.theta += dx * 0.008
    this.camera.phi = clamp(this.camera.phi + dy * 0.008, -Math.PI / 2, Math.PI / 2)
    return this
  }
  project([x, y, z]: XYZ) {
    const { phi, theta, gamma, focal, projection } = this.camera
    const a = x * Math.cos(theta) - y * Math.sin(theta),
      b = x * Math.sin(theta) + y * Math.cos(theta)
    const h = z * Math.cos(phi) - b * Math.sin(phi),
      depth = b * Math.cos(phi) + z * Math.sin(phi)
    if (projection === "perspective" && depth >= focal) throw RangeError("Point behind camera")
    const s = this.zoom * (projection === "perspective" ? focal / (focal - depth) : 1)
    const p: XY = [
      this.center[0] + s * (a * Math.cos(gamma) - h * Math.sin(gamma)),
      this.center[1] - s * (a * Math.sin(gamma) + h * Math.cos(gamma)),
    ]
    return { p, depth }
  }
  vector(v: XYZ, origin: XYZ = [0, 0, 0]) {
    return [this.project(origin).p, this.project(add3(origin, v)).p]
  }
  axes(length = 1) {
    return (
      [
        [length, 0, 0],
        [0, length, 0],
        [0, 0, length],
      ] as XYZ[]
    ).map((v) => this.vector(v))
  }
  mesh(faces: Face[]): Projection[] {
    return faces
      .map(({ vertices, color, wire }) => {
        const v = vertices.map((p) => this.project(p)),
          [a, b, c] = vertices
        const normal = cross3(delta(b, a), delta(c, a))
        const d = Math.hypot(...normal) ? Math.abs(dot3(unit3(normal), this.light)) : 0
        const fill = hexMix(hexMix("#0a1633", color, 0.26 + 0.7 * d), "#ffffff", 0.32 * d ** 12)
        return {
          points: v.map((q) => q.p),
          depth: v.reduce((s, w) => s + w.depth, 0) / v.length,
          fill,
          stroke: wire,
        }
      })
      .sort((a, b) => a.depth - b.depth)
  }
  paint(ctx: CanvasRenderingContext2D, faces: Face[]) {
    for (const f of this.mesh(faces)) {
      ctx.beginPath()
      f.points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
      ctx.closePath()
      ctx.fillStyle = f.fill
      ctx.fill()
      if (f.stroke) {
        ctx.strokeStyle = f.stroke
        ctx.stroke()
      }
    }
  }
  sphericalTriangle(tri: SphericalTriangle) {
    const rim = this.camera.projection === "perspective" ? 1 / this.camera.focal : 0
    const arcs = tri.flatMap((p, i) => {
      const groups: { back: boolean; points: XY[] }[] = []
      for (const q of greatCircle(p, tri[(i + 1) % 3])) {
        const { depth, p } = this.project(q),
          back = depth < rim,
          prev = groups.at(-1)
        if (!prev || back !== prev.back)
          groups.push({ back, points: prev ? [prev.points.at(-1)!] : [] })
        groups.at(-1)!.points.push(p)
      }
      return groups
    })
    const radius = this.zoom / Math.sqrt(1 - rim * rim)
    return { radius, arcs, shade: arcs.flatMap((g) => g.points) }
  }
}
