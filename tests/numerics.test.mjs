import test from "node:test"
import assert from "node:assert/strict"
import * as L from "../dist/index.js"
const near = (x, y, tol = 1e-10) => assert.ok(Math.abs(x - y) < tol, x + " ≉ " + y)
test("unbounded plot • high altitudes remain visible without explicit bounds", () => {
  const p = L.plot((x) => 1e5 + x, [0, 1])
  assert.deepEqual(p[0].at(-1), [1, 100001])
  assert.deepEqual(
    L.plot((x) => 1e5 + x, [0, 1], { bounds: [0, 1, -1, 1] }),
    [],
  )
})
test("plot • duplicate break times don't create a zero-length segment", () => {
  const result = L.plot((x) => x, [0, 3], { breaks: [1, 1, 1] })
  assert.equal(result.length, 2)
  assert.deepEqual(result[1][0], [1, 1])
})
test("Darboux • large offset can be integrated", () => {
  near(L.riemann(() => 2000, [0, 1], 4, "upper").sum, 2000)
  near(L.riemann((x) => x - 3000, [0, 1], 2, "lower").sum, -2999.75)
})
test("Darboux • reject a hidden infinite sample", () => {
  assert.throws(() => L.riemann((x) => 1 / x, [-1, 1], 1, "upper"), /Unresolved/)
  assert.throws(() => L.riemann((x) => 1 / x, [-1, 1], 1, "midpoint"), /Non-finite/)
})
test("Darboux • user oracle must order infimum and supremum", () => {
  assert.throws(
    () =>
      L.riemann(
        (x) => x,
        [0, 1],
        1,
        "upper",
        () => [3, 2],
      ),
    /extrema/,
  )
})
test("midpoint • do not evaluate singular endpoints", () => {
  const f = (x) => {
    assert.ok(x > 0 && x < 1)
    return x
  }
  near(L.riemann(f, [0, 1], 100).sum, 0.5)
})
test("region • skips unresolved triangles at a singular boundary", () => {
  const region = L.region((x) => 1 / x, [-1, 1, -1, 1], 8)
  assert.ok(region.length && region.flat(2).every(Number.isFinite))
})
test("log grid • decades have minor ticks from 2 through 9", () => {
  const axes = new L.Axes({ range: [1, 10], mode: "log" }, { range: [0, 1] })
  const marks = axes.x.minor(10)
  assert.equal(marks.length, 8)
  marks.forEach((x, i) => near(axes.x.invert(x), i + 2))
  assert.equal(
    axes.grid(false, 1).some((x) => x.color === "minor"),
    false,
  )
})
test("log grid • extreme dynamic range avoids overflow", () => {
  const marks = L.ticks([1e-200, 1e200], 100, "log")
  near(marks[2].position, 0.5)
})
test("circle • distinct centres in nanometre coordinates", () => {
  const a = L.Circle([0, 0], 1e-12)
  assert.equal(L.circleIntersections(a, L.Circle([3e-12, 0], 1e-12)).length, 0)
  assert.equal(L.circleIntersections(a, L.Circle([2e-12, 0], 1e-12)).length, 1)
  assert.equal(L.circleIntersections(a, L.Circle([1.99999999999e-12, 0], 1e-12)).length, 2)
})
test("upper half-plane • Möbius action preserves hyperbolic distance", () => {
  const d = (a, b) => Math.acosh(1 + L.dist(a, b) ** 2 / (2 * a[1] * b[1]))
  const a = [-0.4, 2],
    b = [2, 1.5],
    f = (p) =>
      L.halfPlaneIsometry(p, [
        [2, 1],
        [3, 2],
      ])
  near(d(a, b), d(f(a), f(b)))
  assert.throws(() =>
    L.halfPlaneIsometry(a, [
      [1, 0],
      [0, -1],
    ]),
  )
})
test("upper half-plane • polygon closes in its own metric", () => {
  const polygon = L.halfPlanePolygon([
    [1, 1],
    [1, 2],
    [0, 3],
  ])
  near(L.dist(polygon[0], polygon.at(-1)), 0)
  assert.ok(polygon.every((p) => p[1] > 0))
})
test("3D • seeded eigenpair residuals for real and conjugate spectra", () => {
  let seed = 17
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1
  for (let i = 0; i < 5000; i++) {
    const m = Array.from({ length: 3 }, () => [rand(), rand(), rand()])
    const es = L.eigenvectors3(m)
    assert.ok(es.length === 1 || es.length === 3)
    for (const e of es) {
      const residual = L.add3(L.ApplyMatrix(m, e.vector), L.scale3(e.vector, -e.value))
      near(Math.hypot(...residual), 0)
      near(Math.hypot(...e.vector), 1)
    }
  }
})
test("3D • repeated real roots and orthogonal eigenspaces", () => {
  const m = [
    [2, 0, 0],
    [0, 2, 0],
    [0, 0, 5],
  ]
  const { eigen, volume } = L.LinearTransformGrid(m, 0.5)
  near(volume, 6.75)
  assert.equal(eigen.length, 3)
  near(L.dot3(eigen[1].vector, eigen[2].vector), 0)
  for (const e of eigen) near(Math.hypot(...e.tip), (1 + e.value) / 2)
})
test("3D • Jordan block has only one independent eigenvector", () => {
  const es = L.eigenvectors3([
    [1, 1, 0],
    [0, 1, 1],
    [0, 0, 1],
  ])
  assert.equal(es.length, 1)
  near(Math.abs(es[0].vector[0]), 1)
})
test("3D • continuous reflection collapses to a plane halfway", () => {
  const m = [
    [1, 0, 0],
    [0, -1, 0],
    [0, 0, 1],
  ]
  near(L.linearGrid3D(m, 0.5).volume, 0)
  near(L.linearGrid3D(m, 1).volume, -1)
})
test("3D • nonlinear warp curves the interior of each lattice line", () => {
  const g = L.nonlinearGrid3D(([x, y, z]) => [x, y, z + x * x], 0.5, 2, 2)
  assert.equal(g.length, 27)
  near(g[0][0][2] - g[0][1][2], 0.125)
  near(g[0][2][2] - g[0][1][2], 0.125)
})
test("phasor tip follows the final partial sum through reverse seeking", () => {
  const t = L.phasorTrace(0.5, [14.8, 13.4], 34, true)
  assert.equal(t.length, 1)
  near(L.dist(t[0][0], L.phasors([0.5, 14.8], 34, true).at(-1)), 0)
  near(L.dist(t[0].at(-1), L.phasors([0.5, 13.4], 34, true).at(-1)), 0)
})
test("phasor trace • coincident endpoints return one sample", () => {
  assert.deepEqual(L.phasorTrace(2, [0, 0], 10), [[L.dirichletSum([2, 0], 10)]])
})
test("level split • intersecting plane shares the exact seam", () => {
  const { above, below } = L.splitAtLevel(
    L.heightField((x) => x, [-1, 1, -1, 1], 1),
    0,
  )
  const rim = (a) => a[0].vertices.filter((v) => v[2] === 0)
  assert.deepEqual(rim(above), rim(below))
  assert.equal(rim(above).length, 2)
  assert.ok(above[0].vertices.every((v) => v[2] >= 0))
  assert.ok(below[0].vertices.every((v) => v[2] <= 0))
})
test("level split • a coplanar tile is painted once", () => {
  const { above, below } = L.splitAtLevel(
    L.heightField(() => 2, [-1, 1, -1, 1], 1),
    2,
  )
  assert.equal(above.length, 0)
  assert.equal(below.length, 1)
})
test("dual-theme paints • both variants must be valid", () => {
  const paint = { dark: "amber", light: "#442211" }
  assert.equal(L.resolve("warm-monograph", paint), "#442211")
  assert.equal(L.resolve("obsidian-cinema", paint), L.themes["obsidian-cinema"].amber)
  assert.throws(() => L.resolve("warm-monograph", { ...paint, dark: "unrecognized" }))
})
