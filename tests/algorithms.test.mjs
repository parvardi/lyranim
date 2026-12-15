import test from "node:test"
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import * as L from "lyranim"
import { solveConfiguration, cvdContrast } from "lyranim/layout"
import { DPTable, TreeStepDiff, diffTree } from "lyranim/discrete"
import { Locus, InvariantMeter } from "lyranim/models"
import { LYRANIM_CAPABILITIES as caps } from "lyranim/capabilities"
import { browserSession } from "../scripts/browser.mjs"
import { auditTapes } from "../scripts/audit.mjs"

const python = (expression, data) => {
  const p = spawnSync(
    process.env.PYTHON ?? "python3",
    [
      "-c",
      `import sys,json,lyranim as l
from lyranim.export import _redraw_frame
d=json.load(sys.stdin)
print(json.dumps(` +
        expression +
        `,allow_nan=False))`,
    ],
    {
      encoding: "utf8",
      input: JSON.stringify(data),
      env: { ...process.env, PYTHONPATH: "python" },
      maxBuffer: 8_000_000,
    },
  )
  assert.equal(p.status, 0, p.stderr)
  return JSON.parse(p.stdout)
}
function near(a, b) {
  if (typeof a === "number") {
    assert.ok(Number.isFinite(b) && Math.abs(a - b) < 1e-10, `` + a + " differs from " + b)
  } else if (a && typeof a === "object") {
    assert.deepEqual(Object.keys(a).sort(), Object.keys(b).sort())
    for (const k in a) near(a[k], b[k])
  } else assert.equal(a, b)
}
function tape(items, duration = 2, theme = "obsidian-cinema") {
  return {
    version: 1,
    title: "Test",
    duration,
    theme,
    blocks: [{ id: "board", height: 540, start: 0, items }],
  }
}
const median = () => {
  const vertices = [
    [237, 91],
    [96, 420],
    [520, 364],
  ]
  const anchors = [
    ...vertices,
    ...vertices.map((_, i) => L.mix(vertices[(i + 1) % 3], vertices[(i + 2) % 3], 0.5)),
    [853 / 3, 875 / 3],
  ]
  return {
    labels: anchors.map((anchor) => ({ anchor, w: 19, h: 23 })),
    ink: [
      ...L.barriers(vertices, 3, true),
      ...vertices.map((a, i) => ({ a, b: anchors[3 + i], radius: 1.5 })),
    ],
    fixed: [{ x: 565, y: 84, w: 365, h: 360 }],
  }
}
test("Configuration • a deterministic similarity fits seven measured labels at phone scale", () => {
  const input = median(),
    original = structuredClone(input)
  const fit = solveConfiguration(input)
  assert.deepEqual(solveConfiguration(input), fit)
  assert.deepEqual(input, original)
  assert.deepEqual(fit.violations, [])
  assert.deepEqual(L.collisions(fit.boxes, fit.ink), { overlaps: [], clipped: [] })
  for (const [i, b] of fit.boxes.entries()) {
    assert.ok((b.h * 320) / 960 >= 12)
    assert.ok(!L.overlaps(b, input.fixed[0]))
    assert.ok(
      Math.abs(
        L.dist(fit.anchors[0], fit.anchors[i]) -
          fit.scale * L.dist(input.labels[0].anchor, input.labels[i].anchor),
      ) < 1e-10,
    )
  }
  near(fit, python("l.solve_configuration(d)", input))
  const opts = { center: [405, 257], angles: [-0.37], scales: [0.87], viewport: 390 }
  const warm = solveConfiguration(input, opts)
  near(warm, python("l.solve_configuration(d[0],**d[1])", [input, opts]))
  assert.equal(warm.angle, -0.37)
  assert.ok(warm.boxes.every((b) => (b.h * 390) / 960 >= 12 - 1e-10))
})
test("Configuration • fixed labels, obstacles, infeasibility, budgets and invalid dimensions", () => {
  const single = { anchor: [480, 270], w: 38, h: 36, preserve: true }
  const fit = solveConfiguration({ labels: [single] })
  assert.deepEqual(fit.boxes, [{ x: 461, y: 252, w: 38, h: 36 }])
  const fixed = [{ x: 0, y: 0, w: 960, h: 540 }]
  const impossible = {
    labels: [{ ...single, preserve: false }],
    fixed,
    ink: [{ a: [-100, 270], b: [1300, 270], radius: 1 }],
  }
  const opts = { angles: [0], scales: [1] }
  const issue = solveConfiguration(impossible, opts)
  assert.deepEqual(issue.violations, ["clip 0", "obstacle 0", "obstacle 1", "label 0"])
  near(issue, python("l.solve_configuration(d,angles=[0],scales=[1])", impossible))
  const corner = { labels: [{ anchor: [-10, -20], w: 20, h: 20 }] }
  assert.ok(solveConfiguration(corner).violations.length)
  assert.deepEqual(solveConfiguration(corner, { center: [480, 270] }).violations, [])
  for (const frame of [
    { labels: [] },
    { labels: Array(129).fill(single) },
    { labels: Array(120).fill(single) },
    { labels: [{ ...single, gap: -4 }] },
    { labels: [{ ...single, h: 0 }] },
    { labels: [{ ...single, anchor: [33] }] },
    { labels: [{ ...single, normal: [1, 0, 2] }] },
    { ...impossible, ink: [{ a: [1, 2], b: [3, 4], radius: -1 }] },
  ])
    assert.throws(() => solveConfiguration(frame), RangeError)
  for (const opt of [
    { angles: [] },
    { angles: [Infinity] },
    { scales: [0] },
    { viewport: -1 },
    { minHeight: NaN },
  ])
    assert.throws(() => solveConfiguration(corner, opt), RangeError)
})
const points = [
  [-1, 0],
  [0, 1],
  [1, 0],
]
const meter = { target: 1, tolerance: 0.1 }
test("Locus • trace, normalized slider, sampled scalar, reverse seek and portable JSON", () => {
  for (const m of [undefined, meter, { ...meter, values: [0, 2, 1], at: [400, 465] }]) {
    const options = { points, meter: m, label: "P" }
    const t = Locus(options),
      spec = t.blocks[0].items[0].model
    assert.deepEqual(t, python("l.Locus(**d)", options))
    const times = [0, 1.5, 3, 4.5, 6, 1.5, 0]
    const views = times.map((time) => L.expandModel(spec, time, L.state()))
    assert.deepEqual(
      views,
      python("[l.models.constructive_frame(d[0],t) for t in d[1]]", [spec, times]),
    )
    assert.deepEqual(views[0], views.at(-1))
    assert.deepEqual(views[1], views.at(-2))
    assert.deepEqual(views[1].find((p) => p.kind === "dot").at, [405, 165])
    assert.deepEqual(views[1].find((p) => p.color === "cyan").points, [
      [330, 240],
      [405, 165],
    ])
    assert.ok(!views[0].some((p) => p.color === "cyan"))
    assert.equal(views[4].find((p) => p.color === "cyan").points.length, 3)
    const state = L.state()
    state.params.u = 0.25
    assert.deepEqual(L.expandModel(spec, 5.4, state), views[1])
    if (m) assert.equal(views[1].at(-1).color, m.values ? "emerald" : "coral")
    assert.doesNotMatch(L.renderPosterSvg(t), /NaN|Infinity|<script/)
  }
  const samples = [
    [1.00001, 1, 0],
    [1.00001, 1, 0.1],
    [0.03125, 0, 1e-9],
    [-0, 0, 0.125],
    [1e23, 1e23, 0],
  ]
  const readouts = samples.map(([v, target, tolerance]) => InvariantMeter(v, { target, tolerance }))
  assert.deepEqual(
    readouts,
    python("[l.InvariantMeter(v,target=t,tolerance=r) for v,t,r in d]", samples),
  )
  assert.match(readouts[0].value, /^1\.0000.*>0$/)
  assert.match(readouts[1].value, /\\le /)
  assert.match(readouts[2].value, /^0\.0313.*10\^\{-9\}/)
})
test("Locus • invalid chains, meter values and slider references fail before playback", () => {
  for (const patch of [
    { points: [[1, 2]] },
    { points: Array(4097).fill([0, 1]) },
    {
      points: [
        [1, 2],
        [2, NaN],
      ],
    },
    { label: "" },
    { scale: 0 },
    { meter: {} },
    { meter: { ...meter, tolerance: -0.001 } },
    { meter: { ...meter, at: [100] } },
    { meter: { ...meter, values: [1, 2] } },
    { meter: { ...meter, values: [1, 2, NaN] } },
  ])
    assert.throws(() => Locus({ points, ...patch }))
  const t = Locus({ points })
  t.sliders[0].min = -1
  assert.throws(() => L.parseTape(t), /unit slider/)
  assert.throws(() => InvariantMeter(1, { target: 1, tolerance: -1 }))
  assert.throws(() => InvariantMeter(1, { target: 1, at: [1] }))
})
const tables = [
  [
    [0, null],
    [1, "x"],
  ],
  [
    [0, 2],
    [1, "x"],
  ],
  [
    [0, 3],
    [null, "x"],
  ],
]
test("DPTable • changed and erased cells, step boundaries, reverse seeking and slider override", () => {
  const opts = { start: 0.5, interval: 1.25, slider: "step" }
  const item = DPTable(tables, opts)
  assert.deepEqual(item, python("l.DPTable(d[0],**d[1])", [tables, opts]))
  assert.deepEqual(
    item.frames.map((f) => f.filter((p) => p.closed).length),
    [0, 1, 2],
  )
  const times = [0, 0.5, 1.7499, 1.75, 2.9999, 3, 4.2499, 4.25, 8, 1.76]
  const views = times.map((time) => L.redrawFrame(item, time, {}))
  assert.deepEqual(
    views,
    [0, 0, 0, 1, 1, 2, 2, 2, 2, 1].map((i) => item.frames[i]),
  )
  assert.deepEqual(views, python("[_redraw_frame(d[0],t) for t in d[1]]", [item, times]))
  for (const step of [2, 0, 1]) assert.equal(L.redrawFrame(item, 4.2, { step }), item.frames[step])
  assert.deepEqual(
    DPTable([[[1e-7, 1e-6, 1e16, 1e22]]]),
    python("l.DPTable(d)", [[[1e-7, 1e-6, 1e16, 1e22]]]),
  )
  for (const invalid of [
    [],
    [[]],
    [[[]]],
    [[[1], [2, 3]]],
    [[[true]]],
    [[[NaN]]],
    [[[1]], [[1], [1]]],
  ])
    assert.throws(() => DPTable(invalid))
  for (const invalid of [
    { interval: 0 },
    { start: -0.1 },
    { cell: [12, 65] },
    { slider: "bad slider" },
  ])
    assert.throws(() => DPTable(tables, invalid))
  assert.throws(() => L.parseTape(tape([{ ...item, discrete: 1 }])))
})
const root = { id: "a", at: [280, 140] },
  leaf = { id: "b", at: [390, 330], parent: "a" }
