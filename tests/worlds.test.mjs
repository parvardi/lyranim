import assert from "node:assert/strict"
import { test } from "node:test"
import * as L from "lyranim"
const approx = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, a + " ≠ " + b)
const same = (a, b, eps) => a.forEach((x, i) => approx(x, b[i], eps))
const oct = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ],
  tri = [
    [1, 0.4, -0.3],
    [-0.4, 1, -0.36],
    [-0.07, -0.48, 1],
  ]
const area = (v) => Math.abs(v.reduce((s, p, i) => s + 0.5 * L.cross(p, v[(i + 1) % v.length]), 0))
const top = new L.ThreeDStage({ phi: Math.PI / 2, theta: 0 }, [0, 0], 100)
const testCases = {
  "great circle orientation": () => {
    const g = L.greatCircleThrough([1, 0, 0], [0, -1, 0])
    same(g.at(Math.PI / 2), [0, -1, 0])
    same(g.normal, [0, 0, -1])
    same(g.points[0], g.points.at(-1))
  },
  "octant excess": () => {
    const g = L.sphericalTriangle(oct)
    approx(g.excess, Math.PI / 2)
    for (const angle of [...g.angles, ...g.sides]) approx(angle, Math.PI / 2)
    g.polar.forEach((v, i) => same(v, oct[i]))
  },
  "Girard from three lunes": () => {
    const q = L.sphericalTriangle(tri)
    approx(
      q.lunes.reduce((s, v) => s + v.area, 0),
      2 * (Math.PI + q.excess),
    )
    for (const lune of q.lunes) {
      same(lune.boundary[0], lune.boundary.at(-1))
      for (const p of lune.boundary) for (const n of lune.normals) assert.ok(L.dot3(n, p) >= -1e-10)
    }
  },
  "polar side complements": () => {
    const q = L.sphericalTriangle(tri),
      p = L.sphericalTriangle(q.polar)
    p.sides.forEach((s, i) => approx(s + q.angles[i], Math.PI))
  },
  "normalized median concurrence": () => {
    const m = L.sphericalMedians(tri)
    m.midpoints.forEach((p, i) => {
      const a = L.unit3(tri[(i + 1) % 3]),
        b = L.unit3(tri[(i + 2) % 3])
      approx(L.dot3(a, p), L.dot3(b, p))
      approx(L.dot3(m.intersection, L.cross3(p, tri[i])), 0)
      approx(Math.hypot(...p), 1)
    })
    same(L.sphericalMedians(oct).intersection, Array(3).fill(1 / Math.sqrt(3)))
  },
  "median scale invariance": () =>
    same(
      L.sphericalMedians(tri.map((x, i) => L.scale3(x, i + 3))).intersection,
      L.sphericalMedians(tri).intersection,
    ),
  "collinear medians": () =>
    assert.throws(() =>
      L.sphericalMedians([
        [1, 0, 0],
        [0, -1, 0],
        [1, 1, 0],
      ]),
    ),
  "visible patch areas": () => {
    for (const [planes, k] of [
      [[], 1],
      [oct.slice(0, 1), 0.5],
      [oct, 0.25],
    ]) {
      const result = L.sphericalPatch(top, planes)
      assert.equal(result.length, 1)
      approx(area(result[0]), Math.PI * 10000 * k, 13)
      same(result[0][0], result[0].at(-1))
    }
  },
  "entirely hidden region": () => assert.deepEqual(L.sphericalPatch(top, [[0, 0, -1]]), []),
  "cap bounds under camera orbit": () => {
    const g = L.sphericalTriangle(tri)
    for (let i = 0; i < 120; i++) {
      const stage = new L.ThreeDStage({
        phi: Math.cos(i * 0.4),
        theta: i * 0.2,
        projection: "perspective",
        focal: 2,
      })
      for (const n of [g.polar, ...g.lunes.map((q) => q.normals)]) {
        const rings = L.sphericalPatch(stage, n)
        for (const ring of rings) {
          same(ring[0], ring.at(-1))
          for (const p of ring)
            assert.ok(L.dist(stage.center, p) <= (stage.zoom * 2) / Math.sqrt(3) + 1e-9)
        }
      }
    }
  },
  "small circle is tangent to the rim": () => {
    const stage = new L.ThreeDStage({ phi: 0, theta: 0, projection: "perspective", focal: 2 })
    const g = L.sphericalCircleVisibility(stage, [0, 0, 1], Math.PI / 4)
    for (const q of g.slice(1)) approx(L.dist(q.points[0], stage.center), 240 / Math.sqrt(3))
    assert.ok(g.some((q) => q.back) && g.some((q) => !q.back))
  },
  "south pole and equator": () => {
    same(L.stereographic([0, 0, -1]), [0, 0])
    same(L.stereographic([0, 1, 0]), [0, 1])
    assert.throws(() => L.stereographic([0, 0, 1]))
  },
  "stable projection near north pole": () => {
    for (const z of [
      [0.1, 0.6],
      [1, -1],
      [1e7, 1e8],
      [1e130, -1e131],
    ]) {
      const p = L.inverseStereographic(z)
      approx(Math.hypot(...p), 1)
      same(L.stereographicProjection(p), z, Math.max(1, L.norm(z)) * 1e-12)
    }
  },
  "homotopy follows a projection ray": () => {
    const p = L.unit3([1, 2, 0.4])
    same(L.stereographicHomotopy(p, 0), p)
    same(L.stereographicHomotopy(p, 1), [...L.stereographicProjection(p), 0])
    const north = [0, 0, -1]
    for (const t of [0.2, 0.43, 0.95])
      same(L.cross3(L.add3(north, p), L.add3(north, L.stereographicHomotopy(p, t))), [0, 0, 0])
  },
  "Tusi contact and straight-line motion": () => {
    for (let i = 0; i < 127; i++) {
      const theta = i * 0.07,
        t = L.tusiCouple(theta, 2)
      approx(L.dist(t.rolling, t.center), 1)
      approx(L.dist(t.contact, t.center), 2)
      approx(L.dist(t.point, t.rolling), 1)
      approx(t.point[1], 0)
      approx(t.point[0], 2 * Math.cos(theta))
    }
  },
  "Tusi no slip": () => {
    const t = 0.95,
      h = 1e-6,
      rolling = (a) => L.tusiCouple3D(a, 4, [0, 1, 0], [1, 0, 0])
    const q = rolling(t)
    const d = (a, b) => L.add3(a, L.scale3(b, -1))
    const velocity = L.scale3(d(rolling(t + h).rolling, rolling(t - h).rolling), 0.5 / h)
    same(d(velocity, L.cross3(q.normal, d(q.contact, q.rolling))), [0, 0, 0])
    same(q.point, [0, 4 * Math.cos(t), 0])
  },
  "Cayley at origin": () => same(L.diskToHalfPlane([0, 0]), [0, 1]),
  "Cayley inverse and metric": () => {
    const a = [0.73, 0.29],
      b = [-0.4, 0.61]
    same(L.halfPlaneToDisk(L.diskToHalfPlane(a)), a)
    approx(
      L.hyperbolicDistance(a, b),
      L.hyperbolicDistance(L.diskToHalfPlane(a), L.diskToHalfPlane(b), "half-plane"),
    )
  },
  "vertical geodesic at uniform speed": () => {
    same(L.geodesicPoint([1, 2], [1, 18], 0.5, "half-plane"), [1, 6])
    approx(L.hyperbolicDistance([0, 1], [0, 10], "half-plane"), Math.log(10))
  },
  "hypercycle normal offset": () => {
    for (const mode of ["disk", "half-plane"]) {
      const a = [0.21, 0.34],
        b = [-0.45, 0.5]
      for (const d of [-1.25, 0, 0.67])
        L.hypercycle(a, b, d, mode, 14).forEach((p, i) =>
          approx(L.hyperbolicDistance(p, L.geodesicPoint(a, b, i / 14, mode), mode), Math.abs(d)),
        )
    }
  },
  "horocycle tangent to ideal point": () => {
    const cycle = L.horocycle([3, 4], 0.35)
    same(cycle[0], [0.6, 0.8])
    for (const p of cycle) assert.ok(L.norm(p) < 1 + 1e-10)
    same(L.horocycle(0.2, 1)[0], [0.2, 0])
    assert.ok(L.horocycle(Infinity, 0.4).every((p) => p[1] === 0.4))
  },
  "isometry composition and inversion": () => {
    const a = L.Mobius.disk([0.37, -0.29], 1.2),
      b = L.Mobius.disk([0.16, 0.25], -0.46)
    const p = [-0.5, 0.7],
      q = [0.2, -0.3]
    same(a.apply(p), L.diskIsometry(p, [0.37, -0.29], 1.2))
    same(a.compose(b).apply(p), a.apply(b.apply(p)))
    same(a.inverse().apply(a.apply(p)), p)
    approx(L.hyperbolicDistance(p, q), L.hyperbolicDistance(b.apply(p), b.apply(q)))
  },
  "half-plane group": () => {
    const m = [
        [1.6, 0.2],
        [1, 1],
      ],
      a = [0.3, 1.7]
    same(L.Mobius.halfPlane(m).apply(a), L.halfPlaneIsometry(a, m))
    assert.throws(() =>
      L.Mobius.halfPlane([
        [0, 1],
        [1, 0],
      ]),
    )
  },
  "geodesic reflection fixes its axis": () => {
    const a = [-0.61, 0.2],
      b = [0.4, 0.67],
      p = [0.12, -0.3]
    const f = (p) => L.reflectGeodesic(p, a, b)
    for (const z of L.diskGeodesic(a, b)) same(f(z), z)
    same(f(f(p)), p)
    approx(L.hyperbolicDistance(p, b), L.hyperbolicDistance(f(p), b))
  },
  "invalid disk arguments": () => {
    assert.throws(() => L.diskToHalfPlane([1, 0]))
    assert.throws(() => L.hyperbolicDistance([0, -1], [1, 1], "half-plane"))
    assert.throws(() => L.hypercycle([0, 0], [0, 0], 0.1))
  },
  "Euclidean and spherical pairs are rejected": () => {
    for (const [p, q] of [
      [3, 3],
      [4, 4],
      [6, 3],
      [3, 6],
      [2, 9],
    ])
      assert.throws(() => L.hyperbolicTessellation(p, q))
  },
  "heptagonal expansion counts": () => {
    const t = L.hyperbolicHoneycomb(7, 3, 3)
    assert.deepEqual(
      [0, 1, 2, 3].map((n) => t.tiles.filter((x) => x.layer === n).length),
      [1, 7, 21, 56],
    )
    assert.equal(t.vertices.length, 315)
    assert.equal(t.edges.length, 399)
  },
}
for (const [name, fn] of Object.entries(testCases)) test("Curvature • " + name, fn)
for (const [p, q] of [
  [3, 7],
  [4, 5],
  [5, 4],
  [7, 3],
  [8, 8],
])
  test("Tessellation • shared boundaries, angles and metric {" + p + "," + q + "}", () => {
    const t = L.hyperbolicTessellation(p, q, 3)
    assert.equal(t.vertices.length - t.edges.length + t.tiles.length, 1)
    for (const [index, tile] of t.tiles.entries()) {
      for (const [j, i] of tile.neighbors.entries())
        if (i !== -1) {
          assert.ok(t.tiles[i].neighbors.includes(index))
          assert.ok(t.tiles[i].vertices.includes(tile.vertices[j]))
          assert.ok(t.tiles[i].vertices.includes(tile.vertices[(j + 1) % p]))
        }
    }
    const [v, a, ...other] = t.tiles[0].vertices
    const f = (z) => L.unit(L.diskIsometry(z, v))
    approx(Math.acos(L.dot(f(a), f(other.at(-1)))), L.TAU / q)
    const length = L.hyperbolicDistance(a, v)
    for (const mode of ["disk", "half-plane"]) {
      const walk = L.mobiusWalk(t, [0.35, 0.14], 0.82, 0.42, mode)
      for (const [a, b] of walk.edges)
        approx(L.hyperbolicDistance(walk.vertices[a], walk.vertices[b], mode), length, 1e-7)
    }
  })
