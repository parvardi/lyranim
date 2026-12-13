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
        const [border, q] = L.expandModel(m, 4, state)
        assert.equal(border.color, "paper")
        assert.deepEqual(border.at, q.at)
        assert.ok(border.radius > q.radius + 2)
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

test("Study 13 • each of the three families arrives on its own cue, including after a drag", () => {
  const [m] = models(13)
  for (const vertices of [m.vertices, [[245, 162], ...m.vertices.slice(1)]]) {
    const state = L.state()
    state.points.A = vertices[0]
    const geometry = L.expandModel(m, 10, state)
    const pts = geometry.filter((p) => p.kind === "dot" && p.effects)
    assert.equal(pts.length, 9)
    const { center, radius } = L.ninePointCircle(...vertices)
    const H = L.orthocenter(...vertices)
    for (let i = 0; i < 3; i++) {
      const [a, b, c] = [0, 1, 2].map((j) => vertices[(i + j) % 3])
      const expected = [L.midpoint(b, c), L.perpendicularFoot(a, L.Line(b, c)), L.midpoint(a, H)]
      for (const [j, q] of expected.entries()) {
        const p = pts[3 * i + j]
        const instant = [2.35, 4.45, 6.53][j]
        assert.equal(L.atTime(p, instant - 2.35).draw, 0)
        const { draw, offset } = L.atTime(p, instant)
        assert.equal(draw, 1)
        assert.ok(L.dist(L.add(p.at, offset), q) < 1e-8)
        assert.ok(Math.abs(L.dist(q, center) - radius) < 1e-8)
      }
    }
    const ring = geometry.find((p) => p.kind === "path" && p.color === "amber")
    assert.equal(L.atTime(ring, 6.5).draw, 0)
    assert.equal(L.atTime(ring, 9.6).draw, 1)
    const read = geometry.find((p) => p.kind === "tex" && p.value.startsWith("r_"))
    assert.equal(read.value, "r_{9}\\approx " + (radius / m.scale).toFixed(3))
    assert.equal(L.atTime(read, 6.8).draw, 0)
    assert.equal(L.atTime(read, 7).draw, 1)
  }
})
test("Study 13 • unstaged v1 triangle retains all original reveal times", () => {
  const [m] = models(13)
  const legacy = { ...m }
  delete legacy.staged
  const items = L.expandModel(legacy, 0, L.state(), { id: "row", start: 12 })
  const ring = items.find((p) => p.kind === "path" && p.color === "amber")
  assert.ok(!("effects" in ring))
  const reveal = items.filter((p) => p.kind === "dot" && p.color === "amber" && p.effects)
  assert.equal(reveal.length, 9)
  reveal.forEach((p, i) => assert.equal(p.effects[0].start, 12 + 0.6 + Math.floor(i / 3) * 1.2))
})
for (const [id, name, field] of [
  [13, "triangle", "staged"],
  [8, "walk", "rim"],
])
  test("Tapes • reject non-boolean " + field, () => {
    const t = structuredClone(showcase[id - 1])
    const part = t.blocks[0].items.find((p) => p.model?.type === name)
    part.model[field] = "false"
    assert.throws(() => L.parseTape(t))
  })

test("Study 25 • each projected mark stays clear of unrelated sides and medians at 60 Hz", () => {
  const [m] = models(25)
  const tri = L.sphericalTriangle(m.vertices, 80)
  const vertices = [...tri.vertices, ...tri.medians.midpoints, tri.medians.intersection]
  // Each side contains two endpoints and one midpoint. Each median
  // contains a vertex, its opposite midpoint and the concurrence.
  const curves = [...tri.arcs, ...tri.medians.arcs].map((arc, i) => ({
    arc,
    incident: i < 3 ? [i, (i + 1) % 3, 3 + ((i + 2) % 3)] : [i - 3, i, 6],
  }))
  let closest = Infinity,
    pair = Infinity
  for (let frame = 0; frame <= 600; frame++) {
    const k = L.modelValue(m, frame / 60, {})
    const stage = new L.ThreeDStage(L.orbitCamera(m.camera, m.end, k), m.center, m.scale)
    const pts = vertices.map((p) => stage.project(p).p)
    for (const [j, p] of pts.entries())
      for (const q of pts.slice(0, j)) pair = Math.min(pair, L.dist(p, q))
    for (const { arc, incident } of curves) {
      const outline = arc.map((v) => stage.project(v).p)
      for (const [j, p] of pts.entries()) {
        if (incident.includes(j)) continue
        for (let i = 1; i < outline.length; i++) {
          const [a, b] = [outline[i - 1], outline[i]]
          const u = L.sub(b, a)
          const t = L.clamp(L.dot(L.sub(p, a), u) / (L.dot(u, u) || 1))
          closest = Math.min(closest, L.dist(p, L.mix(a, b, t)))
        }
      }
    }
  }
  assert.ok(pair > 36, String(pair))
  assert.ok(closest > 29, String(closest))
})

test("Study 35 • the colour key reproduces equal-amplitude pairs throughout the signed ramp", () => {
  const [field, key] = items(35).filter((p) => p.kind === "field")
  const {
    palette,
    limits: [lo, hi],
  } = field.evolution
  assert.deepEqual(key.rows, [palette, palette])
  assert.equal(lo, -hi)
  // Drive all 1025 lookup slots through the actual spectral renderer at t=0.
  const row = L.seq(2048, (i) => ((i - 512) * hi) / 512)
  const [ramp] = L.fieldColors({ ...field.evolution, initial: [row] }, 0)
  const luminance = (c) => (L.contrast(c, "#000000") - 1) * 0.05
  let error = 0
  for (let i = 0; i <= 512; i++)
    error = Math.max(error, Math.abs(luminance(ramp[512 - i]) - luminance(ramp[512 + i])))
  assert.ok(error < 0.008, error)
  for (const i of [0, 256, 512, 768, 1024]) assert.equal(ramp[i], palette[i / 256].toLowerCase())
  assert.equal(ramp[1024], ramp[1536])
  for (const i of [256, 768]) assert.ok(L.contrast(ramp[i], ramp[512]) > 3)
})

test("Study 35 • the two periodic solutions vanish at the centre even as the fronts wrap", () => {
  const [line] = models(35)
  const field = items(35).find((p) => p.kind === "field").evolution
  assert.deepEqual(field.initial[32], line.initial[0])
  for (const t of [0, 0.1, 0.3, 0.5, 0.7, 0.9, 1]) {
    const y = L.fieldValues(line, t)[0],
      z = L.fieldValues(field, t)
    assert.ok(Math.abs(y[32]) < 1e-12)
    assert.ok(z.every((row) => Math.abs(row[32]) < 1e-12))
    assert.ok(
      y.some((v) => Math.abs(v) > 0.1) && z.some((row) => row.some((v) => Math.abs(v) > 0.05)),
    )
  }
})

test("Gallery • published stills keep each text item intact through its reveal", () => {
  for (const tape of showcase)
    for (const block of tape.blocks)
      for (const item of block.items)
        if (item.kind === "text" || item.kind === "tex")
          for (const percent of [10, 15, 30, 45, 50, 70, 75, 90, 100]) {
            const { draw } = L.atTime(item, (tape.duration * percent) / 100)
            if (draw > 0 && draw < 1)
              assert.equal(
                item.reveal,
                "scale",
                tape.title + " at " + percent + "% • " + item.value,
              )
          }
})