test("TreeStepDiff • moves, reparenting, deletions and changed labels are distinct edits", () => {
  const old = [root, leaf, { id: "d", at: [200, 330], parent: "a" }],
    next = [
      { id: "b", at: [460, 140] },
      { ...root, at: [280, 330], label: "A", parent: "b" },
      { id: "c", at: [640, 330], parent: "b" },
    ]
  const ops = diffTree(old, next)
  assert.deepEqual(ops, {
    added: ["c"],
    removed: ["d"],
    moved: ["b", "a"],
    updated: ["a"],
    reparented: ["b", "a"],
  })
  assert.deepEqual(ops, python("l.diff_tree(*d)", [old, next]))
  const trees = [[], [root, leaf], [root], old, next]
  const track = TreeStepDiff(trees)
  near(track, python("l.TreeStepDiff(d)", trees))
  assert.deepEqual(
    track.frames.map((v) => v.filter((p) => p.closed).length),
    [0, 4, 2, 5, 6],
  )
  assert.ok(track.frames[2].find((p) => p.closed).color === "amber")
  for (const bad of [
    [root, root],
    [leaf],
    [root, { ...leaf, parent: "missing" }],
    [root, { ...leaf, parent: "b" }],
    [root, { ...leaf, parent: "d" }, { id: "d", at: [500, 400], parent: "b" }],
    [root, { id: "x", at: [360, 250] }],
  ])
    assert.throws(() => diffTree([], bad))
  assert.throws(() => TreeStepDiff([[root, { ...leaf, at: root.at }]]))
})
test("CVD contrast • linear sRGB, clamping, symmetric ratios and SDK agreement", () => {
  const pairs = [
    ["#ff0000", "#000000"],
    ["#DC0033", "#ffffff"],
    ["#0013fe", "#af1337"],
    ["#Da1575", "#Da1575"],
  ]
  const ratios = pairs.map(([a, b]) => cvdContrast(a, b))
  near(ratios, python("[l.cvd_contrast(*v) for v in d]", pairs))
  near(ratios[0], { deuteranopia: 6.568188984, protanopia: 3.285370984 })
  assert.deepEqual(ratios.at(-1), { deuteranopia: 1, protanopia: 1 })
  assert.deepEqual(ratios[1], cvdContrast(...pairs[1].reverse()))
  assert.throws(() => cvdContrast("red", "#000000"))
  const names = caps.studioTemplates.filter((q) =>
    ["locus", "dp", "tree-steps", "fit-labels"].includes(q.id),
  )
  assert.equal(names.length, 4)
  assert.deepEqual(
    names.map((t) => L.parseTape(t.source)),
    python(
      "[l.validate_tape(t) for t in d]",
      names.map((t) => JSON.parse(t.source)),
    ),
  )
  assert.ok(caps.linterRules.some((q) => q.id === "cvd-contrast" && q.severity === "error"))
})

