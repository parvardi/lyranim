import {
  type XY,
  type XYZ,
  TAU,
  finite,
  unit,
  cis,
  dist,
  add,
  sub,
  angle,
  scale,
  dot,
  cross,
  rotate,
  norm,
  arc,
  seq,
  samples,
  count,
  clamp,
} from "../math.js"
import {
  type SphericalTriangle,
  unit3,
  scale3,
  add3,
  cross3,
  dot3,
  polarDual,
  sphericalExcess,
  greatCircle,
  diskIsometry,
} from "./index.js"

const tangent = (pole: XYZ, p: XYZ) => unit3(add3(p, scale3(pole, -dot3(pole, p))))
export function greatCircleThrough(a: XYZ, b: XYZ, n = 192) {
  const u = unit3(a),
    normal = unit3(cross3(u, b)),
    v = cross3(normal, u)
  const at = (angle: number) => add3(scale3(u, Math.cos(angle)), scale3(v, Math.sin(angle)))
  return { normal, at, points: samples(n, (t) => at(t * TAU)) }
}
export function sphericalLune(pole: XYZ, a: XYZ, b: XYZ, n = 64) {
  const p = unit3(pole),
    u = tangent(p, a),
    v = tangent(p, b)
  const sign = Math.sign(dot3(p, cross3(u, v)))
  if (!sign) throw RangeError("Degenerate lune")
  const angle = Math.acos(clamp(dot3(u, v), -1, 1))
  const side = (w: XYZ) =>
    samples(n, (t) => add3(scale3(p, Math.cos(Math.PI * t)), scale3(w, Math.sin(Math.PI * t))))
  const normals = [scale3(cross3(p, u), sign), scale3(cross3(v, p), sign)]
  return {
    pole: p,
    angle,
    area: 2 * angle,
    normals,
    boundary: [...side(u), ...side(v).reverse().slice(1)],
  }
}
/** The three shorter medians meet in the direction of A+B+C. The
 * extrinsic centroid need not minimize squared great-circle distances. */
export function sphericalMedians(vertices: SphericalTriangle, n = 80) {
  const [a, b, c] = vertices.map(unit3)
  if (Math.abs(dot3(a, cross3(b, c))) < 1e-14) throw RangeError("Degenerate triangle")
  const intersection = unit3(add3(add3(a, b), c))
  const midpoints = [add3(b, c), add3(c, a), add3(a, b)].map(unit3) as SphericalTriangle
  return { midpoints, intersection, arcs: midpoints.map((p, i) => greatCircle(vertices[i], p, n)) }
}
export function sphericalTriangle(vertices: SphericalTriangle, n = 80) {
  const v = vertices.map(unit3) as SphericalTriangle
  const polar = polarDual(v)
  const lunes = v.map((a, i) => sphericalLune(a, v[(i + 1) % 3], v[(i + 2) % 3], n))
  return {
    vertices: v,
    polar,
    angles: lunes.map((x) => x.angle),
    excess: sphericalExcess(v),
    sides: v.map((_, i) => Math.acos(clamp(dot3(v[(i + 1) % 3], v[(i + 2) % 3]), -1, 1))),
    arcs: v.map((p, i) => greatCircle(p, v[(i + 1) % 3], n)),
    lunes,
    medians: sphericalMedians(v, n),
  }
}

/** North-pole convention, projection to the equatorial complex plane. */
export function stereographicProjection(p: XYZ): XY {
  finite(...p)
  const [x, y, z] = unit3(p),
    rho = Math.hypot(x, y)
  if (!rho && z > 0) throw RangeError("The north pole projects to infinity")
  if (z > 0) {
    const k = (1 + z) / rho
    return [k * (x / rho), k * (y / rho)]
  }
  return [x / (1 - z), y / (1 - z)]
}
export const stereographic = stereographicProjection
export function inverseStereographic([x, y]: XY): XYZ {
  finite(x, y)
  const m = Math.max(1, Math.abs(x), Math.abs(y))
  const a = x / m,
    b = y / m,
    s = 1 / m,
    d = a * a + b * b + s * s
  return [(2 * a * s) / d, (2 * b * s) / d, (a * a + b * b - s * s) / d]
}
export function stereographicHomotopy(v: XYZ, t: number): XYZ {
  finite(t)
  const p = unit3(v),
    [x, y] = stereographicProjection(p)
  return add3(scale3(p, 1 - t), [t * x, t * y, 0])
}

