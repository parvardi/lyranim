import { type XY, type XYZ, TAU, add, cis, seq, arc, samples, norm, clamp } from "../math.js"
import {
  type SphericalTriangle,
  type Honeycomb,
  diskGeodesic,
  hyperbolicTessellation,
  geodesicPoint,
  diskIsometry,
  sphericalTriangle,
  inverseStereographic,
  stereographicHomotopy,
  tusiCouple,
  tusiCouple3D,
} from "../geometry/index.js"
import { type Primitive, type Color, path, ring, dotAt } from "../tape.js"
import {
  type Camera,
  ThreeDStage,
  orbitCamera,
  greatCircleVisibility,
  sphericalCircleVisibility,
  visibilityPaths,
  sphericalPatch,
} from "./index.js"

export type WorldModel =
  | { type: "honeycomb"; p: number; q: number; layers?: number; target?: XY; rotation?: number }
  | ({ camera?: Partial<Camera>; end?: Partial<Camera> } & (
      | {
          type: "sphere"
          vertices: SphericalTriangle
          construction: "medians" | "polar" | "lunes" | "triangle"
        }
      | { type: "stereographic"; point?: XY; turns?: number }
      | { type: "tusi"; spatial?: boolean; turns?: number }
    ))

// Group adjacent geodesics once, before any camera motion. Each side
// belongs to exactly one trail. Splits at odd vertices avoid retracing.
function planTiling(h: Honeycomb) {
  const levels = new Map<number, number>()
  for (const tile of h.tiles)
    for (const i of tile.indices) if (!levels.has(i)) levels.set(i, tile.layer)
  const groups = new Map<number, Map<number, Set<number>>>()
  for (const [a, b] of h.edges) {
    const i = levels.get(a)!,
      j = levels.get(b)!
    const depth = i === 0 && j === 0 ? -1 : Math.min(i, j)
    let adj = groups.get(depth)
    if (!adj) groups.set(depth, (adj = new Map()))
    for (const [u, v] of [
      [a, b],
      [b, a],
    ]) {
      let links = adj.get(u)
      if (!links) adj.set(u, (links = new Set()))
      links.add(v)
    }
  }
  const trails: { ids: number[]; depth: number }[] = []
  for (const [depth, adj] of groups) {
    for (const odd of [true, false])
      for (const [v, links] of adj) {
        while (links.size && (!odd || links.size % 2)) {
          const ids = [v]
          let i = v
          while (adj.get(i)!.size) {
            const next = adj.get(i)!.values().next().value!
            adj.get(i)!.delete(next)
            adj.get(next)!.delete(i)
            ids.push((i = next))
          }
          trails.push({ ids, depth })
        }
      }
  }
  return { h, trails }
}
const tilings = new WeakMap<WorldModel, ReturnType<typeof planTiling>>()
function tiling(m: Extract<WorldModel, { type: "honeycomb" }>, c: XY, s: number, k: number) {
  let plan = tilings.get(m)
  if (!plan) tilings.set(m, (plan = planTiling(hyperbolicTessellation(m.p, m.q, m.layers ?? 2))))
  const { h, trails } = plan
  const target = m.target ?? [0.46, -0.18],
    theta = (m.rotation ?? 0) * k
  const at = geodesicPoint([0, 0], target, k)
  const xy = ([x, y]: XY): XY => [c[0] + s * x, c[1] - s * y]
  const points = h.vertices.map((z) => diskIsometry(z, at, theta))
  function trail(ids: number[]) {
    const ps = [xy(points[ids[0]])]
    for (let i = 1; i < ids.length; i++) {
      const edge = diskGeodesic(points[ids[i - 1]], points[ids[i]], 0.08 / s)
      for (let j = 1; j < edge.length; j++) ps.push(xy(edge[j]))
    }
    return ps
  }
  const out: Primitive[] = [ring(c, s, { width: 0, fill: "cyan", fillOpacity: 0.045 })]
  for (const tile of h.tiles) {
    if (tile.layer > 1) continue
    out.push(
      path(trail([...tile.indices, tile.indices[0]]), {
        closed: true,
        width: 0,
        fill: tile.layer ? "cyan" : "amber",
        fillOpacity: tile.layer ? 0.068 : 0.2,
      }),
    )
  }
  for (const { ids, depth: i } of trails) {
    out.push(
      path(trail(ids), {
        color: i < 0 ? "amber" : i <= 1 ? "cyan" : "violet",
        width: i < 0 ? 2.7 : Math.max(0.85, 1.95 - 0.28 * i),
        opacity: i < 0 ? 1 : i <= 1 ? 0.93 : Math.max(0.48, 1.03 - 0.14 * i),
      }),
    )
  }
  const trace = samples(24, (t) => xy(diskIsometry(geodesicPoint([0, 0], target, t), at, theta)))
  out.push(
    path(trace, { dash: "3 6", width: 1.6, color: "ink", opacity: 0.86 }),
    ring(c, s, { color: "muted", width: 1.5 }),
    dotAt(xy(diskIsometry(h.tiles[0].center, at, theta)), {
      color: "amber",
      radius: 5,
      glow: true,
    }),
    dotAt(c, { color: "ink", radius: 4 }),
  )
  return out
}

