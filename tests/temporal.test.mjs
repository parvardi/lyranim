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

import { showcase } from "lyranim/showcase"

for (const [number, names] of [
  [13, ["H", "N", "O", "A", "B", "C"]],
  [14, ["C", "C'", "O"]],
  [29, ["\\delta"]],
]) {
  test("kinetic • no placement jumps during reveal of " + showcase[number - 1].title, async () => {
    const session = await browserSession()
    try {
      const result = await session.page.evaluate(
        async ({ tape, names }) => {
          await load(tape)
          let jump = 0,
            start,
            finish
          const previous = {}
          const failures = []
          const get = () =>
            [...document.querySelectorAll(".ly-type")].flatMap((el) => {
              if (!names.includes(el.dataset.latex)) return []
              const { x, y } = el.getBoundingClientRect()
              return [[el.dataset.latex, x, y]]
            })
          for (let frame = 0; frame <= 600; frame++) {
            p.seek(frame / 60)
            const r = p.audit()
            if (r.overlaps.length || r.clipped.length) failures.push([frame, r.overlaps, r.clipped])
            const points = get()
            if (frame === 330) start = points
            if (frame === 600) finish = points
            for (const [name, x, y] of points) {
              const old = previous[name]
              if (old) jump = Math.max(jump, Math.hypot(x - old[0], y - old[1]))
              previous[name] = [x, y]
            }
          }
          p.seek(5.5)
          const reverse = get()
          let slider
          const redraw = tape.blocks[0].items.find((p) => p.kind === "redraw")
          if (redraw) {
            p.seek(0)
            p.setSlider(
              redraw.slider,
              L.lerp(...redraw.range, L.progress(5.5, redraw.timing)),
              false,
            )
            slider = get()
          }
          return { jump, start, reverse, slider, finish, failures: failures.slice(0, 3) }
        },
        { tape: showcase[number - 1], names },
      )
      assert.deepEqual(result.failures, [])
      assert.equal(result.finish.length, names.length)
      assert.deepEqual(result.reverse, result.start)
      if (number === 14) {
        assert.ok(result.jump > 0 && result.jump < 2, String(result.jump))
        assert.deepEqual(result.slider, result.start)
      } else assert.equal(result.jump, 0)
    } finally {
      await session.close()
    }
  })
}

for (const [name, frame] of [
  ["unknown anchor", { labels: [{ ...label, anchor: [NaN, 270] }] }],
  ["missing coordinate", { labels: [{ ...label, anchor: [480] }] }],
  ["normal", { labels: [{ ...label, normal: [1, Infinity] }] }],
  ["gap", { labels: [{ ...label, gap: -1 }] }],
  ["negative label width", { labels: [{ ...label, w: -8 }] }],
  ["fixed corner", { labels: [label], fixed: [{ x: NaN, y: 240, w: 80, h: 5 }] }],
  ["fixed size", { labels: [label], fixed: [{ x: 455, y: 240, w: NaN, h: 5 }] }],
  ["unknown stroke end", { labels: [label], ink: [{ a: anchor, b: [440, NaN], radius: 3 }] }],
  ["negative radius", { labels: [label], ink: [{ a: anchor, b: anchor, radius: -60 }] }],
]) {
  test("kinetic • reject invalid " + name + " at a single event", () => {
    assert.throws(
      () => new L.TemporalLayoutSolver().solve(1, (t) => (t === 0.42 ? frame : sweep(t)), [0.42]),
      RangeError,
    )
  })
}
test("kinetic • snapshots a mutable trajectory before the next call", () => {
  const frame = sweep(0)
  const reuse = (t) => {
    frame.ink[0].a[0] = frame.ink[0].b[0] = 144 + 800 * t
    return frame
  }
  const m = new L.TemporalLayoutSolver({ fps: 24 }).solve(1, reuse)
  verify(m, sweep)
  assert.deepEqual(m.offsets(0.42), plan.offsets(0.42))
})
test("kinetic • an underestimated speed cannot hide the final observation", () => {
  const m = new L.TemporalLayoutSolver({ fps: 2, speedBound: 0, maxOffset: 2 }).solve(1, (t) => {
    const point = [100 + 380 * t, 270]
    return { labels: [label], ink: [{ a: point, b: point, radius: 1 }] }
  })
  assert.deepEqual(m.unresolved, [{ label: 0, start: 0.5, end: 1 }])
  assert.equal(m.clear, false)
})
test("kinetic • invalid query times never reach the sampler", () => {
  let reads = 0
  const m = new L.TemporalLayoutSolver({ fps: 1 }).solve(1, (t) => {
    reads++
    return sweep(t)
  })
  assert.throws(() => m.offsets(NaN), RangeError)
  assert.throws(() => m.at(-Infinity), RangeError)
  assert.equal(reads, 2)
})
test("kinetic • a subnormal grid rate still includes both ends", () => {
  const m = new L.TemporalLayoutSolver({ fps: Number.MIN_VALUE }).solve(0.25, () => ({
    labels: [label],
  }))
  assert.deepEqual(m.times, [0, 0.25])
  assert.deepEqual(m.at(0.125), [L.boxAt(anchor, 50, 24)])
})
test("kinetic • reject an overfull cue grid before sampling", () => {
  const many = Array.from({ length: 20000 }, (_, i) => (i + 1) / 20002)
  assert.throws(
    () => new L.TemporalLayoutSolver().solve(1, () => assert.fail("sampler ran"), many),
    /time grid/,
  )
})
test("kinetic • keep coincident arithmetic cues and a usable Hermite interpolant", () => {
  const m = new L.TemporalLayoutSolver({ fps: 10 }).solve(1, sweep, [0.3, 0.1 + 0.2])
  assert.ok(m.times.includes(0.3) && m.times.includes(0.1 + 0.2))
  verify(m, sweep)
})
