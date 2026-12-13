import { test } from "node:test"
import assert from "node:assert/strict"
import * as L from "lyranim"
import { browserSession } from "../scripts/browser.mjs"

const source =
  "example (a b : ℝ) : a ^ 2 + b ^ 2 ≥ 2 * a * b := by\r\n  have h := sq_nonneg (a - b)\r\n  nlinarith"
const note = {
  title: "Square",
  body: "Every real square is nonnegative.",
  tex: "0\\le(a-b)^2",
  lines: { start: 2, end: 2 },
}
const states = [
  {
    at: 0,
    goal: "2ab\\le a^2+b^2",
    tactic: "intro",
    hypotheses: ["a,b:\\mathbb{R}"],
    ...L.leanAnchor(source, 1),
  },
  {
    at: 1,
    goal: "0\\le(a-b)^2",
    tactic: "have h",
    hypotheses: ["a,b:\\mathbb{R}", { name: "h", tex: "0\\le(a-b)^2" }],
    ...L.leanAnchor(source, 2),
  },
  {
    at: 2.5,
    goal: null,
    tactic: "nlinarith",
    summary: "a=b\\iff(a-b)^2=0",
    ...L.leanAnchor(source, 3),
  },
]
const card = L.ProofGoalCard(states, { at: [530, 122], width: 375, size: 21 })
const calc = L.CalcChainBoard(
  "a^2+b^2",
  [
    {
      at: 0.5,
      relation: "=",
      tex: "(a-b)^2+2ab",
      by: "Expand",
      reason: { title: "Identity", tex: "(a-b)^2=a^2-2ab+b^2" },
    },
    { at: 1.5, relation: "≥", tex: "2ab", by: "Square", reason: note, bound: true },
  ],
  { at: [40, 150], width: 410, lineHeight: 72 },
)
const cases = L.CaseSplitTree(
  {
    tex: "P(x)",
    children: [
      { tex: "x<0", closed: true },
      { tex: "x\\ge0", children: [{ tex: "x=0" }, { tex: "x>0" }] },
    ],
  },
  { at: [50, 64], lineHeight: 105 },
)
const induction = L.InductionTree(
  {
    theorem: { tex: "\\forall n, P(n)" },
    base: { tex: "P(0)", closed: true },
    step: { tex: "P(n)\\Rightarrow P(n+1)" },
    hypothesis: { tex: "P(n)", reason: note },
  },
  { at: [38, 84], width: 837, size: 26, lineHeight: 111 },
)
const scope = L.QuantifierScope(
  [
    { kind: "forall", variable: "x", domain: "X" },
    { kind: "exists", variable: "y", domain: "Y" },
    { kind: "unique", variable: "z" },
  ],
  "f(x,y)=z",
  { at: [65, 400], width: 834, size: 25 },
)
const tape = (...items) => ({
  title: "Proof",
  version: 1,
  blocks: [{ start: 0, id: "proof", height: 540, items }],
  duration: 4,
  metadata: { lean: { source } },
})
const t = tape(...card, ...calc)
const visible = (a, time) =>
  a.filter((p) => {
    const { alpha, draw } = L.atTime(p, time)
    return alpha > 0 && draw > 0
  })

