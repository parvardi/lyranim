import { test } from "node:test"
import assert from "node:assert/strict"
import * as L from "lyranim"
import { browserSession } from "../scripts/browser.mjs"
const near = (a, b, e = 1e-10) => assert.ok(Math.abs(a - b) < e, a + " ≠ " + b)
const check = (a, b) => {
  assert.equal(a.length, b.length)
  a.forEach((v, i) => (Array.isArray(v) ? check(v, b[i]) : near(v, b[i])))
}
const sum = (a) => a.reduce((a, b) => a + b, 0)
const q = [
  [1, 2, -0.2],
  [-1, 1, 2],
  [2, -1, 1],
  [1, 0.25, 1],
]
const k = [
  [1, 1, 1],
  [2, 0.2, -1],
  [-1, 2, 1],
  [0, -1, 2],
]
const v = [
  [1, 0.6, -0.5],
  [-0.1, 1, 0.2],
  [0.7, -0.4, -1],
  [0.2, 0.7, 0.3],
]
const attention = {
  type: "attention",
  queries: q,
  keys: k,
  values: v,
  scale: 58,
  center: [460, 275],
}
const tensor = {
  type: "tensor",
  stages: [
    { label: "X", values: [q, k, v] },
    { label: "W", values: k },
    { label: "Y", values: v },
  ],
  routes: [k.map((r, i) => [...r, i / 3]), L.attentionMatrix(q, k)],
  scale: 46,
  center: [480, 290],
}
const markov = {
  type: "markov",
  transition: [
    [0.7, 0.2, 0.1],
    [0.4, 0.4, 0.2],
    [0, 0.5, 0.5],
  ],
  initial: [1, 0, 0],
  steps: 5,
  labels: ["A", "B", "C"],
  span: 300,
  scale: 300,
  center: [240, 420],
}
const density = {
  type: "density",
  law: { type: "samples", data: [-2, -1, -0.5, -0.5, 0, 0.7, 1.2, 1.5], bandwidth: 0.58 },
  domain: [-4, 4],
  span: 345,
  scale: 700,
  center: [700, 420],
}
const tape = (...models) => ({
  version: 1,
  title: "routes",
  duration: 5,
  blocks: [
    {
      id: "a",
      start: 0,
      height: 540,
      items: models.map((m) =>
        L.model({ ...m, timing: { start: 0, duration: 5, ease: "linear" } }),
      ),
    },
  ],
})
const cases = {
  "normal density peak": () =>
    near(
      L.probabilityDensity(4, { type: "normal", mean: 4, scale: 2 }),
      1 / Math.sqrt(8 * Math.PI),
    ),
  "Laplace density": () =>
    near(L.probabilityDensity(1, { type: "laplace", mean: 4, scale: 3 }), 1 / (6 * Math.E)),
  "uniform support": () =>
    check(
      [-2, -1, 0, 1, 2].map((x) => L.probabilityDensity(x, { type: "uniform", interval: [-1, 1] })),
      [0, 0.5, 0.5, 0.5, 0],
    ),
  "exponential support": () =>
    check(
      [-1, 0, 1].map((x) => L.probabilityDensity(x, { type: "exponential", rate: 2 })),
      [0, 2, 2 * Math.exp(-2)],
    ),
  "kernel mass": () =>
    near((sum(L.densityCurve(density.law, [-10, 10], 1024).map((p) => p[1])) * 20) / 1024, 1),
  "kernel symmetry": () => {
    const law = { type: "samples", data: [1, -1], bandwidth: 0.25 }
    near(L.probabilityDensity(1, law), L.probabilityDensity(-1, law))
  },
  "binomial mass at boundaries": () => {
    for (const p of [0, 0.2, 1])
      near(sum(L.seq(61, (i) => L.probabilityMass(i, { type: "binomial", p, trials: 60 }))), 1)
  },
  "Poisson normalization at a high rate": () =>
    near(sum(L.seq(1600, (i) => L.probabilityMass(i, { type: "poisson", rate: 900 }))), 1),
  "discrete support": () => {
    for (const k of [-1, 0.5, 3])
      near(L.probabilityMass(k, { type: "binomial", p: 1, trials: 2 }), 0)
    near(L.probabilityMass(0, { type: "poisson", rate: 0 }), 1)
  },
  "invalid density parameters": () => {
    for (const d of [
      { type: "samples", bandwidth: 0.2, data: [] },
      { type: "exponential", rate: 0 },
      { type: "normal", scale: -1 },
      { type: "uniform", interval: [1, 0] },
    ])
      assert.throws(() => L.probabilityDensity(0, d))
  },
  "probability propagated as a row": () =>
    check(L.markovDistribution(markov.initial, markov.transition, 2), [0.57, 0.27, 0.16]),
  "periodic chain after a trillion steps": () =>
    check(
      L.markovDistribution(
        [0, 1],
        [
          [0, 1],
          [1, 0],
        ],
        1e12 + 1,
      ),
      [1, 0],
    ),
  "absorbing states do not imply a unique equilibrium": () =>
    assert.throws(() =>
      L.stationaryDistribution([
        [1, 0],
        [0, 1],
      ]),
    ),
  "equilibrium for periodic chain": () =>
    check(
      L.stationaryDistribution([
        [0, 1],
        [1, 0],
      ]),
      [0.5, 0.5],
    ),
  "ergodic convergence": () =>
    check(
      L.markovDistribution(markov.initial, markov.transition, 300),
      L.stationaryDistribution(markov.transition),
    ),
  "reject signed mass and bad row sums": () => {
    for (const p of [
      [
        [1, 0],
        [0, 0],
      ],
      [
        [1, 0],
        [-1, 2],
      ],
      [[1], [1]],
    ])
      assert.throws(() => L.markovDistribution([1, 0], p))
  },
  "stable large logits": () => check(L.softmax([10000, 10000, 0, -Infinity]), [0.5, 0.5, 0, 0]),
  temperature: () => check(L.softmax([0, Math.log(9)], 2), [0.25, 0.75]),
  "fully masked requests fail explicitly": () =>
    assert.throws(() => L.attentionMatrix([[1]], [[1], [1]], { mask: [[false, false]] })),
  "causal rows": () =>
    check(L.attentionMatrix([[0], [0], [0]], [[1], [2], [3]], { causal: true }), [
      [1, 0, 0],
      [0.5, 0.5, 0],
      [1 / 3, 1 / 3, 1 / 3],
    ]),
  "cross attention": () => {
    const r = L.scaledDotProductAttention(
      [[Math.SQRT2, 0]],
      [
        [Math.log(3), 1],
        [0, 2],
      ],
      [
        [1, 3, -2],
        [3, 1, 2],
      ],
    )
    check(r.weights, [[0.75, 0.25]])
    check(r.output, [[1.5, 2.5, -1]])
  },
  "permuting keys and values together leaves outputs unchanged": () =>
    check(
      L.scaledDotProductAttention(q, k, v).output,
      L.scaledDotProductAttention(q, [...k].reverse(), [...v].reverse()).output,
    ),
  "boolean masks": () =>
    check(L.attentionMatrix([[1]], [[1], [100]], { mask: [[true, false]] }), [[1, 0]]),
  "invalid routing shapes": () => {
    for (const m of [
      { ...attention, values: [] },
      { ...attention, keys: [[1, 2]] },
      { ...attention, mask: [[true]] },
      { ...attention, temperature: 0 },
      { ...tensor, routes: [[[1]], [[2]]] },
      { ...tensor, stages: tensor.stages.slice(0, 1) },
    ])
      assert.throws(() => L.parseTape(tape(m)))
  },
  "one docked arrowhead per destination": () => {
    const items = L.tensorFlow(tensor.stages, { ...tensor, progress: 0.3 })
    assert.equal(items.filter((p) => p.arrow).length, 8)
    assert.equal(items.filter((p) => p.kind === "tex").length, 3)
    assert.ok(items.some((p) => p.kind === "dot" && p.glow))
  },
  "Markov bar animation preserves total mass": () => {
    const m = tape(markov).blocks[0].items[0].model
    for (const t of [0, 0.2, 1.11, 3.99, 5]) {
      const bars = L.expandModel(m, t, L.state()).filter((p) => p.kind === "path" && !p.fill)
      near(sum(bars.map((p) => (markov.center[1] - p.points[0][1]) / markov.scale)), 1)
    }
  },
  "attention highlights blend across the row boundary": () => {
    const m = tape(attention).blocks[0].items[0].model
    const colors = (t) =>
      L.expandModel(m, t, L.state())
        .filter((p) => p.kind === "tex")
        .map((p) => L.resolve("obsidian-cinema", p.color))
    assert.deepEqual(colors(1.24999999), colors(1.25000001))
    assert.notDeepEqual(colors(0.6), colors(2))
  },
}
for (const [name, run] of Object.entries(cases)) test("Probability and routing • " + name, run)
test("Probability and routing • both themes in Chromium", async () => {
  const s = await browserSession()
  try {
    const r = await s.page.evaluate(
      async (tapes) => {
        const problems = []
        for (const t of tapes)
          for (const theme of ["obsidian-cinema", "warm-monograph"]) {
            await load(t, { theme })
            for (const time of [0.12, 0.25, 0.45, 0.64, 0.93, 1, 0.1]) {
              const r = await at(time)
              problems.push(...r.overlaps, ...r.clipped, ...r.broken, ...r.contrast)
            }
          }
        return problems
      },
      [tape(attention), tape({ ...attention, causal: true }), tape(tensor), tape(markov, density)],
    )
    assert.deepEqual(r, [])
    assert.deepEqual(s.errors, [])
  } finally {
    await s.close()
  }
})
