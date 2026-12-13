import { test } from "node:test"
import assert from "node:assert/strict"
import * as L from "lyranim"

const near = (a, b, e = 1e-8) => assert.ok(Math.abs(a - b) <= e, a + " ≠ " + b)
const point = (a, b, e) => a.forEach((x, i) => near(x, b[i], e))
const zview = (opts = {}) =>
  new L.ThreeDStage({ theta: 0, phi: Math.PI / 2, ...opts }, [200, 200], 100)
const perspective = { projection: "perspective", focal: 3 }
const facet = (z = 0) => ({
  color: "#117733",
  vertices: [
    [-1, -1, z],
    [1, -1, z],
    [1, 1, z],
    [-1, 1, z],
  ],
})
const ring = { kind: "torus", major: 1, minor: 0.4 }
const line = [
  [-2, 0, -1],
  [2, 0, -1],
]
const check = (spans, starts, back = starts.map((_, i) => !!(i % 2))) => {
  assert.equal(
    spans.length,
    starts.length,
    JSON.stringify(spans.map((g) => [g.from, g.to, g.back])),
  )
  for (const [i, g] of spans.entries()) {
    near(g.from, starts[i])
    near(g.to, starts[i + 1] ?? 1)
    assert.equal(g.back, back[i])
    assert.ok(g.points.every((p) => p.every(Number.isFinite)))
    if (i) assert.deepEqual(g.points[0], spans[i - 1].points.at(-1))
  }
}
const cases = {
  "orthographic hemisphere": () => {
    const g = zview().greatCircle([0, 0, 1], [1, 0, 0], true)
    check(g, [0, 0.25, 0.75])
    near(L.dist(g[0].points.at(-1), [200, 200]), 100)
  },
  "oblique view direction equals depth": () => {
    const stage = zview({ phi: 0.42, theta: 1.2, gamma: -0.87 }),
      v = [1, -2, 3]
    near(L.dot3(L.viewDirection(stage), v), stage.project(v).depth)
  },
  "perspective double limb crossing between hidden endpoints": () => {
    const st = zview({ ...perspective, focal: 2 }),
      a = [-1, 0, 0.1],
      b = [1, 0, 0.1]
    const start = Math.atan2(1, 0.1),
      f = (start - Math.PI / 3) / (2 * start)
    const g = st.greatCircle(a, b)
    check(g, [0, f, 1 - f], [true, false, true])
    near(L.dist(g[1].points[0], st.center), 200 / Math.sqrt(3))
    assert.equal(st.spherePath([a, b]).length, 3)
  },
  "coincident apparent contour is a solid path": () =>
    check(zview().greatCircle([1, 0, 0], [0, 1, 0], true), [0]),
  "offset sphere and tilted perspective": () => {
    const st = zview({ ...perspective, gamma: 0.5, phi: 0.28 }),
      center = [0.4, -0.4, 0.25],
      radius = 0.9
    const d = L.unit3(L.add3(L.scale3(L.viewDirection(st), 3), L.scale3(center, -1)))
    const span = L.greatCircleVisibility(st, d, L.cross3(d, [1, 0, 0]), {
      center,
      radius,
      full: true,
    })
    const r = radius / Math.hypot(...L.add3(L.scale3(L.viewDirection(st), 3), L.scale3(center, -1)))
    const f = Math.acos(r) / L.TAU
    check(span, [0, f, 1 - f])
  },
  "antipodal plane must be chosen explicitly": () =>
    assert.throws(() => zview().greatCircle([1, 0, 0], [-1, 0, 0])),
  "single point sphere": () => assert.equal(zview().spherePath([[0, 0, -1]])[0].back, true),
  "sphere entry event and exit limb": () => {
    const s = zview()
    check(s.hiddenLine(line, [{ kind: "sphere" }]), [0, 0.25, 0.75])
    check(
      s.hiddenLine(
        [
          [-2, 0, 0.6],
          [2, 0, 0.6],
        ],
        [{ kind: "sphere" }],
      ),
      [0, 0.3, 0.7],
    )
  },
  "perspective silhouette": () => {
    const f = (2 - 4 / Math.sqrt(8)) / 4
    check(zview(perspective).hiddenLine(line, [{ kind: "sphere" }]), [0, f, 1 - f])
  },
  "sphere tangent is not hidden": () =>
    check(
      zview().hiddenLine(
        [
          [-4, 1, -3],
          [4, 1, -3],
        ],
        [{ kind: "sphere" }],
      ),
      [0],
    ),
  "rays from an on-surface point": () => {
    const eye = L.occlusion(zview(), [{ kind: "sphere", center: [1, 2, -2], radius: 2 }])
    assert.equal(eye.back([1, 2, 0]), false)
    assert.equal(eye.back([1, 2, -4]), true)
  },
  "plane event": () =>
    check(
      zview().hiddenLine(
        [
          [0, -0.2, 1],
          [0, 0.4, -3],
        ],
        [{ kind: "plane", point: [0, 0, 0], normal: [0, 0, 2] }],
      ),
      [0, 0.25],
    ),
  "tilted plane with perspective": () =>
    check(
      zview(perspective).hiddenLine(line, [
        { kind: "plane", point: [0, 0, 0], normal: [-1, 0, 1] },
      ]),
      [0, 0.25],
    ),
  "front-facing square": () => check(zview().hiddenLine(line, [facet()]), [0, 0.25, 0.75]),
  "two-sided facets": () =>
    check(zview().hiddenLine(line, [{ vertices: facet().vertices.reverse() }]), [0, 0.25, 0.75]),
  "camera perspective accounts for square depth": () =>
    check(zview(perspective).hiddenLine(line, [facet()]), [0, 1 / 6, 5 / 6]),
  "two overlapping occluders become one blocked interval": () =>
    check(
      zview().hiddenLine(line, [facet(), { kind: "sphere", center: [0.7, 0, 0.2], radius: 0.7 }]),
      [0, 0.25, 0.85],
    ),
  "coplanar edge remains visible": () => check(zview().hiddenLine(line, [facet(-1)]), [0]),
  "occlusion through a triangle tip": () =>
    check(
      zview().hiddenLine(
        [
          [-4, 1, -1],
          [4, 1, -1],
        ],
        [
          {
            vertices: [
              [-1, -1, 0],
              [1, -1, 0],
              [0, 1, 0],
            ],
          },
        ],
      ),
      [0],
    ),
  "cube clips its back edges": () => {
    const cube = L.polyhedron(
      [...facet().vertices, ...facet(-1).vertices],
      [
        [0, 1, 2, 3],
        [1, 2, 6, 5],
        [4, 5, 6, 7],
      ],
    )
    const scene = L.occlusion(zview({ theta: 0.4, phi: 1.2 }), cube)
    assert.ok(scene.back([0, 0, -1]))
    assert.ok(!scene.back([0, 0, 0]))
  },
  "general plane splitter conserves area": () => {
    const { above, below, coplanar } = L.splitAtPlane([facet()], [0.3, 0.1, 0], [1, 1, 0])
    const area = ({ vertices: v }) =>
      v.reduce((a, p, i) => a + 0.5 * L.cross(p, v[(i + 1) % v.length]), 0)
    assert.equal(coplanar.length, 0)
    near(area(above[0]) + area(below[0]), 4)
    near(area(above[0]), 1.28)
  },
  "intersecting plates are ordered around their intersection": () => {
    const cross = {
      color: "#fe9551",
      vertices: [
        [-1, -1, -1],
        [1, -1, 1],
        [1, 1, 1],
        [-1, 1, -1],
      ],
    }
    const faces = L.orderedFaces(zview(), [cross, facet()])
    assert.equal(faces.length, 3)
    assert.ok(faces[0].vertices.every((p) => p[2] <= 0))
    assert.ok(faces[2].vertices.every((p) => p[2] >= 0))
    assert.equal(zview().occludedMesh([cross, facet()]).length, 3)
  },
  "depth captures front of overlapping patches": () => {
    const z = new L.DepthBuffer(zview(), [facet(-2), facet(2), facet(0)])
    near(z.depthAt([201.5, 204.5]), 2)
    assert.equal(z.depthAt([0, 0]), -Infinity)
    assert.equal(z.depthAt([-20, 20]), -Infinity)
  },
  "depth preserves subpixel crossing": () => {
    const z = new L.DepthBuffer(zview(), [facet()], { scale: 2 })
    check(z.split(line), [0, 0.25, 0.75])
    check(
      z.split(
        [
          [-0.5, 0, 1],
          [0.5, 0, -3],
        ],
        0,
      ),
      [0, 0.25],
    )
  },
  "perspective depth interpolation": () => {
    const stage = zview(perspective),
      z = new L.DepthBuffer(stage, [facet()])
    check(
      z.split(
        [
          [-0.5, 0, 1],
          [0.5, 0, -3],
        ],
        0,
      ),
      [0, 0.25],
    )
    check(
      z.split(
        [
          [-0.5, 0, -3],
          [0.5, 0, 1],
        ],
        0,
      ),
      [0, 0.75],
      [true, false],
    )
  },
  "tilted patch uses reciprocal z": () => {
    const stage = zview(perspective)
    const z = new L.DepthBuffer(
      stage,
      L.heightField((x) => x, [-1, 1, -1, 1], 1),
    )
    const u = 0.405
    near(z.depthAt([240.5, 200.5]), (3 * u) / (3 + u))
    stage.orbit(214, 124)
    assert.ok(z.back([0.5, 0, 0]))
  },
  "allocation guard": () => assert.throws(() => new L.DepthBuffer(zview(), [], { width: 1e9 })),
  "axial view through torus bore": () =>
    check(zview().hiddenLine(line, [ring]), [0, 0.15, 0.35, 0.65, 0.85]),
  "rotated offset torus": () =>
    check(
      new L.ThreeDStage({ theta: 0, phi: 0 }).hiddenLine(
        [
          [0, -1, 0],
          [4, -1, 0],
        ],
        [{ ...ring, axis: [0, 1, 0], center: [2, 0, 0] }],
      ),
      [0, 0.15, 0.35, 0.65, 0.85],
    ),
  "self-occlusion beyond the tube normal": () => {
    const view = new L.ThreeDStage({ theta: 0, phi: 0 })
    const ray = L.occlusion(view, [ring])
    assert.equal(ray.back([0, -0.6, 0]), true)
    assert.equal(ray.back([0, 1.4, 0]), false)
  },
  "non-integral flux winding rejected": () =>
    assert.throws(() => L.torusFlux(zview(), 1, 0.3, 1, 0.5)),
  "invalid major radius rejected": () => assert.throws(() => L.torusFlux(zview(), 0.2, 0.3)),
  "dashed hidden path and solid visible path": () => {
    const paths = L.visibilityPaths(zview().hiddenLine(line, [facet()]))
    assert.equal(paths[0].dash, "5 5")
    assert.ok(paths[0].opacity < 0.5)
    assert.equal(paths[1].dash, undefined)
    point(paths[0].points[0], paths[1].points.at(-1))
  },
}
for (const [name, fn] of Object.entries(cases)) test("Occlusion • " + name, fn)
for (const projection of ["orthographic", "perspective"])
  for (const phi of [0, 0.35, 1.012, Math.PI / 2])
    test("Flux visibility vs quartic ray minima • " + projection + " φ=" + phi, () => {
      const stage = new L.ThreeDStage({ projection, phi })
      const ray = L.occlusion(stage, [{ ...ring, minor: 0.43 }]),
        arcs = L.torusFlux(stage, 1, 0.43, 2, 5)
      assert.ok(arcs.length >= 6)
      point(arcs[0].points[0], arcs.at(-1).points.at(-1))
      for (let j = 0; j < 1500; j++) {
        const t = (j + 0.3) / 1500,
          ang = t * L.TAU,
          f = 1 + 0.43 * Math.cos(5 * ang)
        const v = [f * Math.cos(2 * ang), f * Math.sin(2 * ang), 0.43 * Math.sin(5 * ang)]
        assert.equal(arcs.find((s) => t <= s.to).back, ray.back(v), "parameter " + t)
      }
    })