test("Proof • CRLF source offsets and inclusive Lean lines", () => {
  for (const [i, j] of [
    [1, 1],
    [2, 2],
    [3, 3],
    [1, 3],
    [2, 3],
  ]) {
    const { sourceSpan, reason } = L.leanAnchor(source, i, j)
    assert.equal(
      source.slice(sourceSpan.start, sourceSpan.end),
      source
        .split("\r\n")
        .slice(i - 1, j)
        .join("\r\n"),
    )
    assert.deepEqual(reason.lines, { start: i, end: j })
  }
  assert.throws(() => L.leanAnchor(source, 4))
})
test("Proof • context growth and goal discharge", () => {
  const v = visible(card, 1.6)
  assert.ok(v.some((p) => p.value?.startsWith("h :") && p.color === "emerald"))
  const e = v.find((p) => p.value?.startsWith("\\vdash")).effects.find((e) => e.kind === "match")
  assert.ok(e.highlight.length)
  assert.deepEqual(e.sourceSpan, states[1].sourceSpan)
  const closed = visible(card, 3)
  assert.ok(!closed.some((p) => p.value?.startsWith("\\vdash")))
  assert.ok(closed.some((p) => p.value === "No goals remaining"))
})
test("Proof • successive subgoals may open after discharge", () => {
  const c = L.ProofGoalCard([...states, { at: 3, tactic: "case", goal: "P" }])
  assert.equal(visible(c, 3.9).filter((p) => p.value?.startsWith("\\vdash")).length, 1)
  assert.ok(!visible(c, 3.9).some((p) => p.value === "No goals remaining"))
})
test("Proof • chain relation and value columns are aligned", () => {
  const relations = calc.filter((p) => p.value === "=" || p.value === "\\ge")
  assert.equal(relations.length, 2)
  assert.equal(relations[0].at[0], relations[1].at[0])
  const left = calc.filter((p) => p.align === "left").map((p) => p.at[0])
  assert.equal(new Set(left).size, 1)
  assert.equal(calc.filter((p) => p.kind === "path").length, 2)
  assert.equal(calc.filter((p) => p.align === "right" && p.reason).length, 2)
})
test("Proof • equivalent and strict steps", () => {
  const c = L.CalcChainBoard(
    "x",
    ["=", "<", "≤", "≡"].map((relation, i) => ({ at: i + 0.5, relation, tex: "y" })),
  )
  assert.deepEqual(
    c.filter((p) => p.color === "cyan").map((p) => p.value),
    ["=", "<", "\\le", "\\equiv"],
  )
})
test("Proof • case tree endpoints reference real nodes", () => {
  const ids = new Set(cases.filter((p) => p.kind === "tex").map((p) => p.id))
  const edges = cases.filter((p) => p.dock)
  assert.equal(ids.size, 5)
  assert.equal(edges.length, 4)
  for (const edge of edges) {
    assert.ok(ids.has(edge.dock.from))
    assert.ok(ids.has(edge.dock.to))
  }
})
test("Proof • induction branches include the hypothesis", () => {
  assert.equal(induction.filter((p) => p.kind === "tex").length, 4)
  assert.ok(induction.some((p) => p.value === "P(n)" && p.reason === note))
})
test("Proof • nested quantifier scopes share a terminus", () => {
  const brackets = scope.filter((p) => p.kind === "path").map((p) => p.points)
  assert.equal(new Set(brackets.map((p) => p.at(-1)[0])).size, 1)
  for (let i = 1; i < brackets.length; i++) {
    assert.ok(brackets[i][0][0] > brackets[i - 1][0][0])
    assert.ok(brackets[i][0][1] < brackets[i - 1][0][1])
  }
})
test("Proof • invalid step timing, nodes and reasons fail before mount", () => {
  for (const fn of [
    () => L.ProofGoalCard([...states].reverse()),
    () => L.ProofGoalCard([{ ...states[0], remaining: 0 }]),
    () => L.CaseSplitTree({ tex: "p", at: 1, children: [{ tex: "q", at: 0 }] }),
    () => L.CalcChainBoard("a", [{ at: 1, relation: "!", tex: "b" }]),
    () => L.QuantifierScope([], "x"),
    () =>
      L.parseTape(tape(L.tex("x", [50, 40], { reason: { ...note, lines: { start: 4, end: 3 } } }))),
    () =>
      L.parseTape(
        tape(
          L.tex("x", [50, 40], {
            effects: [{ kind: "match", tex: "y", start: 0, duration: 1, highlight: ["!"] }],
          }),
        ),
      ),
  ])
    assert.throws(fn)
})
test("Proof • colored rewritten terms survive TeX reimport", () => {
  const code = L.toTikzTex(t, 2050)
  assert.match(code, /\\textcolor\{lyemerald\}/)
  const goal = L.compileTikz(code).items.find((p) => p.value?.includes("\\vdash"))
  assert.match(goal.value, /\\textcolor\{#56EDB3\}/i)
  L.markup(goal.value)
})
test("Proof • browser inspection, clickable details and reverse seeking", async () => {
  const b = await browserSession()
  try {
    const r = await b.page.evaluate(
      async (tapes) => {
        const errors = []
        for (const t of tapes)
          for (const theme of ["obsidian-cinema", "warm-monograph"]) {
            await load(t, { theme })
            for (let i = 0; i <= 40; i++) {
              const r = await at(i / 40)
              errors.push(...r.overlaps, ...r.clipped, ...r.broken, ...r.contrast)
            }
          }
        const goal = () =>
          [...document.querySelectorAll(".ly-type[data-latex]")].find((x) =>
            x.dataset.latex.startsWith("\\vdash"),
          )
        p.seek(2)
        const value = goal().dataset.latex,
          sourceSpan = goal().dataset.source,
          highlights = goal().querySelectorAll("[style*=color]").length
        p.seek(0.1)
        const orig = goal().dataset.source
        p.seek(2)
        return { value, highlights, sourceSpan, orig, errors }
      },
      [tape(...cases, ...scope), tape(...induction, ...scope), t],
    )
    assert.deepEqual(r.errors, [])
    assert.equal(r.value, "\\vdash\\; 0\\le(a-b)^2")
    assert.ok(r.highlights > 0)
    assert.equal(r.sourceSpan, Object.values(states[1].sourceSpan).join(":"))
    assert.equal(r.orig, Object.values(states[0].sourceSpan).join(":"))
    const trigger = b.page.getByRole("button", { name: "Square — Square" })
    const dialog = b.page.getByRole("dialog")
    await trigger.click()
    assert.equal(await dialog.count(), 1)
    assert.equal((await dialog.locator("pre").textContent()).trim(), "have h := sq_nonneg (a - b)")
    assert.equal(await dialog.locator(".katex").count(), 1)
    await b.page.keyboard.press("Escape")
    await trigger.press("Enter")
    assert.equal(await dialog.count(), 1)
    await dialog.getByText("Close").click()
    await b.page.evaluate(() => p.play())
    await trigger.press("Space")
    assert.equal(await b.page.evaluate(() => p.playing), false)
    assert.equal(await dialog.count(), 1)
    await b.page.evaluate(() => p.destroy())
    assert.equal(await dialog.count(), 0)
    assert.deepEqual(b.errors, [])
  } finally {
    await b.close()
  }
})

test("Proof • direct seeks and a backwards theme switch reproduce the entire proof image", async () => {
  const { showcase } = await import("lyranim/showcase")
  const b = await browserSession(true)
  try {
    const { page } = b
    const proof = showcase[33]
    assert.equal(proof.title, "A sharp lower bound")
    const capture = async (times) => {
      const count = await page.evaluate(async (times) => {
        for (const t of times) {
          await at(t)
          await new Promise(requestAnimationFrame)
        }
        return document.querySelectorAll(".ly-frame [data-reason]").length
      }, times)
      assert.equal(count, 4)
      return page.screenshot({ animations: "disabled" })
    }
    for (const theme of ["obsidian-cinema", "warm-monograph"]) {
      await page.evaluate(({ proof, theme }) => load(proof, { theme }), { proof, theme })
      const end = await capture([1])
      const forward = await capture([0, 0.1, 0.3, 0.5, 0.7, 0.9, 1])
      assert.ok(end.equals(forward), "Direct vs forward seek in " + theme)
      await page.evaluate((theme) => {
        p.setTheme(theme === "warm-monograph" ? "obsidian-cinema" : "warm-monograph")
        p.setTheme(theme)
      }, theme)
      assert.ok(end.equals(await capture([1])), "Changing themes at rest in " + theme)
      assert.ok(end.equals(await capture([0.9, 0.3, 0.1, 1])), "Reverse seek in " + theme)
    }
    assert.deepEqual(b.errors, [])
  } finally {
    await b.close()
  }
})
