import test from "node:test"
import assert from "node:assert/strict"
import * as L from "lyranim"
const near = (x, y, tol = 1e-9) => assert.ok(Math.abs(x - y) < tol, x + " ≠ " + y)
const xy = (p, q, tol = 1e-9) => near(L.dist(p, q), 0, tol)
const table = [
  [
    [0, 0],
    [0, 0],
    [0, 0],
    [72, 0],
  ],
]
const parabola = [
  [
    [0, 0],
    [1 / 3, 0],
    [2 / 3, 1 / 3],
    [1, 1],
  ],
]
const length = (u) => (u * Math.hypot(1, 2 * u)) / 2 + Math.asinh(2 * u) / 4
const cusp = [
  [
    [0, 0],
    [1, 0],
    [-1, 0],
    [0, 0],
  ],
]
const pts = [
  [0, 0],
  [2, 3],
  [5, 1],
  [6, 5],
]
const square = [
  [0, 0],
  [100, 0],
  [100, 100],
  [0, 100],
]
const quad = L.path(square, { closed: true })
const triangle = L.path(
  [
    [0, 0],
    [80, 120],
    [-50, 70],
  ],
  { closed: true },
)
const cases = {
  "exact straight segments through corners": () =>
    xy(
      new L.ArcLengthLUT([
        [0, 0],
        [0, 1],
        [12, 1],
      ]).pointAt(0.5),
      [5.5, 1],
    ),
  "nonuniform straight cubic": () => xy(new L.ArcLengthLUT(table).pointAt(0.25), [18, 0]),
  "parabola closed form": () => near(new L.ArcLengthLUT(parabola).length, length(1), 1e-12),
  "inverse across the parabola": () => {
    const metric = new L.ArcLengthLUT(parabola)
    for (let i = 0; i <= 200; i++)
      near(length(metric.parameterAt((i / 200) * metric.length).u), (length(1) * i) / 200, 2e-12)
  },
  "cusp total variation": () => near(new L.ArcLengthLUT(cusp).length, 2 / Math.sqrt(3), 1e-10),
  "stationary cusp inversion": () =>
    xy(new L.ArcLengthLUT(cusp).pointAt(0.75), [-1 / Math.sqrt(12), 0]),
  "zero-length repeated spans": () =>
    xy(
      new L.ArcLengthLUT([
        [1, 3],
        [1, 3],
        [1, 3],
        [3, 3],
        [3, 3],
      ]).pointAt(0.25),
      [1.5, 3],
    ),
  "zero-length path is stationary": () =>
    xy(
      new L.ArcLengthLUT([
        [1, 3],
        [1, 3],
      ]).pointAt(0.86),
      [1, 3],
    ),
  "implicit closing edge": () => xy(new L.ArcLengthLUT(quad).pointAt(0.875), [0, 50]),
  "physical length prefixes": () => {
    const a = new L.ArcLengthLUT(L.hobbySpline(pts))
    for (const f of [0.01, 0.33, 0.6666, 0.93, 1])
      near(new L.ArcLengthLUT(a.prefix(f)).length, f * a.length)
  },
  "no pole bridge": () =>
    assert.deepEqual(
      L.drawBranches(
        [
          [
            [0, 0],
            [0, 4],
          ],
          [
            [100, 3],
            [100, 7],
          ],
        ],
        0.75,
      ),
      [
        [
          [0, 0],
          [0, 4],
        ],
        [
          [100, 3],
          [100, 5],
        ],
      ],
    ),
  "exact tip in flattened path": () => xy(L.constantSpeedDraw(table, 0.2).at(-1), [14.4, 0]),
  "nonfinite knot": () =>
    assert.throws(
      () =>
        new L.ArcLengthLUT([
          [0, 0],
          [NaN, 2],
        ]),
    ),
  "discontinuous chain": () => assert.throws(() => new L.ArcLengthLUT([...table, ...parabola])),
  "de Casteljau restriction": () =>
    xy(L.cubicAt(L.subCubic(parabola[0], 0.2, 0.7), 0.6), [0.5, 0.25]),
  "cubic SVG stays cubic": () => assert.equal(L.cubicData(table), "M0 0C0 0 0 0 72 0"),
  "cusp flatness uses finite chord": () => assert.ok(L.flattenCubics(cusp, 0.01).length > 4),
  "MetaPost 2.10 default controls": () => {
    const c = L.hobbySpline(pts)
    xy(c[0][1], [-1.00948, 1.44418], 3e-5)
    xy(c[2][2], [8.3238, 4.13986], 3e-5)
  },
  "MetaPost asymmetric curl and tension": () => {
    const c = L.hobbySpline(pts, { curl: [2, 0.3], tension: [[1.2, 1.4], 0.9, 1] })
    xy(c[0][1], [-0.72072, 0.93262], 0.0005)
    xy(c[1][2], [3.55626, 1.01549], 0.0005)
    xy(c[2][2], [7.40305, 3.28188], 0.0005)
  },
  "MetaPost cyclic controls": () => {
    const c = L.hobbySpline(pts, { cyclic: true })
    xy(c[0][1], [-1.40045, 1.12929], 3e-5)
    xy(c[3][2], [3.76254, -3.034], 3e-5)
    xy(c[3][3], pts[0])
  },
  "Hobby prescribed end tangent": () =>
    near(L.angle(L.sub(pts.at(-1), L.hobbySpline(pts, { endAngle: 0.35 }).at(-1)[2])), 0.35),
  "Hobby prescribed start tangent": () =>
    near(L.angle(L.hobbySpline(pts, { startAngle: -0.24 })[0][1]), -0.24),
  "Hobby two knots": () =>
    xy(
      L.hobbySpline([
        [0, 0],
        [6, 3],
      ])[0][1],
      [2, 1],
    ),
  "Hobby tension bound": () => assert.throws(() => L.hobbySpline(pts, { tension: 0.1 })),
  "Hobby duplicate knots": () =>
    assert.deepEqual(L.hobbySpline([pts[0], ...pts]), L.hobbySpline(pts)),
  "Hobby cyclic tangent continuity": () => tangentContinuity(L.hobbySpline(pts, { cyclic: true })),
  "Catmull–Rom tangent continuity": () => tangentContinuity(L.catmullRom(pts, { cyclic: true })),
  "uniform Catmull–Rom known control": () =>
    xy(L.catmullRom(pts, { alpha: 0 })[1][1], L.add(pts[1], L.scale(pts[2], 1 / 6))),
  "chordal Catmull–Rom endpoints": () => xy(L.catmullRom(pts, { alpha: 1 }).at(-1)[3], pts.at(-1)),
  "cyclic vertex alignment": () => {
    const m = L.opticalMorph(quad, L.path([...square.slice(1), square[0]], { closed: true }))
    near(m.shift, 0.75)
    near(m.cost, 0)
    near(L.signedArea(m.at(0.5).points), 10000)
  },
  "continuous fractional phase": () => {
    const m = L.cyclicAlignment(square, [[37, 0], ...square.slice(1), square[0]])
    near(m.shift, 1 - 37 / 400)
    near(m.cost, 0)
  },
  "reverse winding": () => {
    const m = L.opticalMorph(quad, L.path([...square].reverse(), { closed: true }))
    assert.equal(m.reversed, true)
    near(m.cost, 0)
    assert.equal(m.strategy, "direct")
  },
  "dense rotational alignment": () => {
    const p = L.arc([0, 0], 26, 0, L.TAU, 100).slice(0, -1)
    const m = L.cyclicAlignment(p, [...p.slice(33), ...p.slice(0, 33)])
    near(m.shift, 0.67, 1e-8)
    near(m.cost, 0, 1e-9)
  },
  "cubic alignment adaptive subdivision": () => {
    const m = L.opticalMorph(
      quad,
      L.path(L.hobbySpline(square, { cyclic: true }), { closed: true }),
    )
    assert.ok(m.source.length > 4)
    assert.equal(m.source.length, m.target.length)
    assert.equal(m.strategy, "direct")
    for (let i = 0; i <= 50; i++) assert.ok(L.signedArea(m.at(i / 50).points) > 9900)
  },
  "open stroke orientation": () => {
    const m = L.opticalMorph(
      [
        [0, 0],
        [10, 0],
      ],
      [
        [10, 1],
        [0, 1],
      ],
    )
    assert.ok(m.reversed)
    xy(m.at(0.5).points[0], [0, 0.5])
  },
  "open to closed joins at completion": () => {
    const m = L.opticalMorph(
      L.path([
        [0, 0],
        [10, 0],
      ]),
      quad,
    )
    assert.equal(m.at(0.8).closed, false)
    assert.ok(m.at(1).closed)
  },
  "one to two stroke split": () => {
    const m = L.morphComponents(
      [
        L.path([
          [0, 0],
          [90, 0],
        ]),
      ],
      [
        L.path([
          [0, 10],
          [20, 10],
        ]),
        L.path([
          [50, 10],
          [90, 10],
        ]),
      ],
    )
    xy(m(0.5)[0].points.at(-1), [25, 5])
    xy(m(0.5)[1].points[0], [40, 5])
  },
  "closed component birth and reversal": () => {
    const m = L.morphComponents([quad], [quad, triangle]),
      n = L.morphComponents([quad, triangle], [quad])
    assert.equal(m(0).length, 1)
    assert.equal(m(1).length, 2)
    assert.deepEqual(m(0.25), n(0.75))
    near(L.signedArea(m(0.25)[1].points), L.signedArea(triangle.points) / 16)
  },
  "redraw between different point counts": () => {
    const x = { timing: { start: 0, duration: 1 }, range: [0, 1], frames: [[quad], [triangle]] }
    const y = L.redrawFrame(x, 0.5, {})[0]
    assert.ok(y.cubics.length >= 4)
    assert.notDeepEqual(y.points, quad.points)
  },
  "serialized motion and morph": () => {
    const s = L.scene("Dynamic", function* () {
      yield L.MorphPath(quad, triangle)
      yield L.MorphShape(quad, [quad, triangle])
    })
    const p = L.parseTape(JSON.stringify(s)).blocks[0].items[0]
    assert.equal(L.pathsAt(p, 2).length, 2)
    const first = L.pathsAt(p, 0.5)
    assert.equal(L.pathsAt(p, 1.1).length, 2)
    assert.deepEqual(L.pathsAt(p, 0.5), first)
  },
  "Draw, Write and MoveAlongPath share a clock": () => {
    const route = L.path(L.hobbySpline(pts)),
      pin = L.dotAt(pts[0])
    for (const effect of [L.Create, L.Write]) {
      const s = L.scene("Route", function* () {
        yield L.play(effect(route), L.MoveAlongPath(pin, route))
      })
      const [ink, dot] = L.parseTape(JSON.stringify(s)).blocks[0].items
      for (const t of [0, 0.01, 0.45, 0.9, 0.38, 1])
        xy(L.drawnPath(ink, L.atTime(ink, t).draw).points.at(-1), L.atTime(dot, t).offset)
    }
  },
  "linear walk follows metric": () =>
    xy(
      L.expandModel(
        {
          type: "walk",
          center: [0, 0],
          scale: 1,
          points: [
            [0, 0],
            [0, 1],
            [99, 1],
          ],
          timing: { start: 0, duration: 4, ease: "linear" },
        },
        2,
        L.state(),
      )[0].at,
      [49, 1],
    ),
  "malformed cubic controls": () => {
    const t = L.scene("Path", function* () {
      yield L.Write(L.path(table))
    })
    t.blocks[0].items[0].cubics[0][1] = [0, NaN]
    assert.throws(() => L.parseTape(t))
  },
  "spring exact displacement": () =>
    near(L.criticallyDampedSpring(0, 0, 1, 0.5, 2).value, 1 - 2 / Math.E),
  "spring velocity derivative": () => {
    const p = (t) => L.criticallyDampedSpring(5, -2, 10, t, 7)
    near((p(0.2 + 1e-6).value - p(0.2 - 1e-6).value) / 2e-6, p(0.2).velocity, 1e-7)
  },
  "retarget retains velocity": () => {
    const m = new L.SpringTrack(0).retarget(50)
    m.advance(0.025)
    const v = m.velocity
    m.retarget(-50)
    m.advance(0)
    assert.ok(v > 0)
    near(m.velocity, v)
  },
  "spring frame partition independence": () => {
    const a = new L.SpringTrack(4, -3, 7).retarget(-4),
      b = new L.SpringTrack(4, -3, 7).retarget(-4)
    for (let i = 0; i < 120; i++) a.advance(1 / 120)
    b.advance(1)
    near(a.value, b.value)
    near(a.velocity, b.velocity)
  },
  "spring settles after a suspended tab": () => {
    const m = new L.SpringTrack(3).retarget(30)
    m.advance(1000)
    assert.ok(m.settled)
    near(m.value, 30)
  },
  "negative time rejected by spring": () => assert.throws(() => new L.SpringTrack(1).advance(-1)),
}
function tangentContinuity(c) {
  c.forEach(([a, b], i) => xy(L.unit(L.sub(b, a)), L.unit(L.sub(a, c.at(i - 1)[2]))))
}
for (const [name, fn] of Object.entries(cases)) test("motion • " + name, fn)