test("Flux • near-grazing rays in both winding directions", () => {
  for (const [p, q] of [
    [-2, 5],
    [1, 0],
    [0, 1],
    [3, -4],
    [8, 5],
    [1, 1],
    [3, 12],
  ])
    for (let i = 0; i < 16; i++) {
      const phase = i * 0.61,
        stage = new L.ThreeDStage({
          phi: i * 0.22 - 1.4,
          theta: i * 0.7,
          projection: i % 2 ? "orthographic" : "perspective",
          focal: 2.35,
        })
      const o = L.occlusion(stage, [{ kind: "torus", major: 1, minor: 0.5 }]),
        arcs = L.torusFlux(stage, 1, 0.5, p, q, phase)
      for (let j = 0; j < 500; j++) {
        const t = (j + 0.31) / 500,
          a = 2 * Math.PI * t,
          m = 1 + 0.5 * Math.cos(q * a + phase),
          pt = [m * Math.cos(p * a), m * Math.sin(p * a), 0.5 * Math.sin(q * a + phase)]
        assert.equal(o.back(pt), arcs.find((x) => x.to >= t).back, JSON.stringify({ p, q, i, t }))
      }
    }
})
test("Sphere • resolve an inward direction 1e-8 behind the limb", () => {
  const eye = L.occlusion(zview(), [{ kind: "sphere" }])
  assert.ok(eye.back(L.unit3([1, 0, -1e-8])))
  assert.ok(!eye.back(L.unit3([1, 0, 1e-8])))
})

