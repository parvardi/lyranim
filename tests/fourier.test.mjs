import { test } from "node:test"
import assert from "node:assert/strict"
import * as L from "lyranim"
import { browserSession } from "../scripts/browser.mjs"
const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) <= e, a + " ≠ " + b)
const point = (a, b, e = 1e-9) => near(L.dist(a, b), 0, e)
const parse = (d) => L.parseSvgPath(d)[0]
const rect = "M2 4 h8 v3 h-8z"
const circ = "M1 0 A1 1 0 0 1 -1 0 A1 1 0 0 1 1 0 Z"
const contour = L.seq(73, (j) => [
  3 * Math.sin((4 * L.TAU * j) / 73) + 0.4,
  2 * Math.cos((5 * L.TAU * j) / 73) + 1,
])
const cases = {
  "relative rectangle": () => {
    const g = parse(rect)
    near(new L.ArcLengthLUT(g).length, 22)
    assert.ok(g.closed)
    point(g.points.at(-1), [2, 4])
  },
  "implicit moveto line pairs": () =>
    assert.deepEqual(parse("m3 2 1 2 4 1").points, [
      [3, 2],
      [4, 4],
      [8, 5],
    ]),
  "numbers without delimiters and scientific notation": () =>
    point(parse("M-.3-.5L3e1-2").points.at(-1), [30, -2]),
  "relative cubic": () => {
    const [q] = parse("M5 10 c2 0 2 5 6 7").cubics
    assert.deepEqual(q, [
      [5, 10],
      [7, 10],
      [7, 15],
      [11, 17],
    ])
  },
  "smooth cubic uses previous handle": () =>
    point(parse("M0 0 C0 1 2 3 5 6 s3 1 4 5").cubics[1][1], [8, 9]),
  "quadratics preserve control reflection": () => {
    const c = parse("M0,0 Q3,3 6,0 t6 0").cubics
    point(c[0][1], [2, 2])
    point(c[1][1], [8, -2])
  },
  "smooth fallback after line": () => point(parse("M0 0L1 3T3 4").cubics[1][1], [1, 3]),
  "round path arc length": () => near(new L.ArcLengthLUT(parse(circ)).length, L.TAU, 0.00002),
  "sweep orientation": () => {
    const g = parse("M1 0 A1 1 0 010 1")
    point(new L.ArcLengthLUT(g).pointAt(0.5), [Math.SQRT1_2, Math.SQRT1_2], 0.00001)
  },
  "long arc": () =>
    near(new L.ArcLengthLUT(parse("M1 0A1 1 0 1 0 0 1")).length, Math.PI * 1.5, 0.00002),
  "radii corrected to bridge endpoints": () =>
    near(new L.ArcLengthLUT(parse("M-4 0 A1 1 0 0 1 4 0")).length, 4 * Math.PI, 0.00004),
  "rotated ellipse reaches target": () =>
    point(parse("M0 0A4 3 54 1 0 2 -1").points.at(-1), [2, -1]),
  "zero-radius arc is straight": () =>
    near(new L.ArcLengthLUT(parse("M0 0A0 2 0 1 0 3 4")).length, 5),
  "new move always lifts pen": () => assert.equal(L.parseSvgPath(rect + "M0 0L1 0Z").length, 2),
  "refuse executable SVG markup": () => assert.throws(() => parse("<svg><path/></svg>")),
  "reject malformed arc flags": () => assert.throws(() => parse("M1 0 A1 1 0 3 1 1 2")),
  "empty signal": () => assert.throws(() => L.fourierEpicycles([])),
  "positive and negative frequencies": () => {
    for (const f of [-7, 8]) {
      const samples = L.seq(101, (i) => L.add([2, -3], L.cis((f * L.TAU * i) / 101 + 0.45, 4)))
      const g = L.fourierEpicycles(samples, { harmonics: 1 })
      point(g.center, [2, -3])
      near(g.terms[0].amplitude, 4)
      near(g.terms[0].phase, 0.45)
      assert.equal(g.terms[0].frequency, f)
      point(g.at(0.42), L.add([2, -3], L.cis(0.42 * f * L.TAU + 0.45, 4)))
    }
  },
  "phasor endpoints": () => {
    const g = L.fourierEpicycles(contour, { harmonics: 20 })
    const c = g.chain(0.347)
    point(c[0].start, g.center)
    for (let i = 1; i < c.length; i++) {
      point(c[i].start, c[i - 1].end)
      near(L.dist(c[i].start, c[i].end), c[i].amplitude)
      assert.ok(c[i].amplitude <= c[i - 1].amplitude)
    }
    point(c.at(-1).end, g.at(0.347))
  },
  "Parseval residual": () => {
    const g = L.fourierEpicycles(contour, { harmonics: 2 })
    const err =
      contour.reduce((s, p, i) => s + L.dist(g.at(i / contour.length), p) ** 2, 0) / contour.length
    near(g.rmsError, Math.sqrt(err))
  },
  "closed duplicate omitted": () =>
    assert.equal(L.fourierEpicycles([...contour, contour[0]]).signal.length, contour.length),
  "periodic at negative times": () => {
    const g = L.fourierEpicycles(contour)
    point(g.at(-0.28), g.at(0.72))
    point(g.at(0), g.at(1))
  },
  "SVG sampled in physical distance": () => {
    const g = L.fourierEpicycles(rect, { samples: 22, harmonics: 21 })
    g.signal.forEach((p, i) => near(L.dist(p, g.signal[(i + 1) % 22]), 1))
    point(g.at(0.5), [10, 7])
  },
  "compound contours never acquire a bridge": () => {
    const d = circ + "M2 0L3 0L2 1Z"
    assert.throws(() => L.fourierEpicycles(d), /fourierContours/)
    assert.equal(L.fourierContours(d, { samples: 128 }).length, 2)
  },
  "negative harmonic limit": () =>
    assert.throws(() => L.fourierEpicycles(contour, { harmonics: -1 })),
  "only DC": () => {
    const g = L.fourierEpicycles(
      [
        [1, 2],
        [3, 4],
      ],
      { harmonics: 0 },
    )
    point(g.at(0.4), [2, 3])
    assert.deepEqual(g.chain(0.3), [])
  },
}
for (const [name, fn] of Object.entries(cases)) test("Fourier • " + name, fn)
for (const n of [1, 2, 7, 48, 127, 256, 1009, 4096])
  test("FFT • round trip and Parseval N=" + n, () => {
    const v = L.seq(n, (j) => [Math.sin(j * 0.76), Math.cos(j * 0.33)])
    const p = L.fourierTransform(v)
    const u = L.fourierTransform(p, true)
    for (let i = 0; i < n; i++) point(v[i], u[i], 1e-11)
    const energy = (s) => s.reduce((v, p) => v + L.dot(p, p), 0)
    near(energy(v) / n, energy(p), 1e-10)
  })
