import test from "node:test"
import assert from "node:assert/strict"
import * as g from "../dist/geometry/index.js"
import * as c from "../dist/complex/index.js"
import * as a from "../dist/graphing/index.js"
import * as d from "../dist/discrete/index.js"
import * as s from "../dist/spatial3d/index.js"
import * as m from "../dist/math.js"
import * as l from "../dist/layout/index.js"
import * as e from "../dist/easing.js"
const near = (a, b, t = 1e-8) => assert.ok(Math.abs(a - b) < t, a + " ≠ " + b)
const point = (a, b, t) => a.forEach((v, i) => near(v, b[i], t))
const A = [0, 0],
  B = [4, 0],
  C = [0, 3],
  abc = [A, B, C],
  unit = g.Circle(A, 1)
const cases = {
  "reject nonfinite points": () => assert.throws(() => g.Point(Infinity, 0)),
  "ray facing away": () => assert.equal(g.lineIntersection(g.Ray(B, [5, 0]), g.Line(A, C)), null),
  "finite segment exclusion": () =>
    assert.equal(g.lineIntersection(g.Segment(A, [1, 0]), g.Line(B, C)), null),
  "line extension": () => point(g.lineIntersection(g.Line(A, [1, 0]), g.Line(B, C)), B),
  "parallel lines": () =>
    assert.equal(g.lineIntersection(g.Line(A, B), g.parallelThrough(C, g.Line(A, B))), null),
  "circle tangent": () =>
    assert.deepEqual(g.circleIntersections(unit, g.Circle([2, 0], 1)), [[1, 0]]),
  "disjoint circles": () => assert.deepEqual(g.circleIntersections(unit, g.Circle(B, 1)), []),
  "internal circles": () =>
    assert.deepEqual(g.circleIntersections(unit, g.Circle([0.2, 0], 0.1)), []),
  "two intersections": () =>
    g.circleIntersections(unit, g.Circle([1, 0], 1)).forEach(([x, y]) => {
      near(x, 0.5)
      near(Math.abs(y), Math.sqrt(0.75))
    }),
  "inversion of touching circle": () =>
    point(g.invertCircle(g.Circle([1, 0], 1), unit).a, [0.5, 0]),
  "inversion at pole": () => assert.throws(() => g.invertPoint(A, unit)),
  "inversion preserves unit circle": () => assert.deepEqual(g.invertCircle(unit, unit), unit),
  "right triangle circumcenter": () => point(g.circumcenter(...abc), [2, 1.5]),
  "right triangle orthocenter": () => point(g.orthocenter(...abc), A),
  "right triangle incenter": () => point(g.incenter(...abc), [1, 1]),
  "exradius opposite origin": () => near(g.excircle(...abc).radius, 6),
  "collinear failure": () => assert.throws(() => g.circumcenter(A, B, [9, 0])),
  "right angle marker": () => point(g.angleMarker(B, A, C, 1, "right")[0][1], [1, 1]),
  "double arcs": () => near(m.norm(g.angleMarker(B, A, C, 1, "double")[1][0]), 1.24),
  "tick bisector": () => point(g.midpoint(...g.tickMarks(A, B)[0]), [2, 0]),
  "trace is bounded": () => {
    const t = new g.TracedPath(2)
    ;[A, A, B, C].forEach((p) => t.push(p))
    assert.deepEqual(t.points, [B, C])
    t.reset()
    assert.equal(t.points.length, 0)
  },
  "vertical half-plane geodesic": () =>
    assert.deepEqual(g.halfPlaneGeodesic([1, 1], [1, 2]), [
      [1, 1],
      [1, 2],
    ]),
  "half-plane arc above boundary": () =>
    assert.ok(g.halfPlaneGeodesic([1, 1], [-2, 1]).every((p) => p[1] >= 0)),
  "disk diameter": () => assert.equal(g.diskGeodesic([0.2, 0.2], [-0.5, -0.5]).length, 2),
  "disk orthogonality": () => {
    const p = g.diskGeodesic([0.2, 0.7], [0.6, -0.4])
    const o = g.circumcircle(p[0], p[2], p.at(-1))
    near(m.norm(o.center) ** 2 - o.radius ** 2, 1)
    assert.ok(p.every((x) => m.norm(x) < 1))
  },
  "disk isometry origin": () => point(g.diskIsometry([0.4, 0.2], [0.4, 0.2]), A),
  "sphere octant": () =>
    near(
      g.sphericalExcess([
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ]),
      Math.PI / 2,
    ),
  "dual involution": () => {
    const tri = [[1, 0, 0], [0, 1, 0], g.unit3([1, 1, 1])]
    g.polarDual(g.polarDual(tri)).forEach((p, i) => point(p, tri[i]))
  },
  "great circle length": () =>
    point(g.greatCircle([1, 0, 0], [0, 1, 0], 2)[1], [Math.SQRT1_2, Math.SQRT1_2, 0]),
  "antipodal ambiguity": () => assert.throws(() => g.greatCircle([1, 0, 0], [-1, 0, 0])),
  "pole reciprocal": () => assert.equal(a.plot((x) => 1 / x, [-1, 1]).length, 2),
  "floor jumps": () => assert.equal(a.plot(Math.floor, [-4, 4]).length, 8),
  "shifted finite jump": () => assert.equal(a.plot((x) => +(x > 0.217), [-1, 1]).length, 2),
  "tangent poles": () => assert.equal(a.plot(Math.tan, [-4, 4]).length, 3),
  "double pole": () => assert.equal(a.plot((x) => 1 / (x * x - 1), [-2, 2]).length, 3),
  "oscillatory singularity": () =>
    assert.ok(a.plot((x) => Math.sin(1 / x), [-1, 1]).every((p) => p[0][0] * p.at(-1)[0] > 0)),
  "steep finite line stays connected": () =>
    assert.equal(a.plot((x) => 1e4 * x, [-1, 1]).length, 1),
  "parametric cusp": () =>
    assert.ok(a.parametric((t) => [t * t, t ** 3], [-2, 2])[0].some((p) => m.norm(p) < 1e-10)),
  "polar circle closes": () => {
    const p = a.polar(() => 1)[0]
    point(p[0], p.at(-1))
  },
  "more samples on curvature": () =>
    assert.ok(a.plot((x) => x ** 3, [-1, 1])[0].length > a.plot((x) => x, [-1, 1])[0].length),
  "reject unbounded work": () => assert.throws(() => a.plot(Math.sin, [0, 10], { budget: 5 })),
  "segment clip": () =>
    assert.deepEqual(a.clipSegment([-2, 0], [2, 0], [-1, 1, -1, 1]), [
      [-1, 0],
      [1, 0],
    ]),
  "area closed": () => {
    const p = a.areaBetween((x) => x, Math.sqrt, [0, 1])
    point(p[0], p.at(-1))
  },
  "area refuses poles": () =>
    assert.throws(() =>
      a.areaBetween(
        (x) => 1 / x,
        (x) => x,
        [-1, 1],
      ),
    ),
  "midpoint sum": () => near(a.riemann((x) => x, [0, 1], 5).sum, 0.5),
  "trapezoid exact affine": () => near(a.riemann((x) => 3 * x + 2, [0, 2], 7, "trapezoid").sum, 10),
  "Darboux certified upper": () =>
    near(a.riemann(Math.sin, [0, Math.PI], 1, "upper", () => [0, 1]).sum, Math.PI),
  "Darboux lower sampled": () => near(a.riemann((x) => x * x, [0, 1], 2, "lower").sum, 0.125),
  "implicit circle": () => {
    const p = a.implicit((x, y) => x * x + y * y - 1, [-2, 2, -2, 2], 41, 0, "cubic")
    assert.equal(p.length, 1)
    p.flat().forEach((v) => near(m.norm(v), 1, 1e-6))
  },
  "saddle connectivity": () =>
    assert.equal(a.implicit((x, y) => x * y + 0.1, [-1, 1, -1, 1], 1).length, 2),
  "half plane fill": () =>
    assert.ok(
      a
        .region((x, y) => x + y, [-1, 1, -1, 1], 5)
        .flat()
        .every(([x, y]) => x + y < 1e-10),
    ),
  contours: () =>
    assert.equal(a.contours((x) => x, [-1, 1, -1, 1], [0, 0.5]).flatMap((c) => c.curves).length, 2),
  "heatmap midpoint": () => near(a.heatmap((x, y) => x * y, [0, 1, 0, 1], 1)[0].value, 0.25),
  "zero field": () =>
    assert.deepEqual(
      a.vectorField(() => A, [0, 1, 0, 1]),
      [],
    ),
  "RK4 exponential": () => near(a.rk4((p) => p, [1, 0], 0.01)[0], Math.exp(0.01), 1e-11),
  "stream exits": () =>
    assert.equal(a.streamplot(() => [1, 0], [A], [-1, 1, -1, 1], 50, 0.25)[0].length, 5),
  "rational label": () => assert.equal(a.fraction(-0.75), "-\\frac{3}{4}"),
  "pi label": () => assert.equal(a.fraction(Math.PI / 2, true), "\\frac{\\pi}{2}"),
  "log midpoint": () => near(a.ticks([1, 100], 1, "log")[1].position, 0.5),
  "log invalid": () => assert.throws(() => a.ticks([0, 2], 1, "log")),
  "polar spokes": () => point(a.polarAxes(2).spokes[3].end, [0, 2]),
  "complex product": () => point(c.square([1, 2]), [-3, 4]),
  "complex quotient": () => point(c.divide([1, 2], [1, 1]), [1.5, 0.5]),
  "exp log": () => point(c.expComplex(c.logComplex([-1, -2])), [-1, -2]),
  "singular Mobius": () => assert.throws(() => c.mobius(A, B, A, C)),
  "Mobius inversion": () => point(c.mobius(A, [1, 0], [1, 0], A)([0, 1]), [0, -1]),
  "homotopy avoids starting pole": () => point(c.homotopy(A, c.reciprocal, 0), A),
  "logarithmic midpoint": () =>
    point(
      c.homotopy([1, 0], () => [4, 0], 0.5, true),
      [2, 0],
    ),
  "branch cut": () =>
    assert.ok(new c.ConformalGrid(c.logComplex).warp(1).some((v) => v.lines.length > 1)),
  "domain zero": () => assert.equal(c.phaseColor(A), "#000000"),
  "phase hue": () => assert.notEqual(c.phaseColor([1, 0]), c.phaseColor([0, 1])),
  "phasor length": () => near(m.dist(...c.phasors([0.5, 7], 2).slice(1)), Math.SQRT1_2),
  Basel: () => near(c.zeta([2, 0])[0], Math.PI ** 2 / 6),
  "first critical zero": () => near(m.norm(c.zeta([0.5, 14.134725141734693], 80)), 0, 1e-9),
  "unity polygon": () => point(c.rootsOfUnity(7).reduce(m.add, A), A),
  "Farey order": () => assert.equal(c.farey(5).length, 11),
  "Ford tangency": () => {
    const f = c.fordCircles(8)
    f.slice(1).forEach((p, i) => near(m.dist(p.center, f[i].center), p.radius + f[i].radius))
  },
  "basis interpolation": () =>
    point(
      d.ApplyMatrix(
        [
          [2, 1],
          [0, 2],
        ],
        [1, 1],
        0.5,
      ),
      [2, 1.5],
    ),
  "3D matrix": () =>
    point(
      d.ApplyMatrix(
        [
          [0, 1, 0],
          [0, 0, 1],
          [1, 0, 0],
        ],
        [1, 2, 3],
      ),
      [2, 3, 1],
    ),
  "3D grid": () =>
    assert.equal(
      d.linearGrid3D(
        [
          [1, 0, 0],
          [0, 1, 0],
          [0, 0, 1],
        ],
        1,
        2,
      ).lines.length,
      27,
    ),
  "eigen equations": () => {
    const M = [
      [2, 1],
      [1, 1],
    ]
    for (const { value, vector } of d.eigenvectors(M))
      point(d.ApplyMatrix(M, vector), m.scale(vector, value))
  },
  "complex eigenpair": () =>
    assert.deepEqual(
      d.eigenvectors([
        [0, -1],
        [1, 0],
      ]),
      [],
    ),
  "signed determinant": () =>
    near(
      d.LinearTransformGrid(
        [
          [0, 2],
          [1, 0],
        ],
        1,
      ).area,
      -2,
    ),
  "DAG cycles": () =>
    assert.throws(() =>
      d.layeredDAG({
        n: 2,
        edges: [
          [0, 1],
          [1, 0],
        ],
      }),
    ),
  "bipartite columns": () => point(d.bipartite(3, 2)[1], [-1, 0]),
  "spanning tree": () =>
    assert.deepEqual(
      d.spanningTree(
        {
          n: 3,
          edges: [
            [0, 1],
            [0, 2],
            [1, 2],
          ],
        },
        [2, 5, 1],
      ),
      [
        [1, 2],
        [0, 1],
      ],
    ),
  "BFS depth": () =>
    assert.deepEqual(
      d.bfs({
        n: 4,
        edges: [
          [0, 2],
          [2, 1],
        ],
      }).distance,
      [0, 2, 1, Infinity],
    ),
  "spring reproducibility": () =>
    assert.deepEqual(d.springLayout(d.ramsey(5)), d.springLayout(d.ramsey(5))),
  "planar harmonic interior": () => point(d.planar(d.ramsey(4), [0, 1, 2])[3], A),
  "max flow": () =>
    near(
      d.networkFlow(
        {
          n: 4,
          edges: [
            [0, 1],
            [0, 2],
            [1, 2],
            [1, 3],
            [2, 3],
          ],
        },
        [3, 2, 1, 2, 4],
      ).value,
      5,
    ),
  "Ramsey lower example": () => assert.equal(d.ramsey(5).triangles.length, 0),
  "Ramsey witness": () => assert.ok(d.ramsey(6).triangles.length > 0),
  "greedy coloring": () => assert.equal(new Set(d.vertexColors(d.ramsey(4))).size, 4),
  "matrix shape": () => assert.throws(() => d.matrix([[1], [2, 3]])),
  "tensor separator": () => assert.ok(d.tensor([[[1]], [[2]]]).includes("big")),
  "diagram endpoint": () =>
    point(
      d.commutativeDiagram(
        [
          ["a", "b"],
          ["c", "d"],
        ],
        [[0, 3, "f"]],
      ).arrows[0].to,
      [1, 1],
    ),
  "orthographic depth": () =>
    point(new s.ThreeDStage({ theta: 0, phi: 0 }).project([0, 2, 0]).p, [480, 270]),
  "perspective scaling": () =>
    point(
      new s.ThreeDStage({ theta: 0, phi: 0, projection: "perspective" }).project([1, 3, 0]).p,
      [720, 270],
    ),
  "near plane rejected": () =>
    assert.throws(() =>
      new s.ThreeDStage({ theta: 0, phi: 0, projection: "perspective" }).project([0, 7, 0]),
    ),
  "orbit midpoint": () => near(s.orbitCamera({ theta: 0 }, { theta: 2 }, 0.5).theta, 1),
  "depth sorting": () => {
    const p = new s.ThreeDStage().mesh(s.torus())
    assert.ok(p.every((q, i) => !i || q.depth >= p[i - 1].depth))
  },
  "surface count": () => assert.equal(s.heightField(Math.hypot, [-1, 1, -1, 1], 7, 9).length, 63),
  "level slice": () =>
    assert.ok(
      s
        .levelSlice(s.torus(), 0.17)
        .flat()
        .every((p) => Math.abs(p[2] - 0.17) < 1e-9),
    ),
  "tangent plane": () =>
    s
      .tangentPlane((x, y) => x * x + y * y, [1, 1])
      .vertices.forEach(([x, y, z]) => near(z, 2 * x + 2 * y - 2)),
  "unit cell": () => assert.equal(s.crystalLattice().bonds.length, 12),
  "flux closure": () => {
    const p = s.fluxLine(1, 0.4, 2, 3)
    point(p[0], p.at(-1))
  },
  "back arcs": () =>
    assert.ok(
      new s.ThreeDStage()
        .sphericalTriangle([
          [1, 0, 0],
          [0, -1, 0],
          [0, 0, 1],
        ])
        .arcs.some((p) => p.back),
    ),
  "black white ratio": () => near(l.contrast("#ffffff", "#000000"), 21),
  "box contact": () => assert.equal(l.overlaps(l.boxAt(A, 4, 4), l.boxAt(B, 4, 4)), false),
  "stroke width": () =>
    assert.ok(l.intersects(l.boxAt(A, 2, 2), { a: [-4, 2], b: [4, 2], radius: 1.2 })),
  "crowded labels": () => {
    const boxes = l.solve(Array.from({ length: 5 }, () => ({ anchor: [120, 120], w: 18, h: 20 })))
    assert.deepEqual(l.collisions(boxes, []), { overlaps: [], clipped: [] })
  },
  "corner placement": () => assert.ok(!l.clipped(l.solve([{ anchor: A, w: 24, h: 24 }])[0])),
  "bezier quadratic": () => near(e.bezier(0, 0, 1)(0.5), 0.25),
  "rush symmetry": () => near(e.rushFrom(0.3) + e.rushInto(0.7), 1),
  "reversible ease": () => near(e.thereAndBack(0.6), e.thereAndBack(0.4)),
  "critical spring": () => near(e.spring(1), 1),
  anticipation: () => assert.ok(e.runningStart(0.2) < 0),
}
for (const [name, fn] of Object.entries(cases)) test(name, fn)
for (const [name, tri] of Object.entries({
  acute: [
    [1, 4],
    [0, 0],
    [4, 1],
  ],
  obtuse: [
    [-2, 3],
    [0, 0],
    [6, 1],
  ],
  scalene: [
    [0, 8],
    [-1, -1],
    [4, 2],
  ],
  translated: [
    [10, 20],
    [14, 20],
    [10, 23],
  ],
  clockwise: [C, B, A],
})) {
  const [a, b, c] = tri,
    o = g.circumcircle(...tri),
    h = g.orthocenter(...tri),
    k = g.ninePointCircle(...tri)
  test(name + " • circumradii", () => tri.forEach((p) => near(m.dist(p, o.center), o.radius)))
  test(name + " • Euler line", () => point(m.mix(o.center, h, 1 / 3), g.centroid(...tri)))
  test(name + " • altitude", () => near(m.dot(m.sub(a, h), m.sub(c, b)), 0))
  test(name + " • nine points", () =>
    tri.forEach((p, i) => {
      const q = tri[(i + 1) % 3],
        r = tri[(i + 2) % 3]
      for (const x of [g.midpoint(q, r), g.midpoint(p, h), g.perpendicularFoot(p, g.Line(q, r))])
        near(m.dist(x, k.center), k.radius)
    }),
  )
  test(name + " • incircle contacts", () => {
    const t = g.incircle(...tri)
    tri.forEach((p, i) =>
      near(m.dist(t.center, g.perpendicularFoot(t.center, g.Line(p, tri[(i + 1) % 3]))), t.radius),
    )
  })
  test(name + " • inversion involution", () => point(g.invertPoint(g.invertPoint(a, o), o), a))
}

