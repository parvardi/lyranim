import { createHash } from "node:crypto"
import { test } from "node:test"
import assert from "node:assert/strict"
import * as L from "lyranim"
import { browserSession } from "../scripts/browser.mjs"
const near = (a, b, e = 1e-7) => assert.ok(Math.abs(a - b) < e, a + " ≠ " + b)
const point = (a, b, e) => a.forEach((x, i) => near(x, b[i], e))
const exp = (_, [x]) => [x]
const harmonic = (_, [x, v]) => [v, -x]
const tight = { rtol: 1e-10, atol: 1e-12 }
const cases = {
  "constant derivative and absolute start time": () => {
    const v = L.rk45Trajectory((t) => [t], [3], [2, 7])
    near(v.at(5)[0], 13.5)
    near(v.at(7)[0], 25.5)
  },
  "nonuniform steps and FSAL reuse": () => {
    const s = L.rk45Trajectory(exp, [1], 8, { initialStep: 4 })
    assert.ok(s.rejected > 0)
    assert.equal(s.evaluations, 1 + 6 * (s.accepted + s.rejected))
    assert.equal(s.accepted + 1, s.times.length)
    assert.equal(s.states.length, s.times.length)
    near(s.states.at(-1)[0], Math.exp(8), 0.001)
  },
  "inverse time": () => {
    const s = L.rk45Trajectory(exp, [Math.exp(2)], [2, -1], tight)
    near(s.at(0.3)[0], Math.exp(0.3))
    near(s.at(-1)[0], Math.exp(-1))
    for (let i = 1; i < s.times.length; i++) assert.ok(s.times[i] < s.times[i - 1])
  },
  "tightening tolerance converges": () => {
    const error = (rtol) =>
      Math.abs(L.rk45Trajectory(exp, [1], 4, { rtol, atol: 1e-12 }).at(4)[0] - Math.exp(4))
    assert.ok(error(1e-10) < 1e-3 * error(1e-5))
  },
  "dense interpolation for SHO": () => {
    const s = L.rk45Trajectory(harmonic, [1, 0], L.TAU, tight)
    s.sample(1500).forEach((p, i) => point(p, L.cis((-i * L.TAU) / 1500), 2e-10))
  },
  "120 and 60 fps sample exactly the same orbit": () => {
    const s = L.rk45Trajectory(L.lorenz, [1, 1, 1], 10),
      counts = s.evaluations
    const fast = s.sample(1200),
      slow = s.sample(600)
    slow.forEach((p, i) => assert.deepEqual(p, fast[2 * i]))
    assert.equal(s.evaluations, counts)
  },
  "initial state not mutated by a callback": () => {
    const init = [1],
      v = L.rk45Trajectory(
        (_, x) => {
          x[0]++
          return [1]
        },
        init,
        1,
      )
    v.at(0.5)[0] = 23
    assert.equal(init[0], 1)
    near(v.at(0.5)[0], 1.5)
  },
  "zero interval": () => {
    const s = L.rk45Trajectory(exp, [1], 0)
    assert.equal(s.accepted, 0)
    assert.equal(s.evaluations, 0)
    assert.deepEqual(s.at(1), [1])
  },
  "bounded max step": () => {
    const s = L.rk45Trajectory(() => [1], [0], 0.43, { maxStep: 0.1, minStep: 0.02 })
    for (let i = 1; i < s.times.length; i++) assert.ok(s.times[i] - s.times[i - 1] <= 0.1000001)
    near(s.times.at(-1), 0.43)
  },
  "event bracket in decaying system": () => {
    const s = L.rk45Trajectory((_, [x]) => [-2 * x], [1], 10, { event: (_, [x]) => x - 0.25 })
    assert.ok(s.stopped)
    near(s.times.at(-1), Math.log(2))
    near(s.at(10)[0], 0.25)
    near(s.at(0.67)[0], Math.exp(-1.34))
  },
  "backward event": () => {
    const s = L.rk45Trajectory(() => [1], [2], [2, -4], { event: (_, [x]) => x })
    near(s.times.at(-1), 0)
    near(s.at(-1)[0], 0)
  },
  "step budget exhaustion": () =>
    assert.throws(() => L.rk45Trajectory(exp, [1], 10, { maxSteps: 1 }), /budget/),
  "unachievable minimum step": () =>
    assert.throws(() => L.rk45Trajectory(exp, [1], 3, { ...tight, minStep: 1 }), /minimum/),
  "derivative shape mismatch": () =>
    assert.throws(() => L.rk45Trajectory(() => [1, 1], [0], 2), /derivative/),
  "invalid derivative": () =>
    assert.throws(() => L.rk45Trajectory(() => [NaN], [0], 2), /derivative/),
  "invalid controls": () =>
    assert.throws(() => L.rk45Trajectory(exp, [1], 3, { rtol: -0.01 }), /controls/),
  "Lorenz short integration reference": () => {
    const s = L.rk45Trajectory(L.lorenz, [1, 1, 1], 1, tight)
    point(s.at(0.1), [2.13310762, 4.47142018, 1.11389889])
    point(s.at(1), [-9.37857001, -8.35703379, 29.36232534])
  },
  "bit-identical Python Lorenz steps and 60 Hz playback": () => {
    const r = L.rk45Trajectory(L.lorenz, [1, 1, 1], 40)
    assert.deepEqual([r.accepted, r.rejected, r.evaluations], [2580, 159, 16435])
    const digest = createHash("sha256")
    const scalar = Buffer.alloc(8)
    const update = (v) => {
      scalar.writeDoubleBE(v)
      digest.update(scalar)
    }
    r.times.forEach((time, i) => [time, ...r.states[i]].forEach(update))
    r.sample(2400).forEach((state, i) => {
      assert.deepEqual(state, r.at(i / 60))
      state.forEach(update)
    })
    assert.equal(
      digest.digest("hex"),
      "4608c5e2a0244e6d79dd891425c8ebfad73089ad54771d1ad27d76b35418a538",
    )
  },
  "Lorenz symmetry": () => {
    const a = L.rk45Trajectory(L.lorenz, [2, 3, 5], 3),
      b = L.rk45Trajectory(L.lorenz, [-2, -3, 5], 3)
    a.sample(120).forEach(([x, y, z], i) => point(b.at((3 * i) / 120), [-x, -y, z]))
  },
  "pendulum conserves energy": () => {
    const h = ([x, v]) => 0.5 * v * v + 1 - Math.cos(x)
    const s = L.rk45Trajectory(L.pendulum, [0.72, 0.1], 24, tight)
    for (const p of s.sample(200)) near(h(p), h(s.states[0]))
  },
  "damped pendulum loses energy": () => {
    const s = L.rk45Trajectory((t, x) => L.pendulum(t, x, 1, 0.3), [1, 0], 25)
    assert.ok(Math.hypot(...s.at(25)) < 0.04)
  },
  "predator-prey first integral": () => {
    const F = ([x, y]) => x - 3 * Math.log(x) + y - 1.5 * Math.log(y)
    const s = L.rk45Trajectory(L.lotkaVolterra, [2, 2], 12, tight)
    for (const p of s.sample(400)) near(F(p), F(s.states[0]))
  },
  "van der Pol limit cycle": () => {
    const s = L.rk45Trajectory(L.vanDerPol, [0.1, 0], 30)
    const r = Math.max(
      ...s
        .sample(1500)
        .slice(-500)
        .map((x) => x[0]),
    )
    assert.ok(r > 2 && r < 2.02)
  },
  "streamlines reach the boundary in both directions": () => {
    const [p] = L.odeStreamplot(() => [1, 0], [[0, 0]], [-1, 1, -1, 1], { samples: 9 })
    point(p[0], [-1, 0])
    point(p.at(-1), [1, 0])
    point(p[9], [0, 0])
  },
  "streamline boundary starts": () => {
    const [p] = L.odeStreamplot(() => [1, 0], [[1, 0]], [-1, 1, -1, 1], { direction: "forward" })
    assert.deepEqual(p, [[1, 0]])
  },
  "stationary equilibrium": () =>
    assert.deepEqual(
      L.odeStreamplot(() => [0, 0], [[0.2, 0]], [-1, 1, -1, 1]),
      [[[0.2, 0]]],
    ),
  "sampled custom field exact for bilinear inputs": () => {
    const f = ([x, y]) => [x * y + 4, x + 3 * y]
    const grid = JSON.parse(JSON.stringify(L.samplePhaseField(f, [-4, 4, -3, 3], 12, 10)))
    point(L.phaseDerivative(grid)(0, [1.78, -2.1]), f([1.78, -2.1]))
  },
}
for (const [key, fn] of Object.entries(cases)) test("RK45 • " + key, fn)
const spec = {
  type: "ode",
  system: L.samplePhaseField(([x, y]) => [y, -x], [-2, 2, -2, 2], 6),
  center: [480, 270],
  scale: 90,
  initial: [1, 0],
  handle: "initial",
  horizon: L.TAU,
  timing: { start: 0, duration: 4, ease: "linear" },
}
const tape = (patch = {}) =>
  L.parseTape({
    version: 1,
    duration: 4,
    title: "Portrait",
    blocks: [{ id: "phase", start: 0, height: 540, items: [L.model({ ...spec, ...patch })] }],
  })
