import { test } from "node:test"
import assert from "node:assert/strict"
import * as L from "lyranim"
import { browserSession } from "../scripts/browser.mjs"
const anchor = [480, 270],
  label = { anchor, w: 50, h: 24, preserve: true }
const sweep = (t) => ({
  labels: [label],
  ink: [{ a: [144 + 800 * t, 245], b: [144 + 800 * t, 295], radius: 3 }],
})
const plan = new L.TemporalLayoutSolver({ fps: 24 }).solve(1, sweep)
function verify(m, fn, n = 2000) {
  assert.deepEqual(m.unresolved, [])
  for (let i = 0; i <= n; i++) {
    const t = i / n,
      { ink = [], fixed = [] } = fn(t),
      boxes = m.at(t)
    const r = L.collisions([...boxes, ...fixed], ink)
    assert.deepEqual(r.overlaps, [], "collision at " + t)
    assert.deepEqual(r.clipped, [], "clip at " + t)
  }
}
test("kinetic • moving segment clears label through t=0.42", () => verify(plan, sweep))
test("kinetic • begins and settles at the anchor", () => {
  assert.deepEqual(plan.offsets(0), [[0, 0]])
  assert.deepEqual(plan.offsets(1), [[0, 0]])
})
test("kinetic • motion begins before contact", () => {
  assert.ok(L.norm(plan.offsets(0.33)[0]) > 12)
  assert.ok(!L.intersects(L.boxAt(anchor, 50, 24), sweep(0.33).ink[0]))
})
test("kinetic • continuous velocities at internal knots", () => {
  const h = 1e-7
  for (const t of plan.times.slice(1, -1)) {
    const v = (t) => L.scale(L.sub(plan.offsets(t + h)[0], plan.offsets(t)[0]), 1 / h)
    assert.ok(L.dist(v(t - h), v(t)) < 0.04)
  }
})
test("kinetic • random access is stable", () => {
  const first = plan.at(0.42)
  plan.at(0.5)
  plan.at(0.11)
  assert.deepEqual(plan.at(0.42), first)
})
test("kinetic • interval with no sample at crossing", () => {
  const f = (t) => ({
    labels: [label],
    ink: [{ a: [310 + 300 * t, 270], b: [310 + 300 * t, 270], radius: 4 }],
  })
  verify(new L.TemporalLayoutSolver({ fps: 4 }).solve(1, f), f)
})
test("kinetic • supports an explicit speed bound on nonlinear trajectories", () => {
  const f = (t) => ({
    labels: [label],
    ink: [
      {
        a: [480 + 120 * Math.cos(Math.PI * t), 270],
        b: [480 + 120 * Math.cos(Math.PI * t), 270],
        radius: 4,
      },
    ],
  })
  verify(new L.TemporalLayoutSolver({ fps: 30, speedBound: 120 * Math.PI }).solve(1, f), f)
})
test("kinetic • moving text versus text", () => {
  const f = (t) => ({ labels: [label], fixed: [L.boxAt([260 + t * 400, 266], 55, 21)] })
  verify(new L.TemporalLayoutSolver().solve(1, f), f)
})
test("kinetic • simultaneously moving labels", () => {
  const f = (t) => ({
    labels: [
      { ...label, anchor: [360 + 240 * t, 280] },
      { ...label, anchor: [600 - 240 * t, 280] },
    ],
  })
  verify(new L.TemporalLayoutSolver().solve(1, f), f)
})
test("kinetic • retain unsolved spans", () => {
  const m = new L.TemporalLayoutSolver().solve(1, () => ({
    labels: [label],
    fixed: [L.boxAt(anchor, 800, 490)],
  }))
  assert.equal(m.clear, false)
  assert.ok(m.unresolved.length > 0)
  assert.equal(m.at(0.5).length, 1)
})
test("kinetic • reject changing topology", () =>
  assert.throws(() =>
    new L.TemporalLayoutSolver().solve(1, (t) => ({ labels: t > 0.5 ? [label] : [] })),
  ))
test("kinetic • reject invalid motion bound", () =>
  assert.throws(() => new L.TemporalLayoutSolver({ speedBound: -1 }).solve(1, sweep)))
test("kinetic • include cue events", () =>
  assert.ok(new L.TemporalLayoutSolver().solve(1, sweep, [0.42]).times.includes(0.42)))
test("kinetic • temporal planning feeds live playback and reverse seeks", async () => {
  const s = await browserSession()
  try {
    const t = {
      version: 1,
      title: "Sweep",
      duration: 1,
      blocks: [
        {
          id: "s",
          start: 0,
          height: 540,
          items: [
            L.label(anchor, "A", { prefer: "avoid", size: 24 }),
            L.path(
              [
                [144, 245],
                [144, 295],
              ],
              {
                width: 6,
                effects: [{ kind: "move", to: [944, 245], ease: "linear", start: 0, duration: 1 }],
              },
            ),
          ],
        },
      ],
    }
    const result = await s.page.evaluate(async (t) => {
      await load(t)
      const positions = [],
        errors = []
      for (let i = 0; i <= 240; i++) {
        p.seek(i / 240)
        const r = p.audit()
        positions.push(r.boxes[0].y)
        errors.push(...r.overlaps, ...r.clipped)
      }
      p.seek(0.25)
      return { positions, errors, quarter: p.audit().boxes[0].y }
    }, t)
    assert.deepEqual(result.errors, [])
    const p = result.positions
    assert.equal(p[0], p.at(-1))
    assert.equal(result.quarter, p[60])
    assert.ok(Math.abs(p[100] - p[0]) > 40)
    assert.ok(Math.max(...p.slice(1).map((x, i) => Math.abs(x - p[i]))) < 7)
  } finally {
    await s.close()
  }
})