const model = (m) => ({
  timing: { start: 0, duration: 2 },
  scale: 108,
  center: [480, 260],
  slider: "t",
  ...m,
})
for (const m of [
  ...["medians", "polar", "triangle", "lunes"].map((construction) => ({
    type: "sphere",
    construction,
    vertices: tri,
  })),
  { type: "honeycomb", p: 7, q: 3 },
  { type: "tusi" },
  { type: "tusi", spatial: true },
  { type: "stereographic" },
]) {
  test(
    "World model • slider and reverse seek " +
      (m.construction ?? m.type) +
      (m.spatial ? " in 3D" : ""),
    () => {
      const s = model(m),
        state = L.state()
      const t = L.parseTape({
        version: 1,
        title: m.type,
        duration: 2,
        blocks: [{ id: "s", start: 0, height: 540, items: [L.model(s)] }],
      })
      const initial = L.expandModel(s, 0.95, state)
      assert.ok(initial.length >= 3)
      const moved = L.expandModel(s, 1.2, state)
      assert.notDeepEqual(initial, moved)
      assert.deepEqual(initial, L.expandModel(s, 0.95, state))
      state.params.t = L.progress(0.95, s.timing)
      assert.deepEqual(initial, L.expandModel(s, 1.2, state))
      assert.match(L.toTikzTex(t, 450), /\\path/)
    },
  )
}
test("World model • direct slider values bypass easing", () => {
  const model = {
    type: "tusi",
    center: [120, 140],
    scale: 100,
    timing: { start: 0, duration: 2 },
    slider: "t",
  }
  const a = L.state()
  a.params.t = 0.25
  same(L.expandModel(model, 0, a).at(-1).at, [120, 140])
  const x = L.expandModel(model, 0.5, L.state()).at(-1).at[0]
  approx(x, 120 + 100 * Math.cos(L.TAU * L.rates.smooth(0.25)))
})

