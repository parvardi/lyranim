import { test } from "node:test"
import assert from "node:assert/strict"
import * as L from "lyranim"
import { browserSession } from "../scripts/browser.mjs"
const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) <= e, a + " ≠ " + b)
const sum = (a) => a.reduce((u, v) => u + v, 0)
const line = (f, n = 37) => L.seq(n, (i) => f((i * L.TAU) / n))
const grid = (f, n = 11, m = 8) => line((y) => line((x) => f(x, y), n), m)
const compare = (a, b) => {
  assert.equal(a.length, b.length)
  a.forEach((p, i) => (Array.isArray(p) ? compare(p, b[i]) : near(p, b[i])))
}
const norm = (a) => sum(a.flat().map((p) => L.dot(p, p)))
const delta = grid((x, y) => +(x === 0 && y === 0))
const timing = { start: 0, duration: 2, ease: "linear" }
const wave = {
  equation: "wave",
  initial: grid((x, y) => Math.cos(x - 2 * y)),
  horizon: Math.PI / Math.sqrt(5),
  limits: [-1, 1],
  timing,
  slider: "phase",
}
const signal = {
  type: "signal",
  center: [480, 400],
  scale: 40,
  span: 480,
  timing,
  horizon: Math.PI,
  initial: [line(Math.sin)],
  equation: "wave",
  shade: true,
}
const field = L.pdeField(wave, [240, 40], 480, 240)
const tape = {
  version: 1,
  title: "Fields",
  duration: 2,
  blocks: [{ id: "fields", start: 0, height: 540, items: [field, L.model(signal)] }],
}
const cases = {
  "Nyquist splitting preserves real samples and creates a symmetric cosine": () => {
    const f = L.periodicField(
      [
        [
          [1, 0],
          [-1, 0],
          [1, 0],
          [-1, 0],
        ],
      ],
      { equation: "wave" },
    )
    compare(
      f(0, 16)[0],
      line((x) => [Math.cos(2 * x), 0], 16),
    )
    assert.throws(() => f(1, 2))
  },
  "periodic display includes equal seams": () => {
    const rows = L.fieldColors(wave, 0.24)
    assert.deepEqual(rows.at(-1), rows[0])
    for (const row of rows) assert.equal(row[0], row.at(-1))
  },
  "standing wave": () =>
    compare(
      L.waveField1D(
        line((x) => Math.sin(3 * x)),
        1.24,
        { speed: 2 },
      ),
      line((x) => Math.sin(3 * x) * Math.cos(6 * 1.24)),
    ),
  "traveling wave transports its asymmetric slope": () =>
    compare(
      L.waveField1D(line(Math.cos), 0.78, { velocity: line(Math.sin) }),
      line((x) => Math.cos(x - 0.78)),
    ),
  "zero mode with velocity": () =>
    compare(L.waveField1D([1, 1, 1], 0.75, { velocity: [4, 4, 4] }), [4, 4, 4]),
  "zero speed retains each velocity": () =>
    compare(L.waveField1D([0.2, 0.4], 3, { velocity: [1, -1], speed: 0 }), [3.2, -2.6]),
  "wave energy at each quarter cycle": () => {
    const t = 0.72,
      speed = 1.4,
      n = 128,
      a = line((x) => Math.cos(2 * x), n),
      f = (t) => L.waveField1D(a, t, { speed })
    const u = f(t),
      l = f(t - 1e-6),
      r = f(t + 1e-6)
    near(
      sum(u.map((p, i) => ((r[i] - l[i]) * 5e5) ** 2 + (2 * speed * p) ** 2)),
      ((2 * speed) ** 2 * n) / 2,
      2e-6,
    )
  },
  "two-dimensional wave mode with non-square physical domain": () =>
    compare(
      L.waveField2D(
        grid((x, y) => Math.cos(2 * x + 3 * y)),
        0.5,
        { size: [Math.PI, L.TAU] },
      ),
      grid((x, y) => Math.cos(2 * x + 3 * y) * Math.cos(2.5)),
    ),
  "wave time reversal": () => compare(L.waveField2D(delta, 0.4), L.waveField2D(delta, -0.4)),
  "heat eigenmode": () =>
    compare(
      L.heatDiffusion1D(
        line((x) => 2 + Math.sin(5 * x)),
        0.6,
        { diffusivity: 0.15 },
      ),
      line((x) => 2 + Math.sin(5 * x) * Math.exp(-0.15 * 25 * 0.6)),
    ),
  "heat mass over time": () => {
    for (const t of [0, 0.1, 1, 1e4]) near(sum(L.heatDiffusion2D(delta, t).flat()), 1)
  },
  "lattice heat positivity and smoothing": () => {
    const v = L.heatDiffusion2D(delta, 0.01, { laplacian: "lattice" }).flat()
    assert.ok(v.every((x) => x >= -1e-12 && x < 1))
    near(sum(v), 1)
  },
  "lattice Nyquist rate": () =>
    compare(
      L.heatDiffusion1D([1, -1, 1, -1], 1, { length: 4, laplacian: "lattice" }),
      [1, -1, 1, -1].map((x) => x * Math.exp(-4)),
    ),
  "heat semigroup": () =>
    compare(L.heatDiffusion2D(L.heatDiffusion2D(delta, 0.3), 0.7), L.heatDiffusion2D(delta, 1)),
  "backwards heat rejected": () => assert.throws(() => L.heatDiffusion1D([1, 2], -0.001)),
  "Schrödinger phase": () =>
    compare(
      L.schrodinger1D(
        line((x) => L.cis(-4 * x)),
        0.75,
        { mass: 2 },
      ),
      line((x) => L.cis(-4 * x - 3)),
    ),
  "probability norm": () => {
    const psi = grid((x, y) => L.cis(x + y, 0.5 + Math.cos(x - 3 * y)))
    near(norm(L.schrodinger2D(psi, 4)), norm(psi))
    compare(L.schrodinger2D(L.schrodinger2D(psi, 7.8), -7.8), psi)
  },
  "free packet probability and moments": () => {
    const g = (x) => L.quantumPacket(x, 2, { center: -1, waveNumber: 3, mass: 2, sigma: 0.5 }),
      d = L.seq(6000, (i) => i / 100 - 30)
    near(sum(d.map((x) => g(x).density)) / 100, 1)
    near(sum(d.map((x) => x * g(x).density)) / 100, 2)
    near(sum(d.map((x) => (x - 2) ** 2 * g(x).density)) / 100, 1.25)
  },
  "2D packet separates": () => {
    const q = L.quantumPacket2D([0.5, 1], 2, { waveVector: [2, 3], sigma: [1, 0.5] })
    compare(q.mean, [4, 6])
    compare(q.deviation, [Math.SQRT2, 0.5 * Math.sqrt(17)])
    near(L.dot(q.psi, q.psi), q.density)
  },
  "finite differences obey the free Schrödinger equation": () => {
    const q = (x, t) => L.quantumPacket(x, t, { center: 0.1, waveNumber: 2, sigma: 0.6 }).psi
    const h = 0.0001,
      t = 0.3,
      x = 0.8
    const a = q(x, t - h),
      b = q(x, t + h),
      c = q(x - h, t),
      d = q(x + h, t),
      f = q(x, t)
    near((b[0] - a[0]) / (2 * h), -(c[1] + d[1] - 2 * f[1]) / (2 * h * h), 2e-7)
    near((b[1] - a[1]) / (2 * h), (c[0] + d[0] - 2 * f[0]) / (2 * h * h), 2e-7)
  },
  "flattened complex phase components": () => {
    const m = { equation: "quantum", initial: [[1, 0]], imaginary: [[0, 2]], horizon: 1 }
    compare(L.fieldValues(m, 0), [[1, 4]])
    compare(L.fieldValues({ ...m, quantity: "imaginary" }, 0), [[0, 2]])
    compare(L.fieldValues({ ...m, quantity: "modulus" }, 0), [[1, 2]])
  },
  "reject ill-defined problems": () => {
    for (const run of [
      () => L.quantumPacket(0, 1, { sigma: 0 }),
      () => L.schrodinger1D([[1, 2]], 1, { mass: 0 }),
      () => L.heatDiffusion2D([[1], [2, 3]], 1),
      () => L.waveField1D([1, 2], 1, { velocity: [1] }),
      () => L.waveField1D([], 1),
      () => L.pdeField(signal, [0, 0], 1, 1),
    ])
      assert.throws(run)
  },
  "parsed tape rejects malformed grid and colors": () => {
    L.parseTape(tape)
    for (const invalid of [
      { palette: ["color", "blue"] },
      {
        initial: [
          [1, 2],
          [1, 2],
        ],
      },
      { velocity: [[1, 2]] },
      { horizon: -1 },
      { limits: [3, 2] },
      { size: [1, 0] },
    ]) {
      const t = structuredClone(tape)
      Object.assign(t.blocks[0].items[0].evolution, invalid)
      assert.throws(() => L.parseTape(t))
    }
  },
  "animation overrides and reverse seek": () => {
    const end = L.evolvedField(field, 2, {}).rows
    assert.notDeepEqual(field.rows, end)
    assert.deepEqual(L.evolvedField(field, 0, { phase: 1 }).rows, end)
    assert.deepEqual(L.evolvedField(field, 0, {}).rows, field.rows)
    const f = (k) => L.expandModel(signal, k, L.state()).at(-1)
    near(f(0).points[5][1] + f(2).points[5][1], 800)
    near(f(1).points[5][1], 400)
  },
  "TeX uses the same clock as the display": () => {
    const strip = (t) => t.split("\\pgfdeclarehorizontalshading")[1].split("\\pgftext")[0]
    const start = L.toTikzTex(tape, 0),
      end = L.toTikzTex(tape, 2000)
    assert.notEqual(strip(start), strip(end))
    assert.equal(
      strip(L.toTikzTex(tape, 0, { state: { ...L.state(), params: { phase: 1 } } })),
      strip(end),
    )
  },
}
for (const [name, run] of Object.entries(cases)) test("Fields • " + name, run)
test("Fields • one canvas during motion and native gradients in SVG", async () => {
  const s = await browserSession()
  try {
    const result = await s.page.evaluate(async (tape) => {
      await load(tape)
      const canvas = document.querySelector(".ly-frame canvas")
      const first = () =>
        Array.from(canvas.getContext("2d").getImageData(0, 0, 1, 1).data).slice(0, 3)
      const a = first()
      p.seek(2)
      const b = first()
      p.seek(0)
      const c = first()
      const svg = await L.toSVG(tape, 2000)
      return {
        a,
        b,
        c,
        same: document.querySelector(".ly-frame canvas") === canvas,
        gradients: svg.includes("linearGradient"),
        noBitmap: !svg.includes("<canvas"),
      }
    }, tape)
    assert.deepEqual(result, {
      a: [255, 219, 135],
      b: [17, 26, 54],
      c: [255, 219, 135],
      same: true,
      gradients: true,
      noBitmap: true,
    })
    assert.deepEqual(s.errors, [])
  } finally {
    await s.close()
  }
})

