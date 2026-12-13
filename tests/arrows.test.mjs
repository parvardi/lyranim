import assert from "node:assert/strict"
import { test } from "node:test"
import * as L from "lyranim"
import { arrowGeometry } from "../dist/geometry/ink.js"
import { browserSession } from "../scripts/browser.mjs"

const near = (x, y, e = 1e-8) => assert.ok(Math.abs(x - y) < e, x + " vs " + y)
const origin = [207.85, 106.4]

// The centre of the round shaft cap must be inside the triangle. A
// radius-sized disc there must also clear its two sides and its base.
function check(head, cap, width, expected) {
  const [a, b, c] = head.points
  assert.deepEqual(b, expected)
  const length = L.dist(b, L.midpoint(a, c))
  near(L.dist(b, cap), 0.7 * length)
  near(L.dist(L.mix(b, L.midpoint(a, c), 0.7), cap), 0)
  for (const [x, y] of [
    [a, b],
    [b, c],
    [c, a],
  ]) {
    const edge = L.sub(x, y)
    const distance = Math.abs(L.cross(edge, L.sub(cap, y))) / L.norm(edge)
    assert.ok(distance > width / 2, distance + " <= " + width / 2)
  }
}

for (const width of [0.7, 2.1, 4.5, 7, 12, 24]) {
  test("Arrow • round caps stay under both heads at width " + width, () => {
    for (const length of [1e-6, 0.01, 1, 5, 25, 200]) {
      for (let i = 0; i < 16; i++) {
        const end = L.add(origin, L.cis((i * Math.PI) / 8, length))
        for (const both of [true, false]) {
          const points = [origin, end]
          const { heads, shaft, width: actual } = arrowGeometry({ points }, width, "latex", both)
          assert.equal(heads.length, both ? 2 : 1)
          assert.ok(actual > 0 && actual <= width)
          check(heads[0], shaft.points.at(-1), actual, end)
          if (both) check(heads[1], shaft.points[0], actual, origin)
          else assert.deepEqual(shaft.points[0], origin)
          assert.deepEqual(heads, L.arrowShapes(points, width, "latex", both))
        }
      }
    }
  })
}

test("Arrow • repeated and densely spaced vertices preserve the optical angle", () => {
  const end = [713.29, 88.2]
  const points = [origin, ...L.samples(500, (k) => L.mix(origin, end, k)), end, end]
  for (const tip of ["stealth", "latex", "mapsto", "hook", "twohead"]) {
    const heads = L.arrowShapes(points, 7, tip, true)
    const simple = L.arrowShapes([origin, end], 7, tip, true)
    assert.equal(heads.length, simple.length)
    heads.forEach((h, i) => h.points.forEach((p, j) => near(L.dist(p, simple[i].points[j]), 0)))
  }
  for (const collapsed of [[], [origin], [origin, origin], Array(100).fill(end)])
    assert.deepEqual(L.arrowShapes(collapsed, 7, "mapsto", true), [])
})

const curve = L.path(
  [
    [
      [162, 387],
      [808, 150],
      [110, 130],
      [680, 410],
    ],
  ],
  {
    color: "amber",
    width: 10,
    arrow: "both",
    effects: [{ kind: "create", start: 0, duration: 2, ease: "linear" }],
  },
)

test("Arrow • progressive cubic tips follow the length clock through a hairpin", () => {
  const metric = new L.ArcLengthLUT(curve)
  for (let n = 1; n <= 600; n++) {
    const g = L.drawnPath(curve, n / 600)
    const { shaft, heads, width } = arrowGeometry(g, 10, "latex", true)
    check(heads[0], shaft.cubics.at(-1)[3], width, g.points.at(-1))
    check(heads[1], shaft.cubics[0][0], width, g.points[0])
    near(L.dist(metric.pointAt(n / 600), heads[0].points[1]), 0)
  }
})

test("Arrow • the closing edge ends at the original vertex", () => {
  const g = L.path(
    [
      [32, 28],
      [132, 28],
      [132, 128],
    ],
    { closed: true },
  )
  const { heads, shaft, width } = arrowGeometry(g, 8)
  check(heads[0], shaft.points.at(-1), width, g.points[0])
  assert.ok(shaft.points.length >= 4)
  assert.ok(!shaft.closed)
})

test("Arrow • player, isolated SVG and TikZ retain the exact inset shaft and moving apex", async () => {
  const t = {
    version: 1,
    title: "Arrow",
    duration: 2,
    blocks: [{ id: "a", start: 0, height: 540, items: [curve] }],
  }
  const session = await browserSession()
  try {
    const steps = [100, 900, 2000, 900]
    const browser = await session.page.evaluate(
      async ({ t, steps }) => {
        await load(t)
        const ink = (root) =>
          [...root.querySelectorAll('path[data-item="0"]')].map((el) =>
            ["d", "stroke-width", "stroke", "fill", "opacity"].map((n) => el.getAttribute(n)),
          )
        const results = []
        for (const ms of steps) {
          p.seek(ms / 1000)
          const svg = await L.toSVG(t, ms)
          results.push([ink(p.root), ink(new DOMParser().parseFromString(svg, "image/svg+xml"))])
        }
        return results
      },
      { t, steps },
    )
    assert.deepEqual(session.errors, [])
    assert.deepEqual(browser[1], browser.at(-1))
    for (const [i, ms] of steps.entries()) {
      const [live, vector] = browser[i]
      assert.equal(live.length, 3)
      assert.deepEqual(live, vector)
      const { shaft, heads, width } = arrowGeometry(
        L.drawnPath(curve, ms / 2000),
        10,
        "latex",
        true,
      )
      assert.equal(live[0][0], L.cubicData(shaft.cubics))
      near(+live[0][1], width)
      for (const [j, h] of heads.entries()) {
        assert.equal(live[j + 1][0], L.pathData(h.points, true))
        assert.equal(live[j + 1][2], "none")
        assert.equal(live[j + 1][3], live[0][2])
      }
      const items = L.fromTikz(L.toTikzTex(t, ms), { animate: false }).blocks[0].items
      assert.equal(items.length, 3)
      const close = (p, q) => near(L.dist(p, q), 0, 0.001)
      for (const [j, a] of shaft.cubics[0].entries()) close(a, items[0].cubics[0][j])
      for (const [j, h] of heads.entries())
        for (const [k, a] of h.points.entries()) close(a, items[j + 1].points[k])
    }
  } finally {
    await session.close()
  }
})