for (const a of [0.000019, 0.004, 0.4999, 0.998, 0.999995]) {
  test("motion • sub-panel reversal at u=" + a, () => {
    // r(u)=(u-a)^2 times a constant vector. The exact total variation
    // includes both legs, even when the shorter one is sub-pixel.
    const v = [576, 768]
    const controls = [
      a * a,
      a * a - (2 * a) / 3,
      (1 - a) ** 2 - (2 * (1 - a)) / 3,
      (1 - a) ** 2,
    ].map((t) => L.scale(v, t))
    const before = 960 * a * a,
      after = 960 * (1 - a) ** 2
    const lut = new L.ArcLengthLUT([controls])
    near(lut.length, before + after, 1e-10)
    for (const s of [0, before * 0.9, before, before + 0.1 * after, before + after]) {
      const fraction = s / (before + after)
      xy(lut.pointAt(fraction), L.scale(v, Math.abs(s - before) / 960), 1e-9)
      near(new L.ArcLengthLUT(lut.prefix(fraction)).length, s, 1e-9)
    }
  })
}
test("motion • two reversals in the first quadrature gap", () => {
  const a = 0.001,
    b = 0.004,
    k = 2700
  const x = (u) => k * u * ((u * u) / 3 - ((a + b) * u) / 2 + a * b)
  const c = [0, (k * a * b) / 3, (k * (2 * a * b - (a + b) / 2)) / 3, x(1)].map((u) => [u, 0])
  const lut = new L.ArcLengthLUT([c])
  near(lut.length, x(1) + 2 * (x(a) - x(b)), 1e-10)
  xy(lut.pointAt((2 * x(a) - x(b)) / lut.length), [x(b), 0])
})