export function tusiCouple(angle: number, radius = 1, center: XY = [0, 0], axis = 0) {
  finite(angle, radius, ...center, axis)
  if (radius <= 0) throw RangeError("Invalid outer radius")
  const r = radius / 2,
    rolling = add(center, cis(axis + angle, r))
  return {
    center,
    radius,
    rolling,
    r,
    contact: add(center, cis(axis + angle, radius)),
    point: add(center, cis(axis, radius * Math.cos(angle))),
    spin: axis - angle,
  }
}
/** A sphere of radius R/2 rolls without slipping on the inside of a
 * radius-R sphere along a chosen great circle. */
export function tusiCouple3D(
  angle: number,
  radius = 1,
  axis: XYZ = [1, 0, 0],
  normal: XYZ = [0, 0, 1],
  center: XYZ = [0, 0, 0],
) {
  finite(...axis, ...normal, ...center)
  const n = unit3(normal),
    u = tangent(n, axis),
    v = cross3(n, u)
  const map = ([a, b]: XY) => add3(center, add3(scale3(u, a), scale3(v, b)))
  const s = tusiCouple(angle, radius)
  return {
    center,
    radius,
    rolling: map(s.rolling),
    contact: map(s.contact),
    point: map(s.point),
    r: s.r,
    normal: n,
    spin: s.spin,
  }
}

export type HyperbolicModel = "disk" | "half-plane"
function inside(p: XY) {
  finite(...p)
  if (norm(p) >= 1) throw RangeError("Expected a point inside the unit disk")
}
export function diskToHalfPlane([x, y]: XY): XY {
  inside([x, y])
  const d = (1 - x) ** 2 + y * y
  return [(-2 * y) / d, (1 - x * x - y * y) / d]
}
export function halfPlaneToDisk([x, y]: XY): XY {
  finite(x, y)
  if (y <= 0) throw RangeError("Expected a point above the real axis")
  const a = Math.max(Math.abs(x), y, 1),
    u = x / a,
    v = y / a,
    s = 1 / a,
    d = u * u + (v + s) ** 2
  return [(u * u + v * v - s * s) / d, (-2 * u * s) / d]
}
export function hyperbolicDistance(a: XY, b: XY, model: HyperbolicModel = "disk") {
  if (model === "half-plane") {
    finite(...a, ...b)
    if (a[1] <= 0 || b[1] <= 0) throw RangeError("Expected a point above the real axis")
    return 2 * Math.asinh(dist(a, b) / (2 * Math.sqrt(a[1]) * Math.sqrt(b[1])))
  }
  inside(a)
  inside(b)
  return 2 * Math.asinh(dist(a, b) / Math.sqrt((1 - dot(a, a)) * (1 - dot(b, b))))
}

const mul = ([x, y]: XY, [u, v]: XY): XY => [x * u - y * v, x * v + y * u]
const conj = ([x, y]: XY): XY => [x, -y]
/** Complex fractional-linear maps. Disk and halfPlane enforce their
 * respective orientation-preserving isometry groups. */
