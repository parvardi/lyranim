import test from "node:test"
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { build } from "esbuild"
import * as L from "lyranim"
import { TheoremStage, ProblemStatement } from "lyranim/proof"
import { LYRANIM_CAPABILITIES as caps } from "lyranim/capabilities"
import { showcase } from "lyranim/showcase"
import theoremLesson from "../examples/theorem-stage.mjs"
import { auditTapes } from "../scripts/audit.mjs"
import { browserSession } from "../scripts/browser.mjs"

const stage = {
  badge: "LEMMA 1",
  title: "A difference of squares",
  givens: ["x,y\\in\\mathbb{R}", { text: "Choose the larger value first." }],
  definitions: [{ tex: "d=x-y" }],
  hypothesis: "x>y",
  goal: "{{x}}^2-y^2=({{x}}+y)d",
  qedSeal: { at: 5, label: "DONE" },
  reason: { title: "Factoring" },
  sourceSpan: { start: 1, end: 2 },
}
const tape = (items, duration = 2) => ({
  version: 1,
  title: "Test",
  duration,
  blocks: [{ id: "b", start: 0, height: 540, items }],
})
const cls = caps.studioTemplates.filter((t) => t.source)
const boards = cls.filter((t) => t.lang === "tape").map((t) => L.parseTape(t.source))
const proof = theoremLesson(L)
const python = (program, input) => {
  const r = spawnSync(process.env.PYTHON ?? "python3", ["-c", program], {
    env: { ...process.env, PYTHONPATH: "python" },
    input: JSON.stringify(input),
    encoding: "utf8",
    maxBuffer: 8_000_000,
  })
  assert.equal(r.status, 0, r.stderr)
  return JSON.parse(r.stdout)
}
const portable = (x) => JSON.parse(JSON.stringify(x))

test("TheoremStage • four structured setup rows, seal timing, source anchors and Python parity", () => {
  const p = TheoremStage(stage)
  assert.equal(ProblemStatement, TheoremStage)
  assert.deepEqual(
    portable(p),
    python(
      "import sys,json,lyranim as l\nprint(json.dumps(l.ProblemStatement(json.load(sys.stdin))))",
      stage,
    ),
  )
  const goal = p.find((q) => q.value === stage.goal)
  assert.deepEqual(goal.reason, stage.reason)
  assert.deepEqual(goal.sourceSpan, stage.sourceSpan)
  assert.deepEqual(L.add(goal.at, L.atTime(goal, 3.25).offset), [460, 44])
  assert.equal(L.atTime(p.at(-1), 4.99).draw, 0)
  assert.equal(L.atTime(p.at(-1), 5.5).draw, 1)
  for (const patch of [
    { badge: " " },
    { title: "X".repeat(37) },
    { givens: [] },
    { definitions: ["a", "b"] },
    { goal: null },
    { goal: { tex: "x", text: "x" } },
    { duration: 0 },
    { pinAt: -1 },
    { qedSeal: { at: 3.2 } },
  ])
    assert.throws(() => TheoremStage({ ...stage, ...patch }), RangeError)
  for (const scale of [0, -2, NaN, Infinity])
    assert.throws(() =>
      L.parseTape(
        tape([
          L.tex("x", [1, 2], {
            effects: [{ kind: "move", start: 1, duration: 1, to: [2, 3], scale }],
          }),
        ]),
      ),
    )
})