test("motion • cyclic phase distinguishes all 260 tips despite sampling aliases", () => {
  const n = 520,
    k = 7
  const p = L.seq(n, (i) => L.cis((L.TAU * i) / n, i % 2 ? 200 : 10))
  const q = p.slice(k).concat(p.slice(0, k))
  const plan = L.opticalMorph(p, q, { closed: true })
  near(plan.shift, 1 - k / n, 1e-12)
  near(plan.cost, 0, 1e-16)
  assert.equal(plan.strategy, "direct")
  for (const t of [0.15, 0.5, 0.9]) near(L.signedArea(plan.at(t).points), L.signedArea(p), 1e-7)
})
test("motion • repeated knots and a translated, differently split outline", () => {
  const a = [[0, 0], [0, 0], ...square, [0, 0], [0, 0]]
  const b = [[37, 0], [37, 0], ...square.slice(1), square[0]].map(([x, y]) => [1e6 + x, -1e6 + y])
  const { shift, cost } = L.cyclicAlignment(a, b)
  near(shift, 1 - 37 / 400, 1e-13)
  near(cost / 1e12, 2)
})
test("motion • minimum for a point and a square is independent of the phase", () => {
  const x = L.cyclicAlignment([[50, 50]], square)
  near(x.cost, 10000 / 3)
  near(
    L.cyclicAlignment(square, [
      [50, 50],
      [50, 50],
    ]).cost,
    x.cost,
  )
  near(L.cyclicAlignment([[1, 2]], [[4, 6]]).cost, 25)
})
function checkCost(p, q) {
  // Two-point Gauss integration on every joint span is independent
  // of the integrated endpoint formula in the solver.
  return (s) => {
    const cuts = [
      ...p.knots.map((x) => x / p.length),
      ...q.knots.map((x) => L.mod(x / q.length - s, 1)),
    ].sort((x, y) => x - y)
    let y = 0
    for (let i = 1; i < cuts.length; i++) {
      const h = (cuts[i] - cuts[i - 1]) / 2
      for (const sign of [-1, 1]) {
        const r = cuts[i - 1] + h * (1 + sign / Math.sqrt(3))
        y += h * L.dist(p.pointAt(r), q.pointAt(L.mod(r + s, 1))) ** 2
      }
    }
    return y
  }
}
test("motion • phase near a short side of a non-convex polygon", () => {
  const a = [
    [0, 0],
    [232, 0],
    [232, 72],
    [5, 10],
    [0, 75],
  ]
  const b = [
    [-8, 6],
    [57, 0],
    [100, 1],
    [100, 1.01],
    [6, 4],
    [1, 83],
  ]
  const p = new L.ArcLengthLUT(a, true),
    q = new L.ArcLengthLUT(b, true)
  const cost = checkCost(p, q)
  const opt = L.cyclicAlignment(a, b)
  near(cost(opt.shift), opt.cost, 1e-8)
  for (let i = 0; i < 1024; i++) assert.ok(cost(i / 1024) >= opt.cost - 1e-8)
  near(cost(opt.shift + 1e-6), cost(opt.shift - 1e-6), 1e-8)
  near(L.cyclicAlignment(b, a).shift, 1 - opt.shift, 1e-10)
})