test("Adaptive Poincaré chords stay within 0.08 logical pixel along the heptagon walk", (t) => {
  const h = L.hyperbolicTessellation(7, 3, 4)
  let worst = 0,
    chords = 0
  for (const k of [0, 0.1, 0.3, 0.5, 0.7, 0.9, 1]) {
    const g = L.mobiusWalk(h, [0.425, 0.12], k, 0.6 * k)
    for (const [i, j] of g.edges) {
      const a = g.vertices[i],
        b = g.vertices[j]
      const points = L.diskGeodesic(a, b, 0.08 / 208)
      same(a, points[0], 1e-7)
      same(b, points.at(-1), 1e-7)
      const d = 2 * (a[0] * b[1] - b[0] * a[1])
      if (Math.abs(d) < 1e-9) {
        for (const p of points) approx(a[0] * p[1] - p[0] * a[1], 0, 1e-8)
        continue
      }
      // The geodesic's circle meets the unit circle orthogonally.
      const u = 1 + a[0] ** 2 + a[1] ** 2,
        v = 1 + b[0] ** 2 + b[1] ** 2
      const x = (u * b[1] - v * a[1]) / d,
        y = (v * a[0] - u * b[0]) / d
      const r = Math.hypot(x - a[0], y - a[1])
      for (let n = 1; n < points.length; n++) {
        const [p, q] = [points[n - 1], points[n]]
        const sag = Math.abs(r - Math.hypot(x - (p[0] + q[0]) / 2, y - (p[1] + q[1]) / 2)) * 208
        worst = Math.max(worst, sag)
        chords++
        assert.ok(sag <= 0.080001, "Sagitta " + sag)
      }
    }
  }
  t.diagnostic(chords + " chords checked, largest deviation " + worst + " px")
})
test("Disk geodesic validates the pixel budget and preserves a radial segment", () => {
  assert.deepEqual(L.diskGeodesic([0.1, 0.2], [0.3, 0.6], 0.01), [
    [0.1, 0.2],
    [0.3, 0.6],
  ])
  for (const t of [0, -0.1, NaN, Infinity])
    assert.throws(() => L.diskGeodesic([0.1, 0.2], [0.3, 0.4], t), RangeError)
})