test("SVG numbers retain the v1 decimal spelling on all thousandth suffixes", () => {
  const xs = [
    -1e25, -0.0004, -0, 0, 0.00049999, 0.0005, 0.9995, 1.99999, 480, 960, 2147483.647, 2147483.648,
    1e24,
  ]
  for (const x of xs) {
    const pts = m.seq(1000, (i) => [x + i / 1000, x - i / 1000])
    const expected = pts
      .map(([a, b], i) => (i ? "L" : "M") + m.round(a) + " " + m.round(b))
      .join("")
    assert.equal(m.pathData(pts), expected)
    assert.equal(m.pathData(pts, true), expected + "Z")
  }
  assert.equal(m.pathData([], true), "")
  for (const p of [
    [0, NaN],
    [Infinity, 2],
    [-Infinity, 10],
  ])
    assert.throws(() => m.pathData([[0, 0], p]), RangeError)
})

test("Colour interpolation preserves per-channel v1 rounding and clamping", () => {
  const pigments = [
    "#000000",
    "#000001",
    "#0100ff",
    "#FFC27A",
    "#61c8ff",
    "#0a1633",
    "#ffffff",
    "#abc",
  ]
  const reference = (a, b, t) =>
    "#" +
    [1, 3, 5]
      .map((i) => {
        const start = parseInt(a.slice(i, i + 2), 16)
        const end = parseInt(b.slice(i, i + 2), 16)
        return Math.round(start + (end - start) * Math.max(0, Math.min(t, 1)))
          .toString(16)
          .padStart(2, "0")
      })
      .join("")
  for (const a of pigments)
    for (const b of pigments) {
      for (const t of [-Infinity, -0.25, 0, 0.003, 0.5, 0.75, 1, 1.5, Infinity, NaN])
        assert.equal(m.hexMix(a, b, t), reference(a, b, t))
      for (let i = 0; i < 256; i++) {
        const t = (i + 0.5) / 256
        assert.equal(m.hexMix(a, b, t), reference(a, b, t))
      }
    }
})