for (const projection of ["orthographic", "perspective"])
  test("Closed-solid culling preserves the front of every torus facet • " + projection, () => {
    const faces = L.torus(1, 0.43, 44, 22)
    for (const [theta, phi] of [
      [0.33, 0.42],
      [2.1, -0.72],
      [0.9, 1.21],
      [1.1, 0.01],
    ]) {
      const stage = new L.ThreeDStage({ theta, phi, gamma: 0.47, projection, focal: 4.2 })
      const direction = [
        Math.sin(theta) * Math.cos(phi),
        Math.cos(theta) * Math.cos(phi),
        Math.sin(phi),
      ]
      const visible = faces.filter(({ vertices: [a, b, c] }) => {
        const n = L.cross3(L.add3(b, L.scale3(a, -1)), L.add3(c, L.scale3(a, -1)))
        const ray =
          projection === "perspective"
            ? L.add3(L.scale3(direction, 4.2), L.scale3(a, -1))
            : direction
        return L.dot3(n, ray) > 0
      })
      const front = stage.mesh(faces, true)
      assert.deepEqual(front, stage.mesh(visible))
      assert.equal(stage.mesh(faces).length, 44 * 22)
      assert.ok(visible.length > 300 && visible.length < 600)
    }
  })

for (const [p, q, theta, phi, phase, focal] of [
  [2, 5, 3.140529247910864, 0.7150417827298051, 0],
  [-3, 7, -0.77, 0.92, 0.25, 1.495],
  [13, 17, -0.61, -0.15, 0.52, 2.125],
  [33, -31, 0.82, 0.34, 1.2],
]) {
  test("Flux • quartic check on both sides of each cut for (" + p + "," + q + ")", () => {
    const stage = new L.ThreeDStage({
      theta,
      phi,
      gamma: 0.44,
      ...(focal ? { projection: "perspective", focal } : {}),
    })
    const ray = L.occlusion(stage, [{ ...ring, minor: 0.43 }])
    const arcs = L.torusFlux(stage, 1, 0.43, p, q, phase)
    assert.ok(arcs.length > 2)
    for (const [i, arc] of arcs.entries()) {
      if (i) {
        const a = arcs[i - 1]
        assert.notEqual(a.back, arc.back)
        assert.equal(a.to, arc.from)
        assert.deepEqual(a.points.at(-1), arc.points[0])
      }
      const eps = Math.min(1e-6, (arc.to - arc.from) / 4)
      for (const t of [arc.from + eps, (arc.from + arc.to) / 2, arc.to - eps]) {
        const a = t * L.TAU,
          b = q * a + phase
        const rho = 1 + 0.43 * Math.cos(b)
        const v = [rho * Math.cos(p * a), rho * Math.sin(p * a), 0.43 * Math.sin(b)]
        assert.equal(ray.back(v), arc.back, JSON.stringify({ t, i, p, q }))
      }
    }
  })
}