function globe(stage: ThreeDStage) {
  const s = stage.zoom,
    rim = stage.camera.projection === "perspective" ? 1 / stage.camera.focal : 0
  const out: Primitive[] = [
    ring(stage.center, s / Math.sqrt(1 - rim * rim), {
      color: "cyan",
      width: 1.6,
      fill: "cyan",
      fillOpacity: 0.055,
    }),
  ]
  for (const p of [
    [1, 0, 0],
    [0, 1, 0],
  ] as XYZ[])
    out.push(
      ...visibilityPaths(stage.greatCircle(p, [0, 0, 1], true), {
        color: "muted",
        width: 1.08,
        opacity: 0.45,
      }),
    )
  out.push(
    ...visibilityPaths(stage.greatCircle([1, 0, 0], [0, 1, 0], true), {
      color: "cyan",
      width: 1.2,
      opacity: 0.6,
    }),
  )
  return out
}

function triangle(stage: ThreeDStage, m: Extract<WorldModel, { type: "sphere" }>, k: number) {
  const tri = sphericalTriangle(m.vertices, 12),
    out = globe(stage)
  const shade = (normals: XYZ[], fill: Color, fillOpacity: number) => {
    for (const pts of sphericalPatch(stage, normals))
      out.push(path(pts, { closed: true, width: 0, fill, fillOpacity }))
  }
  function edge(a: XYZ, b: XYZ, color: Color, width = 2.3) {
    out.push(
      ...visibilityPaths(
        stage.greatCircle(a, b),
        { color, width },
        { opacity: 0.52, width: width * 0.78 },
      ),
    )
  }
  function point(p: XYZ, color: Color, radius: number) {
    const { p: q, depth } = stage.project(p)
    const back = depth < (stage.camera.projection === "perspective" ? 1 / stage.camera.focal : 0)
    out.push(dotAt(q, { radius, color, glow: radius > 5 && !back, opacity: back ? 0.57 : 1 }))
  }
  const colors: Color[] = ["emerald", "violet", "coral"]
  if (m.construction === "lunes") {
    tri.lunes.forEach((l, i) => {
      shade(l.normals, colors[i], 0.18 + 0.17 * Math.cos(TAU * (k - i / 3)) ** 4)
      out.push(...visibilityPaths(stage.spherePath(l.boundary), { color: colors[i], width: 1.3 }))
    })
  }
  shade(tri.polar, "cyan", 0.105)
  tri.vertices.forEach((a, i) => edge(a, tri.vertices[(i + 1) % 3], "cyan", 2.65))
  if (m.construction === "medians") {
    tri.medians.midpoints.forEach((p, i) => {
      edge(tri.vertices[i], p, "amber", 2.3)
      point(p, "amber", 3.8)
    })
    point(tri.medians.intersection, "ink", 6.5)
  } else if (m.construction === "polar") {
    shade(tri.vertices, "amber", 0.15)
    tri.polar.forEach((p, i) => {
      edge(p, tri.polar[(i + 1) % 3], "amber")
      point(p, "amber", 4.5)
    })
  }
  tri.vertices.forEach((p) => point(p, "cyan", 5.2))
  return out
}