test("Fourier • contour model reaches exact head and supports reverse seek", () => {
  const m = {
    type: "fourier",
    contours: [contour],
    harmonics: 24,
    center: [240, 270],
    scale: 55,
    timing: { start: 0, duration: 5, ease: "linear" },
  }
  const a = L.expandModel(m, 2.5, L.state())
  const expected = L.fourierEpicycles(contour, { harmonics: 24, samples: 512 }).at(0.5)
  point(a.at(-1).at, [240 + 55 * expected[0], 270 - 55 * expected[1]])
  assert.ok(a.some((p) => p.kind === "path" && p.closed))
  L.expandModel(m, 4.9, L.state())
  assert.deepEqual(L.expandModel(m, 2.5, L.state()), a)
})
test("Fourier • browser outlines retain counters, rules, radicals and trusted math", async () => {
  const s = await browserSession()
  try {
    const result = await s.page.evaluate(async () => {
      const out = []
      for (const [value, n] of [
        ["8", 3],
        ["\\infty", 3],
        ["\\pi", 1],
        ["\\sqrt{x}", 2],
        ["\\frac{a+b}{c}", 7],
      ]) {
        const contours = await L.glyphContours(value, { resolution: 256 })
        const m = {
          type: "fourier",
          contours,
          harmonics: 28,
          center: [480, 270],
          scale: 140,
          timing: { start: 0, duration: 4 },
        }
        await load({
          version: 1,
          title: value,
          duration: 4,
          blocks: [{ id: "main", start: 0, height: 540, items: [L.model(m)] }],
        })
        const r = await at(0.61)
        out.push({
          n,
          count: contours.length,
          closed: contours.every((x) => L.dist(x[0], x.at(-1)) < 1e-8),
          bad: [...r.overlaps, ...r.broken, ...r.clipped],
        })
      }
      const blocked = await L.glyphContours("\\href{https://example.org}{x}").then(
        () => false,
        () => true,
      )
      return { out, blocked, leaked: document.querySelectorAll("body > .ly-frame").length }
    })
    assert.equal(result.leaked, 0)
    assert.ok(result.blocked)
    for (const q of result.out) {
      assert.equal(q.count, q.n)
      assert.ok(q.closed)
      assert.deepEqual(q.bad, [])
    }
    assert.deepEqual(s.errors, [])
  } finally {
    await s.close()
  }
})