for (const backwards of [false, true])
  for (let i = 0; i < 4; i++) {
    test(
      "motion • closing a square with " +
        (backwards ? "opposite" : "same") +
        " winding at corner " +
        i,
      () => {
        const vertices = backwards ? square.slice().reverse() : square
        const open = L.path(square),
          closed = L.path(vertices.slice(i).concat(vertices.slice(0, i)), { closed: true })
        const a = L.opticalMorph(open, closed),
          b = L.opticalMorph(closed, open)
        assert.equal(a.strategy, "direct")
        assert.equal(a.reversed, backwards)
        near(a.shift, L.mod(7 / 8 + ((backwards ? 1 : -1) * i) / 4, 1))
        near(b.shift, a.shift)
        // The uniform correspondence cuts the fourth side in the middle.
        xy(a.target[0][0], [0, 50])
        xy(a.target.at(-1)[3], [0, 50])
        assert.deepEqual(a.source, b.target)
        assert.deepEqual(a.target, b.source)
        const areaAt = (t) => 10000 - (6250 / 3) * t * (1 - t)
        for (let k = 0; k <= 120; k++) {
          const t = k / 120
          const q = a.at(t)
          near(L.signedArea(q.points), areaAt(t), 1e-7)
          near(L.signedArea(b.at(1 - t).points), areaAt(t), 1e-7)
          if (k < 120) near(L.dist(q.points[0], q.points.at(-1)), 100 * (1 - t))
        }
      },
    )
  }