test("Inline locus • normalized pointer projection at three widths, including off-curve drags", async (t) => {
  const { page, close, errors } = await browserSession()
  t.after(close)
  page.setDefaultTimeout(4500)
  for (const width of [320, 390, 960]) {
    await page.setViewportSize({ width, height: 620 })
    const init = await page.evaluate(
      async ({ width, points, meter }) => {
        L.defineLyranim()
        const mount = document.querySelector("#mount")
        mount.style.width = width + "px"
        const el = document.createElement("lyranim-player")
        el.setAttribute("controls", "false")
        const trace = document.createElement("locus")
        trace.textContent = JSON.stringify({ points, label: "P", meter, title: "Trace" })
        el.append(trace)
        mount.replaceChildren(el)
        const p = (window.p = await el.ready)
        await document.fonts.ready
        const result = await at(0)
        return [p.tape.title, trace.hidden, result.clipped, result.overlaps, result.cvdContrast]
      },
      { width, points, meter },
    )
    assert.deepEqual(init, ["Trace", true, [], [], []])
    const dot = page.locator('[data-drag="u"]')
    const pos = async () => {
      const b = await dot.boundingBox()
      return [b.x + b.width / 2, b.y + b.height / 2]
    }
    const origin = await pos()
    await page.evaluate(() => at(1))
    const end = await pos()
    await page.evaluate(() => at(0))
    assert.deepEqual(await pos(), origin)
    const scale = (end[0] - origin[0]) / 300
    assert.ok(Math.abs(scale - width / 960) < 0.01)
    await page.mouse.move(...origin)
    await page.mouse.down()
    // Along the normal to the first segment, then beyond the last endpoint.
    for (const [dx, dy, u] of [
      [100, -50, 0.25],
      [150, -180, 0.5],
      [242, -58, 0.805],
      [350, 5, 1],
      [0, 0, 0],
    ]) {
      await page.mouse.move(origin[0] + dx * scale, origin[1] + dy * scale)
      const [actual, issues] = await page.evaluate(() => [p.state.params.u, p.audit().overlaps])
      assert.ok(Math.abs(actual - u) < 0.012, [width, u, actual].join(", "))
      const [x, y] = await pos()
      assert.ok(Math.abs(x - origin[0] - 300 * scale * actual) < 1)
      assert.ok(Math.abs(y - origin[1] + 300 * scale * Math.min(actual, 1 - actual)) < 1)
      assert.deepEqual(issues, [])
    }
    await page.mouse.up()
    await page.evaluate(() => p.setSlider("u", 0.5))
    assert.ok(Math.abs((await pos())[1] - origin[1] + 150 * scale) < 1)
  }
  assert.deepEqual(errors, [])
})
test("Browser audit • isolated CVD failures on prose, KaTeX spans and composited fills", async (t) => {
  const session = await browserSession()
  t.after(session.close)
  const { page } = session
  const examples = [
    tape([L.text("Red", [480, 270], { size: 18, color: "#ff0000" })]),
    tape([L.tex("\\textcolor{#dc0033}{x}", [480, 270], { size: 19 })], 2, "warm-monograph"),
    tape(
      [
        L.path(
          [
            [250, 150],
            [700, 150],
            [700, 390],
            [250, 390],
          ],
          { fill: "#000000", fillOpacity: 1, closed: true },
        ),
        L.tex("z", [480, 270], { size: 19, color: "#ff0000" }),
      ],
      2,
      "warm-monograph",
    ),
  ]
  const normal = await page.evaluate(async (demos) => {
    const reports = []
    for (const demo of demos) {
      await load(demo)
      reports.push(await at(0.5))
    }
    return reports
  }, examples)
  for (const [i, r] of normal.entries()) {
    assert.deepEqual(r.broken, [])
    assert.deepEqual(r.contrast, [])
    assert.ok(r.minContrast >= 4.5)
    assert.ok(r.cvdContrast.length, r.minContrast + " / " + i)
    assert.ok(
      r.cvdContrast.every(
        (f) =>
          f.vision === (i === 1 ? "deuteranopia" : "protanopia") &&
          f.limit === 4.5 &&
          f.ratio === r.minCvdContrast[f.vision],
      ),
    )
  }
  const log = [],
    old = console.error
  const tooFast = tape([DPTable(tables, { interval: 0.25 })], 0.75)
  let report
  try {
    console.error = (...args) => log.push(args)
    report = await auditTapes(session, [...examples, tooFast])
  } finally {
    console.error = old
  }
  assert.equal(report.failed, 4)
  assert.equal(log.length, 4)
  assert.equal(report.contrast, 0)
  assert.equal(report["micro-flash"], 3)
  const findings = report.findings.filter((f) => f.rule === "cvd-contrast")
  assert.equal(report["cvd-contrast"], findings.length)
  assert.deepEqual([...new Set(findings.map((f) => f.width))].sort(), [320, 390, 960])
  assert.ok(findings.every((f) => f.ratio < f.limit && f.time >= 0 && f.time <= 2))
  assert.ok(report.minCvdContrast.protanopia < 3.1)
  assert.ok(report.minCvdContrast.deuteranopia < 4)
  const pass = await auditTapes(session, [
    tape([DPTable(tables, { interval: 0.35 })], 1.05),
    tape([L.text("Large", [480, 270], { size: 24, color: "#ff0000" })]),
  ])
  assert.equal(pass.failed + pass.browserErrors, 0)
})