test("Sampling preserves callback order and checks counts before touching the callback", () => {
  const seen = []
  assert.deepEqual(
    m.seq(4, (...args) => {
      seen.push(args)
      return args[0] ** 2
    }),
    [0, 1, 4, 9],
  )
  assert.deepEqual(seen, [[0], [1], [2], [3]])
  for (const n of [-2, 0, 3.5, Infinity, NaN, 100001])
    assert.throws(() => m.seq(n, () => assert.fail("Bad count")), RangeError)
})

test("Fixed lighting can be reused across orbits, projections and front-face culling", () => {
  const faces = s.torus(1, 0.43, 22, 11)
  const shades = new WeakMap()
  for (const projection of ["perspective", "orthographic"]) {
    const view = new s.ThreeDStage({ projection })
    for (const theta of [0, 1.5, 3, 4.5, 6, 1]) {
      view.camera.theta = theta
      for (const cull of [true, false])
        assert.deepEqual(view.mesh(faces, cull, shades), view.mesh(faces, cull))
    }
  }
  for (const face of faces) assert.ok(shades.has(face))
})

test("The normal projection path responds to live mesh and lighting edits", () => {
  const view = new s.ThreeDStage()
  const face = {
    color: "#0099ff",
    vertices: [
      [0, 0, 1],
      [0, 1, 0],
      [1, 0, 0],
    ],
  }
  const shade = () => view.mesh([face])[0].fill
  const before = shade()
  view.light = [1, 0, 0]
  assert.notEqual(shade(), before)
  const lit = shade()
  face.color = "#ff9900"
  assert.notEqual(shade(), lit)
  const orange = shade()
  face.vertices[0][2] = 0
  assert.notEqual(shade(), orange)
})