export class Mobius {
  constructor(
    readonly a: XY,
    readonly b: XY,
    readonly c: XY,
    readonly d: XY,
  ) {
    finite(...a, ...b, ...c, ...d)
    if (!norm(sub(mul(a, d), mul(b, c)))) throw RangeError("Singular Möbius map")
  }
  static disk(center: XY = [0, 0], rotation = 0) {
    inside(center)
    const a = cis(rotation)
    return new Mobius(a, mul(a, scale(center, -1)), scale(conj(center), -1), [1, 0])
  }
  static halfPlane([[a, b], [c, d]]: [XY, XY]) {
    if (a * d <= b * c) throw RangeError("Expected positive determinant")
    return new Mobius([a, 0], [b, 0], [c, 0], [d, 0])
  }
  apply(z: XY): XY {
    const p = add(mul(this.a, z), this.b),
      q = add(mul(this.c, z), this.d),
      d = dot(q, q)
    if (!d) throw RangeError("Möbius pole")
    return [dot(p, q) / d, cross(q, p) / d]
  }
  inverse() {
    return new Mobius(this.d, scale(this.b, -1), scale(this.c, -1), this.a)
  }
  /** f.compose(g) applies g first. */
  compose(g: Mobius) {
    const f = (a: XY, b: XY, x: XY, y: XY) => add(mul(a, x), mul(b, y))
    return new Mobius(
      f(this.a, this.b, g.a, g.c),
      f(this.a, this.b, g.b, g.d),
      f(this.c, this.d, g.a, g.c),
      f(this.c, this.d, g.b, g.d),
    )
  }
}

function coordinates(a: XY, b: XY, model: HyperbolicModel) {
  const disk = model === "disk"
  const origin = disk ? a : halfPlaneToDisk(a),
    dest = disk ? b : halfPlaneToDisk(b)
  const length = hyperbolicDistance(a, b, model)
  const undo = Mobius.disk(origin, -angle(diskIsometry(dest, origin))).inverse()
  return {
    length,
    point: (s: number, h = 0) => {
      // Fermi coordinates. Axis coordinate s and signed normal distance h
      // map to (sinh(s)cosh(h), sinh(h), cosh(s)cosh(h)) on the hyperboloid.
      const d = Math.cosh(s) * Math.cosh(h) + 1
      const z = undo.apply([(Math.sinh(s) * Math.cosh(h)) / d, Math.sinh(h) / d])
      return disk ? z : diskToHalfPlane(z)
    },
  }
}
export function geodesicPoint(a: XY, b: XY, t: number, model: HyperbolicModel = "disk") {
  finite(t)
  const c = coordinates(a, b, model)
  return c.point(c.length * t)
}
export function hypercycle(
  a: XY,
  b: XY,
  distance: number,
  model: HyperbolicModel = "disk",
  n = 96,
) {
  finite(distance)
  const c = coordinates(a, b, model)
  if (!c.length) throw RangeError("A hypercycle needs a geodesic")
  return samples(n, (t) => c.point(c.length * t, distance))
}
/** In the disk supply an ideal direction and Euclidean radius < 1.
 * For a half-plane circle supply the ideal real coordinate. Infinity
 * gives a horizontal horocycle at the specified height. */
export function horocycle(ideal: XY | number, radius: number, n = 128, extent: XY = [-5, 5]) {
  finite(radius, ...extent)
  if (radius <= 0) throw RangeError("Invalid horocycle radius")
  if (typeof ideal === "number") {
    if (ideal === Infinity)
      return samples(n, (t) => [extent[0] + t * (extent[1] - extent[0]), radius] as XY)
    finite(ideal)
    return arc([ideal, radius], radius, -Math.PI / 2, TAU, n)
  }
  finite(...ideal)
  if (radius >= 1) throw RangeError("Invalid disk horocycle")
  const u = unit(ideal)
  return arc(scale(u, 1 - radius), radius, angle(u), TAU, n)
}

export function reflectGeodesic(point: XY, a: XY, b: XY) {
  inside(a)
  inside(b)
  if (!dist(a, b)) throw RangeError("Indeterminate reflection")
  const theta = angle(diskIsometry(b, a))
  return diskIsometry(rotate(conj(diskIsometry(point, a)), 2 * theta), scale(a, -1))
}
export function regularHyperbolicPolygon(p: number, q: number, rotation = Math.PI / 2) {
  count(p, 128)
  count(q, 1024)
  finite(rotation)
  if (p < 3 || q < 3 || (p - 2) * (q - 2) <= 4) throw RangeError("Expected hyperbolic {p,q}")
  const a = Math.PI / p,
    b = Math.PI / q,
    r = Math.sqrt(Math.cos(a + b) / Math.cos(a - b))
  return seq(p, (i) => cis(rotation + (TAU * i) / p, r))
}
export type HyperbolicTile = {
  center: XY
  vertices: XY[]
  indices: number[]
  layer: number
  neighbors: number[]
}
export type Honeycomb = {
  p: number
  q: number
  tiles: HyperbolicTile[]
  vertices: XY[]
  edges: [number, number][]
  model: HyperbolicModel
}