for (const [p, q, layers] of [
  [7, 3, 4],
  [4, 5, 2],
  [3, 7, 3],
  [5, 4, 0],
])
  test("Hyperbolic trails draw every geodesic exactly once • " + [p, q, layers], () => {
    const h = L.hyperbolicTessellation(p, q, layers)
    const target = [0.425, 0.12],
      rotation = 0.6,
      s = 208
    const m = {
      type: "honeycomb",
      p,
      q,
      layers,
      target,
      rotation,
      scale: s,
      center: [254, 284],
      timing: { start: 0, duration: 1, ease: "linear" },
    }
    for (const t of [0.86, 0, 1, 0.42]) {
      const g = L.mobiusWalk(h, target, t, rotation * t)
      const xy = ([x, y]) => [254 + s * x, 284 - s * y]
      const key = ([x, y]) => [x.toFixed(6), y.toFixed(6)].join(" ")
      const segments = (ps) => ps.slice(1).map((b, i) => [key(ps[i]), key(b)].sort().join("/"))
      const expected = g.edges.flatMap(([i, j]) =>
        segments(L.diskGeodesic(g.vertices[i], g.vertices[j], 0.08 / s).map(xy)),
      )
      const trails = L.expandModel(m, t, L.state()).filter(
        (item) => item.kind === "path" && !item.closed && !item.dash,
      )
      const actual = trails.flatMap((item) => segments(item.points))
      assert.deepEqual(actual.sort(), expected.sort())
      assert.ok(trails.length < g.edges.length)
    }
  })

