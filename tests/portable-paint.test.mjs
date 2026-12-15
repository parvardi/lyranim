import { test, before, after } from "node:test"
import assert from "node:assert/strict"
import { browserSession } from "../scripts/browser.mjs"
import { fromLyranV6, portableTikz, themes, contrast, cvdContrast, toTikzTex } from "lyranim"

function chapter(color, literal = false) {
  const token = literal ? color : "series"
  return {
    version: 6,
    viewport: { width: 960 },
    durationMs: 3000,
    chapterId: "graph",
    title: "Two points",
    source: "https://example.com/graph",
    continuity: { macros: {}, colors: { series: color } },
    blocks: [
      {
        id: "ab",
        title: "Join A and B",
        kind: "diagram",
        height: 540,
        diagramHeight: 350,
        tikz:
          "\\draw[" +
          token +
          "] (170,180)--(700,180);\\fill[" +
          token +
          "] (170,180) circle (7);\\node[text=" +
          token +
          "] at (170,105) {$A$};",
      },
    ],
    timeline: [{ blockId: "ab", action: "reveal_block", tStartMs: 0, tEndMs: 3000 }],
    strokes: [],
  }
}
const dark = "obsidian-cinema",
  light = "warm-monograph"
const cases = [
  ["#ffb740", "#ffb740", "#8b6831"],
  ["#104364", "#65869d", "#104364"],
  ["#fffffe", "#fffffe", "#6e6f75"],
  ["#48cdc2", "#48cdc2", "#307372"],
  ["#00ffff", "#00ffff", "#0e6f75"],
  ["#008000", "#2e962f", "#017a02"],
]
for (const [color, onDark, onLight] of cases)
  test(
    "v6 • continuity ink " + color + " is legible in a printed frame and preserves the tape",
    () => {
      const raw = chapter(color)
      const bytes = JSON.stringify(raw)
      const tape = fromLyranV6(raw)
      Object.freeze(raw.continuity.colors)
      for (const [theme, expected] of [
        [dark, onDark],
        [light, onLight],
        [dark, onDark],
      ]) {
        assert.ok(contrast(expected, themes[theme].paper) >= 4.5)
        for (const ratio of Object.values(cvdContrast(expected, themes[theme].paper)))
          assert.ok(ratio >= 4.5)
        const doc = toTikzTex(tape, 2000, { theme }).toLowerCase()
        assert.ok(doc.includes("{" + expected.slice(1) + "}"), theme + " uses " + expected)
        if (color !== expected) assert.ok(!doc.includes("{" + color.slice(1) + "}"))
      }
      const direct = portableTikz(raw.blocks[0].tikz, 0, 0, {}, raw.continuity.colors)
      assert.deepEqual(
        direct.map((x) => x.color),
        [color, color, color],
      )
      assert.equal(JSON.stringify(raw), bytes)
      assert.deepEqual(tape.metadata.continuity, raw.continuity)
    },
  )

let session
before(async () => {
  session = await browserSession()
})
after(async () => {
  await session?.close()
  assert.deepEqual(session?.errors, [])
})
test("v6 • changing theme updates the live stroke, fill and label together with the measured export", async () => {
  const rows = await session.page.evaluate(async (raw) => {
    await load(raw, { mode: "classroom", theme: "obsidian-cinema" })
    const samples = []
    for (const theme of ["obsidian-cinema", "warm-monograph", "obsidian-cinema"]) {
      p.setTheme(theme)
      const a = await at(0.75)
      const ink = (el) =>
        "#" +
        getComputedStyle(el)
          .color.match(/\d+/g)
          .map((v) => (+v).toString(16).padStart(2, "0"))
          .join("")
      const code = await L.toTikzTexMeasured(p.tape, 2250, { theme })
      samples.push({
        issues: [...a.broken, ...a.overlaps, ...a.clipped, ...a.contrast, ...a.cvdContrast],
        label: ink(p.root.querySelector(".ly-type .katex")),
        paths: [...p.root.querySelectorAll(".ly-frame svg path")].map((el) => [
          el.getAttribute("stroke"),
          el.getAttribute("fill"),
        ]),
        code: code.toLowerCase(),
        saved: p.tape.metadata.continuity.colors.series,
      })
    }
    return samples
  }, chapter("#ffb740"))
  for (const [i, r] of rows.entries()) {
    const expected = i === 1 ? "#8b6831" : "#ffb740"
    assert.deepEqual(r.issues, [])
    assert.equal(r.label, expected)
    assert.ok(r.paths.some(([a]) => a === expected))
    assert.ok(r.paths.some(([, b]) => b === expected))
    assert.ok(r.code.includes("{" + expected.slice(1) + "}"))
    assert.equal(r.saved, "#ffb740")
  }
  assert.deepEqual(rows[0], rows[2])
})
test("v6 • adapt only named swatches when simulated contrast alone fails", async () => {
  const color = "#2073ae"
  const { paper } = themes[light]
  assert.ok(contrast(color, paper) > 4.5)
  assert.ok(cvdContrast(color, paper).protanopia < 4.5)
  for (const literal of [false, true]) {
    const report = await session.page.evaluate(
      async (raw) => {
        await load(raw, { mode: "classroom", theme: "warm-monograph" })
        return at(0.75)
      },
      chapter(color, literal),
    )
    assert.deepEqual(report.contrast, [])
    assert.deepEqual(
      report.cvdContrast.map((c) => c.vision),
      literal ? ["protanopia"] : [],
    )
    if (!literal) assert.ok(report.minCvdContrast.protanopia >= 4.5)
  }
})
test("v6 • explicit low-contrast literals stay exact and the audit still flags them", async () => {
  const raw = chapter("#ffb740", true)
  const issues = await session.page.evaluate(async (raw) => {
    await load(raw, { mode: "classroom", theme: "warm-monograph" })
    return (await at(0.75)).contrast
  }, raw)
  assert.ok(issues.includes("A"))
  assert.match(toTikzTex(fromLyranV6(raw), 2000, { theme: light }), /ffb740/i)
})
