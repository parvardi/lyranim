import test from "node:test"
import assert from "node:assert/strict"
import * as L from "../dist/index.js"
const log = new L.Axes({ range: [0.01, 100], mode: "log" }, { range: [-3, 3] })
const g = {
    n: 4,
    edges: [
      [0, 1],
      [0, 2],
      [1, 3],
      [2, 3],
    ],
  },
  layout = [
    [100, 270],
    [400, 150],
    [400, 390],
    [700, 270],
  ]
const spec = (...items) => ({
  version: 1,
  title: "Spec",
  duration: 3,
  blocks: [{ id: "first", start: 0, height: 540, items }],
})
const tests = {
  "axes invert projective coordinates": () =>
    assert.ok(L.dist(log.inverse(log.point([0.35, -0.1])), [0.35, -0.1]) < 1e-12),
  "axes tick glyphs": () => assert.ok(log.grid().some((p) => p.value === "10^{-2}")),
  "axes screen-space adaptive sampling": () =>
    assert.equal(log.plot(Math.log10)[0].points.length, 17),
  "axes split asymptotes": () => assert.equal(log.plot((x) => 1 / (x - 1)).length, 2),
  "degenerate matrix transition": () =>
    assert.equal(
      L.LinearTransformGrid(
        [
          [-1, 0],
          [0, 1],
        ],
        0.5,
      ).area,
      0,
    ),
  "graph animation BFS tree": () =>
    assert.equal(
      L.graphAnimation(g, layout, { kind: "bfs" }).filter(
        (x) => x.effects?.length && x.kind === "path",
      ).length,
      3,
    ),
  "graph animation flow": () =>
    assert.equal(
      L.graphAnimation(g, layout, { kind: "flow", capacities: [1, 2, 1, 2] }).filter(
        (x) => x.kind === "model",
      ).length,
      2,
    ),
  "graph animation path": () =>
    assert.equal(
      L.graphAnimation(g, layout, { kind: "path", vertices: [0, 1, 3] }, 1, 1).at(-1).effects[0]
        .start,
      2.65,
    ),
  "graph animation MST": () =>
    assert.equal(L.graphAnimation(g, layout, { kind: "tree", weights: [1, 2, 3, 8] }).length, 14),
  "graph animation palette": () =>
    assert.equal(
      L.graphAnimation(g, layout, { kind: "color", palette: ["coral"] }).at(-1).color,
      "coral",
    ),
  "diagram arrows": () =>
    assert.equal(
      L.diagramItems(L.commutativeDiagram([["X", "Y"]], [[0, 1, "f"]])).filter((x) => x.arrow)
        .length,
      1,
    ),
  "boundary isometry": () =>
    assert.ok(Math.abs(L.norm(L.diskIsometry([0, 1], [0.5, -0.25], 0.51)) - 1) < 1e-12),
  "spherical horizon continuity": () => {
    const stage = new L.ThreeDStage({ theta: 0, phi: 0, projection: "perspective", focal: 3 })
    const [a, b] = stage.spherePath(L.greatCircle([1, 0, 0], [0, 1, 0]))
    assert.deepEqual(a.points.at(-1), b.points[0])
    assert.ok(Math.abs(L.dist(stage.center, b.points[0]) - (stage.zoom * 3) / Math.sqrt(8)) < 1e-7)
  },
  "camera inside unit sphere": () =>
    assert.throws(() =>
      new L.ThreeDStage({ projection: "perspective", focal: 0.9 }).spherePath([[1, 0, 0]]),
    ),
  "octant shading sectors": () =>
    assert.equal(
      new L.ThreeDStage().sphericalTriangle([
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ]).wedges.length,
      3,
    ),
  "transformed target position": () => {
    const a = L.tex("x"),
      b = L.tex("y", [20, 25])
    const x = L.scene("A", function* () {
      yield L.TransformMatchingTex(a, b)
    })
    assert.deepEqual(L.atTime(x.blocks[0].items[0], 1).offset, [-460, -245])
  },
  "consecutive indications": () => {
    const a = L.tex("x"),
      t = L.scene("A", function* () {
        yield L.Indicate(a)
        yield L.Indicate(a)
      })
    assert.equal(L.atTime(t.blocks[0].items[0], 0.5).pulse, 1)
  },
  "unknown redraw primitives": () =>
    assert.throws(() =>
      L.parseTape(
        spec({
          kind: "redraw",
          range: [0, 1],
          timing: { start: 0, duration: 1 },
          frames: [[{ kind: "foreign" }]],
        }),
      ),
    ),
  "missing handle id": () =>
    assert.throws(() => L.parseTape(spec(L.dotAt([1, 2], { draggable: true })))),
  "invalid stroke target": () =>
    assert.throws(() => L.parseTape({ ...spec(), strokes: [{ blockId: "other", points: [] }] })),
  "reject invalid focus": () => {
    const t = spec()
    t.blocks[0].focus = [{ center: [1, 2], start: 0, duration: 1, zoom: -1 }]
    assert.throws(() => L.parseTape(t))
  },
  "custom Bezier timing": () =>
    assert.equal(L.progress(0.5, { start: 0, duration: 1, ease: [0, 0, 1, 1] }), 0.5),
  "adaptive periodic alias protection": () =>
    assert.ok(L.plot((x) => Math.sin(64 * Math.PI * x), [0, 1]).flat().length > 200),
  "critical strip boundaries": () =>
    assert.deepEqual(
      L.criticalStrip(
        [1, 20],
        [
          [0.5, 14],
          [1, 10],
          [0.5, 30],
        ],
      ).zeros,
      [[0.5, 14]],
    ),
  "exact cancellation IDs": () =>
    assert.deepEqual(L.Cancel(L.tex("A"), ["a"]).actions[0].effect.ids, ["a"]),
  "matrix basis volume": () => {
    const {
      basis: [u, v, w],
    } = L.linearGrid3D(
      [
        [1, 0, 1],
        [2, 1, 0],
        [0, 1, 1],
      ],
      1,
    )
    assert.equal(L.dot3(u, L.cross3(v, w)), 3)
  },
}
for (const [name, fn] of Object.entries(tests)) test(name, fn)