test("motion • a moving cut on a nonuniform polygon minimises the true open integral", () => {
  const open = L.path([
    [5, 6],
    [24, 8],
    [27, 39],
    [14, 92],
    [0, 55],
  ])
  const loop = L.path(
    [
      [3, 14],
      [76, -3],
      [101, 52],
      [-5, 93],
    ],
    { closed: true },
  )
  const plan = L.opticalMorph(open, loop)
  const cost = checkCost(new L.ArcLengthLUT(open), new L.ArcLengthLUT(loop))
  near(cost(plan.shift), plan.cost, 1e-8)
  near(cost(plan.shift - 1e-6), cost(plan.shift + 1e-6), 1e-8)
  for (let i = 0; i < 1024; i++) assert.ok(cost(i / 1024) >= plan.cost - 1e-8)
})

const cap = [
  [0, 0],
  [0, 120],
  [120, 120],
  [120, 0],
]
const ribbon = L.path([cap], { closed: true })
function birth(parent, c) {
  const target = L.path(
    square.map((point) => L.add(c, L.sub(point, [50, 50]))),
    { closed: true },
  )
  const forward = L.morphComponents([parent], [parent, target])
  const reverse = L.morphComponents([parent, target], [parent])
  const x = forward(0.25)[1]
  assert.deepEqual(reverse(0.75)[1], x)
  return L.scale(L.sub(x.points[0], L.scale(target.points[0], 0.25)), 4 / 3)
}
test("motion • a new component starts on the nearest edge, even far from a vertex", () => {
  xy(birth(quad, [42, -50]), [42, 0])
  xy(birth(quad, [-30, 28]), [0, 28])
  xy(birth(quad, [140, -75]), [100, 0])
})
test("motion • the implicit chord of a closed cubic is also a birth location", () => {
  xy(birth(ribbon, [76.125, -30]), [76.125, 0])
})
test("motion • split a Bézier at the normal foot, independent of tessellation", () => {
  const t = 0.3127
  const q = L.cubicAt(cap, t)
  const n = L.unit([2 * t - 1, 2 * t * (1 - t)])
  const c = L.add(q, L.scale(n, 23))
  xy(birth(ribbon, c), q, 1e-9)
  const sparse = { ...ribbon, points: [cap[0], L.cubicAt(cap, 0.5), cap[3]] }
  xy(birth(sparse, c), q, 1e-9)
})

