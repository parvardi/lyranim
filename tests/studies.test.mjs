import { test } from "node:test"
import assert from "node:assert/strict"
import * as L from "lyranim"
import { showcase } from "lyranim/showcase"

const items = (id) => showcase[id - 1].blocks[0].items
const models = (id) =>
  items(id)
    .filter((p) => p.kind === "model")
    .map((p) => p.model)

test("Study 02 • the displayed estimate is the signed midpoint sum for every slider count", () => {
  const [m] = models(2)
  for (let N = 3; N <= 48; N++) {
    const state = L.state()
    state.params.N = N
    const cells = L.expandModel(m, 0, state)
    const readout = cells.pop()
    assert.equal(cells.length, N)
    let sum = 0
    for (let i = 0; i < N; i++) {
      const x = -2 + (4 * (i + 0.5)) / N
      const y = Math.exp(-x * x)
      assert.ok(Math.abs(cells[i].points[1][1] - m.center[1] + m.scale * m.stretch * y) < 1e-9)
      sum += (4 * y) / N
    }
    assert.equal(
      readout.value.replace("\\hspace{0.5em}", ""),
      "N=" + N + ",\\quad S_N\\approx " + sum.toFixed(5),
    )
  }
  const invalid = structuredClone(showcase[1])
  invalid.blocks[0].items.find((p) => p.kind === "model").model.readout = [Infinity, 1]
  assert.throws(() => L.parseTape(invalid), /Invalid sum/)
})

for (const id of [8, 9])
  test("Study 0" + id + " • both tracers follow the same homotopy as the grid", () => {
    const [grid, ...tracers] = models(id)
    const image = id === 8 ? L.square : L.reciprocal
    const toComplex = ([x, y]) => [
      (x - grid.center[0]) / grid.scale,
      (grid.center[1] - y) / grid.scale,
    ]
    assert.equal(tracers.length, 2)
    if (id === 8) assert.deepEqual(tracers[0].points.at(-1), tracers[1].points.at(-1))
    for (const m of tracers) {
      assert.deepEqual(m.timing, grid.timing)
      assert.equal(m.slider, grid.slider)
      const z = toComplex(m.points[0]),
        w = image(z)
      for (const a of [0, 0.1, 0.73, 1, 0.45]) {
        const state = L.state()
        state.params.alpha = a
        const [q] = L.expandModel(m, 4, state)
        assert.ok(L.dist(toComplex(q.at), L.mix(z, w, a)) * grid.scale < 0.001)
      }
    }
  })

test("Study 15 • shared hyperbolic edges are drawn exactly once", () => {
  const h = L.hyperbolicTessellation(5, 4, 2, -Math.PI / 2)
  const copies = items(15).filter((p) => p.kind === "path" && p.effects)
  const faces = copies.filter((p) => p.fill),
    strokes = copies.filter((p) => p.width)
  assert.equal(faces.length, 21)
  assert.equal(strokes.length, 21)
  const chords = new Set()
  let count = 0
  const add = (a, b) =>
    [a, b]
      .map((p) => p.map(L.round).join(","))
      .sort()
      .join(":")
  for (const p of strokes)
    for (let i = 1; i < p.points.length; i++) {
      const a = p.points[i - 1],
        b = p.points[i]
      if (L.dist(a, b) === 0) continue
      chords.add(add(a, b))
      count++
    }
  assert.equal(chords.size, count)
  const expected = new Set()
  for (const [i, j] of h.edges) {
    const arc = L.diskGeodesic(h.vertices[i], h.vertices[j], 0.07 / 200).map(([x, y]) => [
      277 + x * 200,
      300 - y * 200,
    ])
    for (let k = 1; k < arc.length; k++) expected.add(add(arc[k - 1], arc[k]))
  }
  assert.equal(h.edges.length, 80)
  assert.deepEqual(chords, expected)
  const a = strokes[0].effects[0],
    b = strokes[1].effects[0],
    c = strokes[6].effects[0]
  assert.ok(b.start >= a.start + a.duration && c.start >= b.start + b.duration)
})

test("Study 18 • distance counts never precede the last visit in their layer", () => {
  const counts = items(18).filter((p) => p.kind === "tex" && /^\d+$/.test(p.value))
  assert.deepEqual(
    counts.map((p) => +p.value),
    [1, 3, 5, 3],
  )
  for (const count of counts) {
    const members = items(18).filter((p) => p.kind === "dot" && p.color === count.color)
    assert.equal(members.length, +count.value)
    for (const p of members) assert.equal(L.atTime(p, count.effects[0].start).draw, 1)
  }
})

test("Study 25 • the orbit turns a hidden median into a fully visible concurrency", () => {
  const [m] = models(25)
  for (const t of [1, 3, 9, 10]) {
    const arcs = L.expandModel(m, t, L.state()).filter(
      (p) => p.kind === "path" && p.color === "amber",
    )
    const back = arcs
      .filter((p) => p.dash)
      .reduce((length, p) => length + new L.ArcLengthLUT(p).length, 0)
    assert.ok(t < 5 ? back > 20 : back === 0, String(back))
    assert.equal(arcs.filter((p) => !p.dash).length, 3)
  }
})
test("Study 29 • the return pulse stays inside the connecting morphism and fades before the tip", () => {
  const curve = items(29).find((p) => p.kind === "path" && p.dock && p.color === "amber")
  const [trace] = models(29)
  assert.equal(trace.type, "walk")
  const first = curve.points.findIndex((a) => L.dist(trace.points[0], a) < 0.01)
  assert.ok(first > 0)
  // The tape stores walks at millipixel precision. The arrow retains its cubic controls.
  const expected = curve.points.slice(first, first + trace.points.length)
  assert.deepEqual(
    trace.points,
    expected.map((p) => p.map(L.round)),
  )
  const reference = new L.ArcLengthLUT(expected)
  for (let i = 0; i <= 120; i++) {
    const t = i / 120
    const [point] = L.expandModel(trace, trace.timing.start + trace.timing.duration * t, L.state())
    assert.ok(L.dist(point.at, reference.pointAt(t)) < 0.002)
  }
  const effect = items(29)
    .find((p) => p.kind === "model")
    .effects.find((p) => p.kind === "fade")
  assert.ok(effect.start + effect.duration < showcase[28].duration)
  assert.ok(L.dist(trace.points.at(-1), curve.points.at(-1)) > 48)
})