for (const bad of [
  { initial: [0] },
  { system: "run" },
  { system: { bounds: [0, 1, 0, 1], vectors: [] } },
  { horizon: 0 },
  { samples: 1e7 },
  { handle: "<script>" },
  { bounds: [0, 0, 1, 1] },
])
  test("ODE • reject malformed " + JSON.stringify(bad), () => assert.throws(() => tape(bad)))
test("ODE • restoring the initial condition restores the exact curve", () => {
  const s = L.state()
  const a = L.expandModel(spec, 1, s)
  point(a.at(-2).at, [480, 360], 0.0002)
  s.points.initial = [480, 180]
  const b = L.expandModel(spec, 1, s)
  point(b.at(-2).at, [570, 270], 0.0002)
  delete s.points.initial
  assert.deepEqual(L.expandModel(spec, 1, s), a)
})
test("ODE • drag initial point on canvas, clamp bounds and re-export", async () => {
  const session = await browserSession()
  try {
    const { page } = session
    await page.evaluate(
      async (t) => {
        await load(t)
        p.seek(1)
      },
      JSON.parse(JSON.stringify(tape())),
    )
    const node = page.locator('[data-drag="initial"]')
    assert.equal(await node.count(), 1)
    const old = await page.locator("article > svg:first-child > path").first().getAttribute("d")
    await page.mouse.move(570, 270)
    await page.mouse.down()
    await page.mouse.move(480, 180, { steps: 5 })
    const r = await page.evaluate(async () => ({
      handle: p.state.points.initial,
      svg: await L.toSVG(p.tape, 1000, { state: p.state }),
    }))
    point(r.handle, [480, 180])
    assert.ok(!r.svg.includes('d="' + old + '"'))
    assert.ok(r.svg.includes('d="M480 180L'))
    await page.mouse.move(120, 40)
    await page.mouse.up()
    point(await page.evaluate(() => p.state.points.initial), [300, 90])
    assert.deepEqual(session.errors, [])
  } finally {
    await session.close()
  }
})
test("RK45 • an initially stationary non-autonomous field can move", () => {
  const [p] = L.odeStreamplot((_, t) => [t, 0], [[0, 0]], [-2, 2, -1, 1], {
    duration: 1,
    direction: "forward",
  })
  point(p.at(-1), [0.5, 0])
})
test("ODE • no silent extrapolation beyond the sampled field", () => {
  assert.throws(() => tape({ initial: [5, 2] }))
  assert.throws(() => tape({ bounds: [-3, 3, -2, 2] }))
})

test("ODE • the screen-space trace resolves turns between sparse requests", () => {
  const m = { ...spec, samples: 4, guide: true }
  const paths = L.expandModel(m, 2, L.state())
  const guide = paths[0].points
  assert.ok(guide.length > 64)
  for (let j = 1; j < guide.length; j++) {
    const p = L.mix(guide[j - 1], guide[j], 0.5)
    near(L.dist(p, m.center), m.scale, 0.11)
  }
  point(paths.at(-2).at, [390, 270], 0.0005)
  const half = paths.at(-3).points
  point(half.at(-1), paths.at(-2).at)
  assert.ok(half.length < guide.length)
})