test("Hyperbolic trails preserve shared endpoints and the complex quotient at the rim", () => {
  const h = L.hyperbolicTessellation(7, 3, 3)
  const base = [0.23, -0.6],
    theta = 0.719
  const cc = Math.cos(theta),
    ss = Math.sin(theta)
  const image = h.vertices.map((z) => {
    const x = z[0] - base[0],
      y = z[1] - base[1]
    const a = 1 - base[0] * z[0] - base[1] * z[1]
    const b = base[1] * z[0] - base[0] * z[1]
    const re = (x * a + y * b) / (a * a + b * b)
    const im = (y * a - x * b) / (a * a + b * b)
    const w = L.diskIsometry(z, base, theta)
    same(w, [cc * re - ss * im, ss * re + cc * im], 1e-14)
    return w
  })
  for (const tile of h.tiles) {
    for (const [j, i] of tile.indices.entries()) {
      const u = image[i],
        v = image[tile.indices[(j + 1) % tile.indices.length]]
      const p = L.diskGeodesic(u, v, 0.08 / 208)
      assert.equal(p[0], u)
      assert.equal(p.at(-1), v)
      const rev = L.diskGeodesic(v, u, 0.08 / 208).reverse()
      assert.equal(p.length, rev.length)
      for (let k = 1; k < p.length - 1; k++) same(p[k], rev[k], 1e-11)
    }
  }
})