test("motion • a turning U has continuous acceleration at the safe collapse", () => {
  const u = [
    [-4, -4],
    [-3, -4],
    [-3, 3],
    [3, 3],
    [3, -4],
    [4, -4],
    [4, 4],
    [-4, 4],
  ]
  const m = L.opticalMorph(
    u,
    u.map((p) => p.map((x) => -x)),
    { closed: true },
  )
  assert.equal(m.strategy, "collapse")
  const pivot = m.at(0.5).points[0]
  for (const q of m.at(0.5).points) xy(q, pivot)
  // Zero first and second derivative means a cubic approach at both sides.
  for (const sign of [-1, 1]) {
    const r = (dt) => L.dist(m.at(0.5 + sign * dt).points[0], pivot)
    assert.ok(r(0.0001) / r(0.00005) > 7.99)
    for (let i = 1; i < 240; i++) assert.ok(L.signedArea(m.at(0.5 + (sign * i) / 480).points) > 0)
  }
})
test("motion • redraw handles an open seam even with the same number of knots", () => {
  const a = L.path(square)
  const b = L.path(square.slice().reverse(), { closed: true })
  const board = {
    timing: { start: 0, duration: 1, ease: "linear" },
    range: [0, 1],
    frames: [[a], [b]],
  }
  for (const t of [0.5, 0.75, 0.125, 0.5]) {
    const q = L.redrawFrame(board, t, {})[0]
    assert.equal(q.closed, false)
    assert.ok(L.signedArea(q.points) > 9400)
    near(L.dist(q.points[0], q.points.at(-1)), 100 * (1 - t))
  }
})

test("motion • changing vertex zero preserves the path strategy and minimum across 800 outlines", () => {
  let seed = 1036034
  const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 2 ** 32
  const polygon = (n, closed) =>
    L.path(
      L.seq(n, (i) =>
        L.cis((2 * Math.PI * (i + random() * 0.4)) / n, 25 + 120 * random()).map(Math.round),
      ),
      { closed },
    )
  for (let i = 0; i < 800; i++) {
    const from = polygon(3 + (i % 16), !!(i % 2)),
      to = polygon(4 + ((7 * i) % 23), true)
    const k = i % to.points.length
    const shifted = L.path(to.points.slice(k).concat(to.points.slice(0, k)), { closed: true })
    const p = L.opticalMorph(from, to),
      q = L.opticalMorph(from, shifted)
    near(p.cost, q.cost, 1e-8)
    assert.equal(p.strategy, q.strategy)
    for (const t of [0.2, 0.4, 0.5, 0.6, 0.8]) assert.ok(L.signedArea(p.at(t).points) >= -1e-9)
  }
})