/** Breadth-first reflections. A shared vertex pool and undirected edge
 * list eliminate seams and prevent double painting at tile boundaries. */
export function hyperbolicTessellation(
  p: number,
  q: number,
  layers = 2,
  rotation = Math.PI / 2,
): Honeycomb {
  if (!(Number.isInteger(layers) && layers >= 0 && layers <= 12))
    throw RangeError("Invalid layer count")
  const polygon = regularHyperbolicPolygon(p, q, rotation)
  const vertices: XY[] = [],
    tiles: HyperbolicTile[] = [],
    edges: [number, number][] = []
  const pool = new Map<string, number[]>(),
    owners = new Map<string, [number, number]>(),
    known = new Set<string>()
  function intern(z: XY) {
    if (norm(z) >= 1 - 1e-9) throw RangeError("Tile too close to the ideal boundary")
    const x = Math.round(z[0] * 1e8),
      y = Math.round(z[1] * 1e8)
    for (let i = x - 1; i <= x + 1; i++)
      for (let j = y - 1; j <= y + 1; j++) {
        for (const k of pool.get(i + "," + j) ?? []) if (dist(vertices[k], z) < 1e-9) return k
      }
    const key = x + "," + y,
      index = vertices.push(z) - 1
    pool.set(key, [...(pool.get(key) ?? []), index])
    return index
  }
  function tile(center: XY, vs: XY[], layer: number) {
    const indices = vs.map(intern)
    const key = indices
      .slice()
      .sort((a, b) => a - b)
      .join(",")
    if (known.has(key)) return
    if (tiles.length >= 8192 || vertices.length > 65536)
      throw RangeError("Tessellation budget exceeded")
    known.add(key)
    const i = tiles.length,
      neighbors = Array<number>(p).fill(-1)
    tiles.push({ center, vertices: indices.map((k) => vertices[k]), indices, layer, neighbors })
    indices.forEach((a, j) => {
      const b = indices[(j + 1) % p],
        key = a < b ? a + "," + b : b + "," + a
      const adj = owners.get(key)
      if (adj) {
        neighbors[j] = adj[0]
        tiles[adj[0]].neighbors[adj[1]] = i
      } else {
        owners.set(key, [i, j])
        edges.push([a, b])
      }
    })
  }
  tile([0, 0], polygon, 0)
  for (const t of tiles) {
    if (t.layer === layers) continue
    for (let j = 0; j < p; j++) {
      if (t.neighbors[j] !== -1) continue
      const a = t.vertices[j],
        b = t.vertices[(j + 1) % p],
        mirror = (z: XY) => reflectGeodesic(z, a, b)
      tile(mirror(t.center), t.vertices.map(mirror).reverse(), t.layer + 1)
    }
  }
  return { p, q, vertices, edges, tiles, model: "disk" }
}
export const hyperbolicHoneycomb = hyperbolicTessellation
/** Move the observer from zero to target at constant hyperbolic speed. */
export function mobiusWalk(
  h: Honeycomb,
  target: XY,
  t: number,
  rotation = 0,
  model: HyperbolicModel = "disk",
): Honeycomb {
  if (h.model !== "disk") throw RangeError("Walk starts in the disk")
  const center = geodesicPoint([0, 0], target, t)
  const map = (z: XY) => {
    const v = diskIsometry(z, center, rotation)
    return model === "disk" ? v : diskToHalfPlane(v)
  }
  const vertices = h.vertices.map(map)
  return {
    ...h,
    model,
    vertices,
    tiles: h.tiles.map((tile) => ({
      ...tile,
      center: map(tile.center),
      vertices: tile.indices.map((i) => vertices[i]),
    })),
  }
}