function projection(
  stage: ThreeDStage,
  m: Extract<WorldModel, { type: "stereographic" }>,
  k: number,
) {
  const p = m.point ?? [1.5, 0],
    a = TAU * k * (m.turns ?? 1)
  const z: XY = [p[0] * Math.cos(a) - p[1] * Math.sin(a), p[1] * Math.cos(a) + p[0] * Math.sin(a)]
  const project = (p: XYZ) => stage.project(p).p
  const out: Primitive[] = []
  const plane = (p: XY): XYZ => [...p, 0]
  for (let i = -3; i <= 3; i++)
    for (const x of [false, true]) {
      const a: XY = x ? [i / 2, -1.5] : [-1.5, i / 2],
        b: XY = x ? [i / 2, 1.5] : [1.5, i / 2]
      out.push(
        ...visibilityPaths(stage.hiddenLine([plane(a), plane(b)], [{ kind: "sphere" }]), {
          color: i ? "major" : "muted",
          width: i ? 1 : 1.3,
          opacity: 0.72,
        }),
      )
    }
  out.push(...globe(stage))
  const v = inverseStereographic(z),
    north: XYZ = [0, 0, 1]
  const target = plane(z)
  const source = arc([0, 0], norm(z), 0, TAU, 128).map(inverseStereographic)
  const u = k * k * (3 - 2 * k)
  out.push(
    ...visibilityPaths(sphericalCircleVisibility(stage, north, Math.acos(v[2])), {
      color: "violet",
      width: 1.9,
    }),
    ...visibilityPaths(
      stage.hiddenLine(
        source.map((p) => stereographicHomotopy(p, u)),
        [{ kind: "sphere" }],
      ),
      { color: "amber", width: 2.3, opacity: 0.83 },
    ),
    ...visibilityPaths(
      stage.hiddenLine([north, norm(z) > 1 ? target : v], [{ kind: "sphere" }]),
      { color: "amber", width: 2.3 },
      { opacity: 0.85 },
    ),
    dotAt(project(north), { color: "ink", radius: 4.5 }),
    dotAt(project(v), { color: "violet", radius: 6, glow: true }),
    dotAt(project(target), { color: "amber", radius: 5.5, glow: true }),
  )
  return out
}

export function expandWorld(m: WorldModel, c: XY, s: number, k: number, orbit: XY = [0, 0]) {
  if (m.type === "honeycomb") return tiling(m, c, s, clamp(k))
  if (m.type === "tusi" && !m.spatial) {
    const q = tusiCouple(TAU * k * (m.turns ?? 1), s, c)
    return [
      ring(c, s, { color: "muted", width: 1.6 }),
      path([add(c, [-s, 0]), add(c, [s, 0])], { color: "cyan", width: 2, opacity: 0.62 }),
      ring(q.rolling, q.r, { color: "cyan", width: 2.45, fill: "cyan", fillOpacity: 0.05 }),
      ...seq(8, (i) =>
        path(
          [
            add(q.rolling, cis(q.spin + (i * TAU) / 8, Math.max(q.r * 0.6, q.r - 10))),
            add(q.rolling, cis(q.spin + (i * TAU) / 8, q.r)),
          ],
          { color: "cyan", width: 2 },
        ),
      ),
      path([q.contact, q.rolling, q.point], { color: "amber", width: 2.5 }),
      dotAt(q.rolling, { color: "cyan", radius: 4.7 }),
      dotAt(q.contact, { color: "ink", radius: 4 }),
      dotAt(q.point, { color: "amber", radius: 6.2, glow: true }),
    ]
  }
  const stage = new ThreeDStage(
    orbitCamera(
      m.camera ?? {},
      m.end ?? (m.type === "sphere" ? { theta: (m.camera?.theta ?? 0.7) + 1.55 } : {}),
      k,
    ),
    c,
    s,
  ).orbit(...orbit)
  if (m.type === "sphere") return triangle(stage, m, k)
  if (m.type === "stereographic") return projection(stage, m, clamp(k))
  const q = tusiCouple3D(TAU * k * (m.turns ?? 1)),
    center = q.rolling
  const out = globe(stage)
  out.push(
    ...visibilityPaths(
      greatCircleVisibility(stage, [1, 0, 0], [0, 1, 0], { center, radius: q.r, full: true }),
      { color: "cyan", width: 1.2 },
    ),
  )
  out.push(path(stage.vector([2, 0, 0], [-1, 0, 0]), { color: "muted", width: 2 }))
  for (const theta of [q.spin, q.spin + Math.PI / 2]) {
    const v: XYZ = [...cis(theta), 0]
    out.push(
      ...visibilityPaths(
        greatCircleVisibility(stage, v, [0, 0, 1], { center, radius: q.r, full: true }),
        { color: "cyan", width: 1.8 },
      ),
    )
  }
  out.push(
    path(
      [q.contact, center, q.point].map((p) => stage.project(p).p),
      { width: 2.5, color: "amber" },
    ),
    dotAt(stage.project(q.point).p, { color: "amber", radius: 6.4, glow: true }),
  )
  return out
}