test("Snapshots • compact JSON expands without mutation, preserves metadata and rejects ambiguous sources", () => {
  const compact = {
    kind: "redraw",
    id: "samples",
    sourceSpan: { start: 2, end: 93 },
    steps: { tables, interval: 0.6 },
  }
  const t = tape([compact])
  const before = structuredClone(t)
  const prepared = L.parseTape(t)
  assert.deepEqual(t, before)
  const { steps, ...info } = compact
  assert.deepEqual(prepared.blocks[0].items[0], { ...info, ...DPTable(tables, { interval: 0.6 }) })
  assert.deepEqual(prepared, python("l.validate_tape(d)", t))
  assert.deepEqual(L.parseTape(prepared), prepared)
  for (const raw of [
    { steps: {} },
    { steps: { tables, trees: [[root]] } },
    { steps: { tables }, frames: [] },
    { steps: { trees: [[root, root]] } },
    { steps: { tables, slider: 1 } },
    { steps: { tables, interval: "1" } },
  ]) {
    const input = tape([{ ...compact, ...raw }])
    assert.throws(() => L.parseTape(input))
    assert.equal(python("l.is_valid_tape(d)", input), false)
  }
  const track = DPTable(tables, { slider: "s" })
  for (const u of [0.49, 0.5, 1.4, 1.5])
    assert.deepEqual(L.redrawFrame(track, 0, { s: u }), track.frames[Math.round(u)])
})
test("Snapshots • playback shows the current step in the slider throughout each hold", async (t) => {
  const session = await browserSession()
  t.after(session.close)
  const times = [0, 0.94, 1, 1.96, 2, 5, 5.99, 6, 7, 1.87, 0]
  const json = caps.studioTemplates.find((t) => t.id === "dp").source
  const samples = await session.page.evaluate(
    async ([raw, times]) => {
      await load(JSON.parse(raw), { controls: true })
      const range = p.root.querySelector('input[aria-label="step"]')
      return times.map((seconds) => {
        p.seek(seconds)
        return +range.value
      })
    },
    [json, times],
  )
  assert.deepEqual(
    samples,
    times.map((t) => Math.min(6, Math.floor(t))),
  )
  assert.deepEqual(session.errors, [])
})