test("Vector strips have no paper seams on fractional and resized viewports", async () => {
  const session = await browserSession()
  try {
    const { page } = session
    await page.evaluate(async () => {
      const field = {
        kind: "field",
        at: [49.6, 103.2],
        width: 460.8,
        height: 393.6,
        rows: Array(2).fill(["#102035", "#102035"]),
      }
      await load({
        version: 1,
        title: "Seams",
        duration: 1,
        theme: "warm-monograph",
        blocks: [{ id: "s", height: 540, start: 0, items: [field] }],
      })
    })
    for (const width of [960, 600, 817, 1200]) {
      await page.setViewportSize({ width, height: Math.ceil((width * 9) / 16) })
      await page.evaluate(async (w) => {
        document.getElementById("mount").style.width = w + "px"
        await new Promise(requestAnimationFrame)
        await new Promise(requestAnimationFrame)
      }, width)
      const shot = await page.screenshot()
      const leak = await page.evaluate(async (s) => {
        const bitmap = await createImageBitmap(
          new Blob([Uint8Array.from(atob(s), (c) => c.charCodeAt(0))], { type: "image/png" }),
        )
        const k = bitmap.width / 960
        const ctx = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d")
        ctx.drawImage(bitmap, 0, 0)
        const pixels = ctx.getImageData(188 * k, 108 * k, 2, 380 * k).data
        return Math.max(...pixels.map((c, i) => Math.abs(c - [16, 32, 53, 255][i % 4])))
      }, shot.toString("base64"))
      assert.ok(leak <= 1, "field color changed by " + leak + " at " + width + "px")
    }
  } finally {
    await session.close()
  }
})
