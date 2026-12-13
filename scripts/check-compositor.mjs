// Count actual Chromium layouts, including asynchronous ones that a wrapper
// around getBoundingClientRect cannot observe. Use an isolated document with
// no visible clock or studio UI. Each trial stays *inside* a match cue.
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { browserSession } from "./browser.mjs"
import { scene, tex, TransformMatchingTex } from "../dist/index.js"

const matrix = (cells) => "\\begin{pmatrix}" + cells + "\\end{pmatrix}"
const cases = [
  ["fraction", "\\frac{a+b}{c}=d", "a+b=c\\cdot d", { trail: true }],
  ["clone", "x(y+z)", "xy+xz", { unmatched: "scale" }],
  ["rename", "a=b", "z=b", { substitutions: { a: "z" }, pathArc: 1.2 }],
  ["rows", matrix("a&b\\\\c&d"), matrix("c&d\\\\a&b")],
  ["scripts", "\\frac{p^2+q^2}{u+v}=1", "p^2+q^2=u+v"],
  ["nested", "\\frac{a}{\\frac{b}{c}}=d", "ac=bd"],
  ["explicit", "{{a}}+{{b}}={{c}}", "{{c}}-{{b}}={{a}}"],
  ["rewrite", "a^2+2ab+b^2", "(a+b)^2", { highlight: ["("] }],
]
const { page, errors, close } = await browserSession(true, { unlocked: true })
const hash = createHash("sha256").update(readFileSync("dist/index.js")).digest("hex")
try {
  console.log(JSON.stringify({ chromium: page.context().browser().version(), sha256: hash }))
  const session = await page.context().newCDPSession(page)
  await session.send("DOM.enable")
  await session.send("Performance.enable")
  async function stats() {
    const { metrics } = await session.send("Performance.getMetrics")
    return Object.fromEntries(metrics.map((m) => [m.name, m.value]))
  }
  let layers = []
  session.on("LayerTree.layerTreeDidChange", ({ layers: value }) => (layers = value ?? []))
  await session.send("LayerTree.enable")
  const failures = []
  for (const [name, from, to, options] of cases) {
    const tape = scene(name, function* () {
      yield TransformMatchingTex(tex(from, [480, 270], { size: 60 }), to, {
        duration: 4,
        ...options,
      })
    })
    await page.evaluate(async (tape) => {
      await load(tape)
      await document.fonts.ready
      p.seek(1.8)
      for (let i = 0; i < 5; i++) await new Promise(requestAnimationFrame)
    }, tape)
    // Relate every moving term to the layer tree via the browser's own
    // node identifiers. Reading CSS alone would only confirm an intention.
    const { root } = await session.send("DOM.getDocument", { depth: 1 })
    const { nodeIds } = await session.send("DOM.querySelectorAll", {
      nodeId: root.nodeId,
      selector: "[data-flip]",
    })
    const reasons = []
    for (const nodeId of nodeIds) {
      const { node } = await session.send("DOM.describeNode", { nodeId })
      const layer = layers.find((l) => l.backendNodeId === node.backendNodeId)
      if (!layer) {
        reasons.push([])
        continue
      }
      const { compositingReasonIds } = await session.send("LayerTree.compositingReasons", {
        layerId: layer.layerId,
      })
      reasons.push(compositingReasonIds)
    }
    const events = []
    function collect({ value }) {
      for (const e of value) if (["Paint", "Layout"].includes(e.name)) events.push(e.name)
    }
    session.on("Tracing.dataCollected", collect)
    await session.send("Tracing.start", {
      categories: "devtools.timeline",
      transferMode: "ReportEvents",
    })
    const before = await stats()
    const updates = await page.evaluate(async () => {
      const layer = p.root.querySelector(".ly-layer")
      const letters = [...layer.querySelectorAll("[data-flip]")]
      const poses = new Set()
      let mutations = 0,
        other = 0
      const observer = new MutationObserver((records) => {
        for (const m of records) {
          mutations++
          if (m.type !== "attributes" || m.attributeName !== "style") other++
        }
      })
      observer.observe(layer, {
        subtree: true,
        attributes: true,
        childList: true,
        characterData: true,
      })
      for (let i = 0; i < 480; i++) {
        const n = i < 240 ? i + 1 : 480 - i
        p.seek((4 * n) / 241)
        if (letters.some((el) => !el.isConnected || !el.style.transform.startsWith("matrix3d(")))
          throw Error("Replaced node or missing transform")
        poses.add(letters.map((el) => el.style.transform).join("|"))
        await new Promise(requestAnimationFrame)
      }
      await new Promise(requestAnimationFrame)
      observer.disconnect()
      return { steps: 480, poses: poses.size, mutations, other }
    })
    const after = await stats()
    const done = new Promise((r) => session.once("Tracing.tracingComplete", r))
    await session.send("Tracing.end")
    await done
    session.off("Tracing.dataCollected", collect)
    const count = (type) => events.filter((ev) => ev === type).length
    const result = {
      name,
      ...updates,
      terms: nodeIds.length,
      layers: reasons.filter((r) => r.includes("WillChangeTransform") || r.includes("3DTransform"))
        .length,
      layouts: after.LayoutCount - before.LayoutCount,
      layoutSeconds: after.LayoutDuration - before.LayoutDuration,
      tracedLayouts: count("Layout"),
      paints: count("Paint"),
      styleRecalculations: after.RecalcStyleCount - before.RecalcStyleCount,
    }
    console.log(JSON.stringify(result))
    if (
      !result.terms ||
      result.layers !== result.terms ||
      result.other ||
      !result.mutations ||
      !result.styleRecalculations ||
      result.layoutSeconds ||
      result.layouts ||
      result.tracedLayouts
    )
      failures.push(result)
    const clean = await page.evaluate(() => {
      p.seek(4)
      return (
        !p.root.querySelector("[data-flip],.ly-old,[data-broken]") &&
        !!p.root.querySelector("[data-latex] .katex")
      )
    })
    assert.equal(clean, true)
  }
  assert.deepEqual(errors, [])
  assert.deepEqual(failures, [])
} finally {
  await close()
}
