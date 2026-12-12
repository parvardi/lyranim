import { type XY, type XYZ, sub, cross, mix, lerp, finite } from "../math.js"
import { type View, type VisibilitySpan, appendSpan, knots } from "./visibility.js"
import type { Face } from "./index.js"

/** A viewport-local depth buffer for a triangulated parametric mesh.
 * Depth is linear in screen coordinates after the reciprocal perspective
 * transform. The capture is immutable with respect to later camera orbits. */
export class DepthBuffer {
  readonly width: number
  readonly height: number
  readonly scale: number
  private readonly near: Float64Array
  private readonly project: View["project"]
  private readonly focal: number
  constructor(
    stage: View,
    faces: Face[],
    options: { width?: number; height?: number; scale?: number } = {},
  ) {
    const { width = 960, height = 540, scale = 1 } = options
    finite(width, height, scale)
    if (!(width > 0 && height > 0 && scale > 0)) throw RangeError("Invalid viewport")
    this.width = Math.ceil(width * scale)
    this.height = Math.ceil(height * scale)
    this.scale = scale
    if (this.width * this.height > 16777216) throw RangeError("Depth viewport budget exceeded")
    this.near = new Float64Array(this.width * this.height).fill(-Infinity)
    this.project = stage.project.bind({
      camera: { ...stage.camera },
      center: [...stage.center],
      zoom: stage.zoom,
    })
    this.focal = stage.camera.projection === "perspective" ? stage.camera.focal : 0
    for (const { vertices } of faces) {
      const v = vertices.map((p) => this.project(p))
      for (let i = 2; i < v.length; i++) {
        const tri = [v[0], v[i - 1], v[i]]
        const [a, b, c] = tri.map(({ p: [x, y] }): XY => [x * scale, y * scale])
        const [z, u, w] = tri.map(({ depth }) => this.code(depth))
        const e = sub(b, a),
          f = sub(c, a),
          det = cross(e, f)
        if (Math.abs(det) < 1e-14) continue
        const l = Math.max(0, Math.ceil(Math.min(a[0], b[0], c[0]) - 0.5))
        const r = Math.min(this.width - 1, Math.floor(Math.max(a[0], b[0], c[0]) - 0.5))
        const lo = Math.max(0, Math.ceil(Math.min(a[1], b[1], c[1]) - 0.5))
        const hi = Math.min(this.height - 1, Math.floor(Math.max(a[1], b[1], c[1]) - 0.5))
        for (let y = lo; y <= hi; y++)
          for (let x = l; x <= r; x++) {
            const dx = x + 0.5 - a[0],
              dy = y + 0.5 - a[1]
            const s = (dx * f[1] - dy * f[0]) / det,
              t = (dy * e[0] - dx * e[1]) / det
            if (s >= -1e-10 && t >= -1e-10 && s + t <= 1 + 1e-10) {
              const index = y * this.width + x
              this.near[index] = Math.max(this.near[index], z + s * (u - z) + t * (w - z))
            }
          }
      }
    }
  }
  private code(z: number) {
    return this.focal ? 1 / (this.focal - z) : z
  }
  private read([x, y]: XY) {
    const i = Math.floor(x * this.scale),
      j = Math.floor(y * this.scale)
    return i < 0 || i >= this.width || j < 0 || j >= this.height
      ? -Infinity
      : this.near[j * this.width + i]
  }
  depthAt(p: XY) {
    const z = this.read(p)
    return !this.focal || z === -Infinity ? z : this.focal - 1 / z
  }
  back(p: XYZ, bias = 1e-7) {
    const q = this.project(p)
    return q.depth + bias < this.depthAt(q.p)
  }
  /** Visit every crossed pixel boundary. Split again inside the cell if
   * the projected edge changes sides of that cell's sample depth. */
  split(points: XYZ[], bias = 1e-7) {
    const n = points.length - 1,
      result: VisibilitySpan[] = []
    if (!n)
      return [
        { from: 0, to: 1, back: this.back(points[0], bias), points: [this.project(points[0]).p] },
      ]
    for (let i = 0; i < n; i++) {
      const a = this.project(points[i]),
        b = this.project(points[i + 1])
      const z = this.code(a.depth),
        v = this.code(b.depth)
      const time = (u: number) => (i + (this.focal ? (u * v) / lerp(z, v, u) : u)) / n
      const edges: number[] = []
      for (let axis = 0; axis < 2; axis++) {
        const x = a.p[axis] * this.scale,
          y = b.p[axis] * this.scale
        if (x === y) continue
        const end = Math.min(axis ? this.height : this.width, Math.floor(Math.max(x, y)))
        for (let j = Math.max(0, Math.ceil(Math.min(x, y))); j <= end; j++)
          edges.push((j - x) / (y - x))
      }
      const t = knots(edges)
      let start = 0,
        hidden = false
      const emit = (u: number, back: boolean) => {
        if (u === 0) hidden = back
        if (back === hidden && u !== 1) return
        appendSpan(result, time(start), time(u), hidden, [mix(a.p, b.p, start), mix(a.p, b.p, u)])
        start = u
        hidden = back
      }
      for (let j = 1; j < t.length; j++) {
        const l = t[j - 1],
          r = t[j],
          d = this.depthAt(mix(a.p, b.p, (l + r) / 2))
        const h = d === -Infinity ? d : this.code(d - bias)
        const s = (h - z) / (v - z)
        if (s > l && s < r) {
          emit(l, v > z)
          emit(s, v < z)
        } else emit(l, lerp(z, v, (l + r) / 2) < h)
      }
      emit(1, hidden)
    }
    return result
  }
}
