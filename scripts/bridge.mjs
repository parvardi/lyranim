import { globSync, readFileSync } from "node:fs"
import { createHash } from "node:crypto"
import assert from "node:assert/strict"
import { browserSession } from "./browser.mjs"
import { fromLyranV6, portableTikz, sliders } from "../dist/index.js"
import { parseTape } from "../../lyran-ai/lib/vector-tape.ts"
import { compileTikz } from "../../lyran-ai/lib/tikz-svg.ts"
const hash = () =>
  createHash("sha256").update(readFileSync("../lyran-ai/.openai/hosting.json")).digest("hex")
const before = hash()
const files = globSync("../lyran-ai/portable-tapes/**/[0-9]*.json").sort()
assert.ok(files.length)
const session = await browserSession()
const totals = {
  chapters: 0,
  blocks: 0,
  diagrams: 0,
  primitives: 0,
  sliderStates: 0,
  cues: 0,
  strokes: 0,
}
const issues = []
try {
  for (const file of files) {
    const raw = parseTape(JSON.parse(readFileSync(file, "utf8")))
    const adapted = fromLyranV6(raw)
    totals.chapters++
    totals.blocks += raw.blocks.length
    totals.cues += raw.timeline.length
    totals.strokes += raw.strokes.length
    assert.deepEqual(adapted.cues, raw.timeline)
    assert.deepEqual(adapted.strokes, raw.strokes)
    assert.deepEqual(adapted.metadata.continuity, raw.continuity)
    assert.equal(adapted.source, raw.source)
    for (const b of raw.blocks) {
      if (!b.tikz) continue
      totals.diagrams++
      const compare = (parameters) => {
        const native = compileTikz(b.tikz, {
          height: b.diagramHeight,
          macros: raw.continuity.macros,
          colors: raw.continuity.colors,
          parameters,
        })
        const items = portableTikz(b.tikz, 0, 0, parameters, raw.continuity.colors)
        const labels = items.filter((x) => x.kind === "tex"),
          paths = items.filter((x) => x.kind === "path")
        assert.equal(labels.length, native.labels.length)
        assert.equal(paths.length, native.paths.length)
        labels.forEach((x, i) => {
          const y = native.labels[i]
          assert.equal(x.value, y.tex)
          assert.equal(x.effects[0].start * 1000, y.tStartMs)
          assert.equal(x.effects[0].duration * 1000, y.tEndMs - y.tStartMs)
        })
        paths.forEach((x, i) => {
          const y = native.paths[i]
          assert.equal(x.width, y.stroke === "none" ? 0 : y.strokeWidth)
          assert.equal(x.dash, y.dash)
          assert.equal(x.opacity, y.opacity)
          assert.equal(x.fillOpacity, y.fillOpacity)
          assert.equal(Boolean(x.fill), y.fill !== "none")
          assert.equal(x.arrow, y.arrow === "<->" ? "both" : Boolean(y.arrow))
          assert.equal(x.effects[0].start * 1000, y.tStartMs)
          assert.equal(x.effects[0].duration * 1000, y.tEndMs - y.tStartMs)
          const u = x.points.map((p) => p[0]),
            v = x.points.map((p) => p[1])
          const box = [Math.min(...u), Math.max(...u), Math.min(...v), Math.max(...v)]
          const margin = y.strokeWidth / 2 + 0.1
          assert.ok(
            box[0] >= y.box.x - margin &&
              box[1] <= y.box.x + y.box.width + margin &&
              box[2] >= y.box.y - margin &&
              box[3] <= y.box.y + y.box.height + margin,
            file + " " + b.id + " " + i,
          )
        })
        return items.length
      }
      totals.primitives += compare({})
      for (const s of sliders(b.tikz))
        for (let v = s.min; v <= s.max + 1e-9; v += s.step) {
          compare({ [s.name]: Math.min(v, s.max) })
          totals.sliderStates++
        }
    }
    const reports = await session.page.evaluate(async (t) => {
      await window.load(t, { mode: "classroom" })
      const errors = []
      for (const [i, b] of p.tape.blocks.entries()) {
        p.seek((p.tape.blocks[i + 1]?.start ?? p.tape.duration) - 0.0001, true)
        await document.fonts.ready
        const f = [...document.querySelectorAll(".ly-frame")].find(
          (el) => el.dataset.block === b.id,
        )
        if (!f || f.getBoundingClientRect().width !== 960) throw Error("Missing block " + b.id)
        const review = p.audit()
        if (review.overlaps.length || review.clipped.length)
          errors.push([b.id, review.overlaps.slice(0, 2), review.clipped])
        const q = b.items[0].block
        if (q.tikz)
          for (const s of L.sliders(q.tikz)) {
            for (let v = s.min; v <= s.max + 1e-9; v += s.step) {
              p.setSlider(s.name, Math.min(v, s.max))
              const r = p.audit()
              if (r.overlaps.length || r.clipped.length || r.broken.length)
                errors.push([b.id, s.name, v, r.overlaps, r.clipped, r.broken])
            }
            p.setSlider(s.name, s.value)
          }
        if (q.tikz && !f.querySelector("svg path")) errors.push([b.id, "empty diagram"])
        if (q.tex && !f.querySelector(".ly-equation .katex")) errors.push([b.id, "missing formula"])
        for (const el of f.querySelectorAll("[data-broken]")) errors.push([b.id, el.dataset.broken])
        if (f.scrollHeight > f.offsetHeight + 1 || f.scrollWidth > 961)
          errors.push([b.id, "overflow", f.scrollHeight - f.offsetHeight, f.scrollWidth])
      }
      for (const x of p.tape.sliders ?? []) {
        p.setSlider(x.name, x.max)
        p.setSlider(x.name, x.min)
      }
      return errors
    }, raw)
    issues.push(...reports.map((x) => [raw.chapterId, ...x]))
  }
  assert.equal(hash(), before)
  console.log(
    JSON.stringify(
      { ...totals, hostingSHA256: before, issues: issues.length, sample: issues.slice(0, 12) },
      null,
      2,
    ),
  )
  assert.equal(session.errors.length + issues.length, 0)
} finally {
  await session.close()
}