test("Poster • ranks clean visual peaks, escapes prose and rejects unsafe TeX without mutating tapes", () => {
  const t = tape([
    L.tex("\\sqrt[3]{\\frac{x^2}{2}}", [480, 270], {
      effects: [{ kind: "write", start: 0.5, duration: 0.5 }],
    }),
    L.path(
      [
        [395, 270],
        [565, 270],
      ],
      { effects: [{ kind: "create", start: 1.5, duration: 0.2 }] },
    ),
    L.text("</text><script>alert('!')</script>", [480, 450], {
      effects: [{ kind: "write", start: 0.2, duration: 0.5 }],
    }),
  ])
  t.title = "<a> & π"
  const before = structuredClone(t)
  const s = L.renderPosterSvg(t, { theme: "warm-monograph" })
  assert.deepEqual(t, before)
  assert.equal(s, L.renderPosterSvg(t, { theme: "warm-monograph" }))
  assert.match(s, /data-time="1(?:\.\d+)?" data-issues="0"/)
  assert.match(s, /&lt;a&gt; &amp; π/)
  assert.match(s, /√/)
  assert.match(s, /&lt;script&gt;/)
  assert.doesNotMatch(s, /<script|foreignObject|<image|href=|<style|NaN|Infinity/)
  assert.match(L.renderPosterSvg(t, { time: 2 }), /data-issues="[1-9]/)
  assert.match(L.renderPosterSvg(t, { time: 0.75 }), /overflow="hidden"/)
  assert.doesNotMatch(L.renderPosterSvg(t, { time: 0 }), /<text/)
  for (const opts of [
    { time: -0.1 },
    { time: 3 },
    { samples: 0 },
    { samples: 1.5 },
    { samples: 121 },
    { theme: "other" },
  ])
    assert.throws(() => L.renderPosterSvg(t, opts))
  assert.throws(() => L.renderPosterSvg(tape([L.tex("\\href{https://example.org}{x}")])))
  assert.equal(
    python(
      "import json,sys,lyranim as l\nprint(json.dumps(l.render_poster_svg(json.load(sys.stdin),cli=['node','scripts/cli.mjs'],theme='warm-monograph')))",
      t,
    ),
    s,
  )
})

test("Poster • a drawing tip does not outweigh the complete area or proof", () => {
  const area = L.fromTikz(cls.find((q) => q.id === "plots-band").source)
  const numberTheory = L.parseTape(cls.find((q) => q.id === "theorem").source)
  for (const theme of Object.keys(L.themes)) {
    const result = L.renderPosterSvg(area, { theme })
    assert.match(result, /fill-opacity="0\.18"/)
    assert.equal(result, L.renderPosterSvg(area, { theme, time: area.duration }))
    // The leading point still renders and participates in collisions on an explicit seek.
    assert.match(L.renderPosterSvg(area, { theme, time: 3.5 }), /<circle/)
    assert.match(L.renderPosterSvg(numberTheory, { theme }), /Q\.E\.D\./)
  }
  const bars = L.renderPosterSvg(tape([L.tex("\\overline{AB}+\\bar{x}+\\underline{x}")]))
  assert.doesNotMatch(bars, /[ˉ‾]/)
  assert.equal(bars.match(/<rect y=/g).length, 3)
})

test("Poster • 36 gallery studies, two themes, deterministic samples and stable complete proof", () => {
  for (const t of [proof, ...showcase]) {
    for (const theme of ["obsidian-cinema", "warm-monograph"]) {
      const svg = L.renderPosterSvg(t, { theme })
      assert.match(svg, /data-issues="0"/, t.title)
      const time = Number(svg.match(/data-time="([^"]+)"/)[1])
      assert.ok(time > 0 && time <= t.duration, t.title)
      assert.equal(svg, L.renderPosterSvg(t, { time, theme }))
      assert.ok(svg.includes(L.themes[theme].paper))
      if (t === proof) assert.match(svg, /Q\.E\.D\./)
    }
  }
})

test("Studio • unique names and signatures, constructive drawings match Python on both sides of each sweep", () => {
  const entries = [
    ...caps.primitives,
    ...caps.geometryModes,
    ...caps.proofWidgets,
    ...caps.scienceWidgets,
    ...caps.utilities,
    ...caps.tikzSupport.entries,
    ...caps.narrationFeatures,
  ]
  const titles = [
    ...caps.studioTemplates.map((t) => t.title),
    ...entries.flatMap((e) => [e.summary, ...Object.values(e.titles ?? {})]),
  ].map((x) => x.toLowerCase())
  assert.equal(new Set(titles).size, titles.length)
  const models = boards
    .map((t) => t.blocks[0].items[0].model)
    .filter((m) => ["olympiad", "inequality", "lattice"].includes(m?.type))
  assert.equal(models.length, 8)
  const times = [0, 0.5, 2, 4, 6]
  const values = python(
    "import json,sys\nfrom lyranim.models import constructive_frame\nms,ts=json.load(sys.stdin)\nprint(json.dumps([[constructive_frame(m,t) for t in ts] for m in ms]))",
    [models, times],
  )
  function compare(x, y) {
    if (typeof x === "number") {
      assert.ok(Math.abs(x - y) <= 1e-10, [x, y])
      return
    }
    if (!x || typeof x !== "object") {
      assert.equal(x, y)
      return
    }
    assert.deepEqual(Object.keys(x).sort(), Object.keys(y).sort())
    for (const k of Object.keys(x)) compare(x[k], y[k])
  }
  models.forEach((m, i) =>
    times.forEach((t, j) => compare(portable(L.expandModel(m, t, L.state())), values[i][j])),
  )
  for (const spec of [
    { type: "lattice", modulus: 1 },
    {
      type: "inequality",
      samples: [
        [0, 1, 0],
        [2, 3, 4],
      ],
    },
    {
      type: "inequality",
      samples: [
        [0, 1, 2],
        [0, 1, 2],
      ],
    },
    { type: "olympiad", construction: "euler", handle: "A" },
  ]) {
    assert.throws(() =>
      L.parseTape(
        tape([
          L.model({ ...spec, center: [480, 270], scale: 120, timing: { start: 0, duration: 2 } }),
        ]),
      ),
    )
  }
})

test("Poster • no Node globals or DOM needed inside a real web worker", async (t) => {
  const { page, close } = await browserSession()
  t.after(close)
  const { outputFiles } = await build({
    stdin: {
      contents:
        'import {renderPosterSvg} from "lyranim";self.onmessage=e=>self.postMessage(renderPosterSvg(e.data))',
      resolveDir: process.cwd(),
    },
    platform: "browser",
    format: "esm",
    bundle: true,
    write: false,
  })
  const svg = await page.evaluate(
    ([code, tape]) =>
      new Promise((resolve, reject) => {
        const url = URL.createObjectURL(new Blob([code], { type: "text/javascript" }))
        const worker = new Worker(url, { type: "module" })
        worker.onmessage = (e) => {
          resolve(e.data)
          worker.terminate()
          URL.revokeObjectURL(url)
        }
        worker.onerror = (e) => reject(Error(e.message))
        worker.postMessage(tape)
      }),
    [outputFiles[0].text, proof],
  )
  assert.equal(svg, L.renderPosterSvg(proof))
})

test("Proof • one selectable goal through the flight, reverse seeks, duplicate terms and changing path count", async (t) => {
  const { page, close } = await browserSession()
  t.after(close)
  const paths = [
    L.path([
      [10, 505],
      [50, 505],
    ]),
  ]
  const lesson = tape(
    [
      {
        kind: "redraw",
        range: [0, 1],
        timing: { start: 0, duration: 4 },
        frames: [
          paths,
          [
            ...paths,
            L.path([
              [60, 505],
              [90, 505],
            ]),
          ],
        ],
      },
      ...TheoremStage(stage),
    ],
    6,
  )
  const result = await page.evaluate(async (tape) => {
    await load(tape)
    const goal = [...p.root.querySelectorAll("[data-latex]")].find((e) =>
      e.dataset.latex.includes("y^2"),
    )
    const terms = goal.querySelectorAll(".katex-html .mord.mathnormal")
    const range = document.createRange()
    range.selectNodeContents(terms[0])
    getSelection().removeAllRanges()
    getSelection().addRange(range)
    return [0, 2.9, 4, 6, 2.9, 0].map((time) => {
      p.seek(time)
      const r = p.audit()
      const { width, y } = goal.getBoundingClientRect()
      return {
        width,
        y,
        live: goal.isConnected,
        text: getSelection().toString(),
        problems: [...r.overlaps, ...r.clipped, ...r.broken],
      }
    })
  }, lesson)
  for (const q of result) {
    assert.ok(q.live)
    assert.equal(q.text, "x")
    assert.deepEqual(q.problems, [])
  }
  assert.deepEqual(result[0], result.at(-1))
  assert.deepEqual(result[1], result.at(-2))
  assert.ok(result[0].width > result[1].width && result[1].width > result[2].width)
  assert.ok(result[2].y < 90)
})

test("Studio • every added template loads from its own source and survives all phone slider stops", async (t) => {
  const session = await browserSession()
  t.after(session.close)
  const scenes = cls.map((q) => (q.lang === "tape" ? L.parseTape(q.source) : L.fromTikz(q.source)))
  const report = await auditTapes(session, [proof, ...scenes], { both: true, allSliders: true })
  assert.equal(report.failed + report.browserErrors, 0, JSON.stringify(report.findings.slice(0, 2)))
  assert.equal(report.phoneChecks[320], report.phoneChecks[390])
  assert.ok(report.phoneChecks[320] > 1000)
  for (const construction of ["cyclic", "convex"]) {
    const scene = boards.find((b) => b.blocks[0].id === construction)
    const { page } = session
    await page.evaluate((t) => load(t), scene)
    const box = await page.locator("[data-drag='A']").boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(345, 125)
    const pos = await page.evaluate(() => p.state.points.A)
    assert.ok(pos)
    if (construction === "cyclic") assert.ok(Math.abs(L.dist(pos, [306, 280]) - 171) < 1e-9)
    else {
      assert.deepEqual(pos, [345, 125])
      await page.mouse.move(305, 430)
      assert.deepEqual(await page.evaluate(() => p.state.points.A), pos)
    }
    await page.mouse.up()
    assert.deepEqual(await page.evaluate(() => p.audit().overlaps), [])
  }
})

test("Audit • detects unreadable transients, density, no-op spans and a collision only at an interior slider stop", async (t) => {
  const session = await browserSession()
  t.after(session.close)
  const flash = (d) =>
    L.tex("x", [120, 115], { effects: [{ kind: "indicate", start: 0.2, duration: d }] })
  const stale = tape(
    [
      L.tex("z", [120, 200], {
        effects: [{ kind: "move", start: 0, duration: 3, to: [120, 200] }],
      }),
    ],
    2.501,
  )
  const blink = tape([
    flash(0.349),
    L.tex("a", [435, 270], {
      effects: [
        { kind: "write", start: 1, duration: 0.13 },
        { kind: "fade", start: 1.2, duration: 0.1 },
      ],
    }),
  ])
  const dense = tape(
    L.seq(42, (i) => L.tex("a", [75 + (i % 7) * 120, 48 + Math.floor(i / 7) * 82], { size: 18 })),
  )
  const swept = tape([
    L.tex("x", [300, 270]),
    {
      kind: "redraw",
      range: [0, 1],
      slider: "v",
      timing: { start: 0, duration: 0 },
      frames: [[L.dotAt([100, 270])], [L.dotAt([900, 270])]],
    },
  ])
  swept.sliders = [{ name: "v", min: 0, max: 1, step: 0.25, value: 0 }]
  const old = console.error
  let r
  try {
    const log = []
    console.error = (...line) => log.push(line)
    r = await auditTapes(session, [stale, blink, dense, swept])
    assert.equal(log.length, 4)
  } finally {
    console.error = old
  }
  assert.equal(r.failed, 4)
  assert.equal(r["pacing-dead-air"], 1)
  assert.equal(r["micro-flash"], 2)
  assert.ok(r["cognitive-density"] > 0)
  assert.equal(r["phone-320-legibility"], 2)
  assert.deepEqual(
    r.findings.filter((x) => x.rule === "phone-320-legibility").map((x) => [x.width, ...x.slider]),
    [
      [320, "v", 0.25],
      [390, "v", 0.25],
    ],
  )
  const held = tape(
    [
      L.tex("x", [180, 200], { effects: [{ kind: "write", start: 0, duration: 0.1 }] }),
      flash(0.35),
    ],
    4.9,
  )
  held.timeline = [{ id: "read", time: 2.45 }]
  const controls = await auditTapes(session, [held, tape([L.tex("a")], 2.5)])
  assert.equal(controls.failed + controls.browserErrors, 0)
  assert.equal(session.page.viewportSize().width, 960)
})

test("TheoremStage • focused cinema cameras leave header position, scale and selection stable", async (t) => {
  const { page, close } = await browserSession()
  t.after(close)
  const s = tape(
    [
      ...TheoremStage(stage),
      L.tex("d>0", [480, 320], { effects: [{ kind: "write", start: 3.3, duration: 0.45 }] }),
    ],
    6,
  )
  s.blocks[0].focus = [{ center: [480, 305], start: 3.5, duration: 1, zoom: 1.4 }]
  const frames = await page.evaluate(async (s) => {
    await load(s)
    const goal = [...p.root.querySelectorAll("[data-latex]")].find((e) =>
      e.dataset.latex.includes("y^2"),
    )
    return [3.3, 4, 5, 3.3].map((t) => {
      p.seek(t)
      const a = p.audit(),
        b = goal.getBoundingClientRect()
      return [b.x, b.y, b.width, goal.isConnected, a.clipped.length + a.overlaps.length]
    })
  }, s)
  for (const [x, y, w, live, n] of frames) {
    assert.ok(live)
    assert.equal(n, 0)
    assert.ok(
      Math.abs(x - frames[0][0]) < 0.05 &&
        Math.abs(y - frames[0][1]) < 0.05 &&
        Math.abs(w - frames[0][2]) < 0.05,
    )
  }
  assert.match(L.renderPosterSvg(s, { time: 5 }), /data-issues="0"/)
  assert.match(L.renderPosterSvg(proof, { time: 0 }), /ℝ/)
})

test("Python audit adapter • preserves failing measurements and CLI options", () => {
  const input = tape([L.tex("x")], 3)
  const report = python(
    "import json,sys,lyranim as l\nprint(json.dumps(l.audit(json.load(sys.stdin),cli=['node','scripts/cli.mjs'],both_themes=True,fps=8,all_sliders=True)))",
    input,
  )
  assert.equal(report.themes, 2)
  assert.equal(report.failed, 2)
  assert.equal(report["pacing-dead-air"], 2)
})
