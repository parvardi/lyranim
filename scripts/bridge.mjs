import { readFileSync } from "node:fs"
import { portableFiles } from "./portable-files.mjs"
import { createHash } from "node:crypto"
import assert from "node:assert/strict"
import { browserSession } from "./browser.mjs"
import { fromLyranV6, portableTikz, sliders } from "../dist/index.js"
import { parseTape } from "../../lyran-ai/lib/vector-tape.ts"
import { compileTikz } from "../../lyran-ai/lib/tikz-svg.ts"
const hash = () =>
  createHash("sha256").update(readFileSync("../lyran-ai/.openai/hosting.json")).digest("hex")
const before = hash()
const { files, catalogues, hashes, traces } = portableFiles()
assert.ok(files.length)
const session = await browserSession()
const totals = {
  catalogues,
  traces,
  chapters: 0,
  forward: 0,
  reverse: 0,
  arrows: 0,
  dockedFrames: 0,
  highlights: 0,
  subtitles: 0,
  strokeCues: 0,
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
    for (const k of ["chapterId", "continuity", "lean", "grounding", "anchors"])
      assert.deepEqual(adapted.metadata[k], raw[k])
    assert.deepEqual(
      adapted.blocks.map((b) => b.items[0].block),
      raw.blocks,
    )
    assert.deepEqual(
      adapted.blocks.map((b) => b.lines),
      raw.blocks.map((b) => b.lines),
    )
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
        // Compare in v1 seconds exactly. Multiplying a double back to integer
        // milliseconds can change 4041 to 4041.0000000000005.
        labels.forEach((x, i) => {
          const y = native.labels[i]
          assert.equal(x.value, y.tex)
          assert.equal(x.effects[0].start, y.tStartMs / 1000)
          assert.equal(x.effects[0].duration, (y.tEndMs - y.tStartMs) / 1000)
        })
        paths.forEach((x, i) => {
          const y = native.paths[i]
          assert.equal(x.width, y.stroke === "none" ? 0 : y.strokeWidth)
          assert.equal(x.dash, y.dash)
          assert.equal(x.opacity, y.opacity)
          assert.equal(x.fillOpacity, y.fillOpacity)
          assert.equal(Boolean(x.fill), y.fill !== "none")
          assert.equal(x.arrow, y.arrow === "<->" ? "both" : Boolean(y.arrow))
          assert.equal(x.effects[0].start, y.tStartMs / 1000)
          assert.equal(x.effects[0].duration, (y.tEndMs - y.tStartMs) / 1000)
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
      await window.load(t, { mode: "classroom", controls: true, captions: true })
      const errors = []
      const checks = {
        forward: 0,
        reverse: 0,
        arrows: 0,
        dockedFrames: 0,
        highlights: 0,
        subtitles: 0,
        strokeCues: 0,
      }
      const moments = [
        ...new Set(t.timeline.flatMap((c) => [c.tStartMs, (c.tStartMs + c.tEndMs) / 2, c.tEndMs])),
      ].sort((a, b) => a - b)
      const caption = p.root.querySelector(".ly-caption")
      const rounded = (n) => Math.round(n * 1000)
      function checkInk(ms) {
        const blockId =
          t.timeline.findLast((c) => c.action === "reveal_block" && c.tStartMs <= ms)?.blockId ??
          t.blocks[0].id
        const frame = [...p.root.querySelectorAll(".ly-frame")].find(
          (f) => f.dataset.block === blockId,
        )
        const strokes = [...frame.querySelectorAll(".ly-notes path")]
        let pos = 0
        for (const s of t.strokes) {
          if (s.blockId !== blockId || !s.points.length) continue
          const c = t.timeline.find((c) => c.strokeId === s.id)
          if (c && ms <= c.tStartMs && ms < c.tEndMs) continue
          const fraction = c && ms < c.tEndMs ? (ms - c.tStartMs) / (c.tEndMs - c.tStartMs) : 1
          let length = 0
          for (let j = 1; j < s.points.length; j++) {
            const a = s.points[j - 1],
              b = s.points[j]
            length += Math.hypot(b.localX - a.localX, b.localY - a.localY)
          }
          const path = strokes[pos++]
          // Each emitted coordinate is rounded to 0.001 logical px.
          if (
            !path ||
            path.getAttribute("stroke") !== s.color ||
            +path.getAttribute("stroke-width") !== s.width ||
            Math.abs(path.getTotalLength() - length * fraction) > 0.002 * s.points.length
          )
            errors.push([ms, "ink length or style differs"])
        }
        if (strokes.length !== pos) errors.push([ms, "ink count differs"])
      }
      function checkDocking(ms, arrow) {
        const layer = p.root.querySelector(".ly-arrows")
        const [curve, head] = layer.querySelectorAll("path")
        const cap = curve.getPointAtLength(curve.getTotalLength())
        const bounds = head.getBBox()
        const coords = head
          .getAttribute("d")
          .match(/-?(?:\d*\.)?\d+(?:e[+-]?\d+)?/gi)
          ?.map(Number)
        if (
          !coords ||
          coords.length !== 6 ||
          !coords.every(Number.isFinite) ||
          !/^M[^L]+L[^L]+L[^L]+Z$/.test(head.getAttribute("d")) ||
          getComputedStyle(head).fill !== getComputedStyle(curve).stroke ||
          !head.isPointInFill(cap) ||
          arrow.termIds.length !== 2
        )
          errors.push([ms, "dependency head is incomplete"])
        const page = layer.getBoundingClientRect()
        const marks = [...p.root.querySelectorAll(".ly-page [data-term]")]
        for (const [i, id] of arrow.termIds.entries()) {
          const box = marks.find((m) => m.dataset.term === id)?.getBoundingClientRect()
          if (!box) {
            errors.push([ms, "missing dependency term", i])
            continue
          }
          const x = box.left + box.width / 2 - page.left
          const y = (i ? box.top - 7 : box.bottom + 7) - page.top
          const direction = Math.sign(x - 38)
          // The terminal path is a filled triangle. Its forward extremum
          // docks at the original term, while the shaft stops inside it.
          // Derive both locations from the actual DOM, without calling the
          // engine's arrow code or relaxing the original 0.05 px tolerance.
          const tip = i
            ? { x: bounds.x + (direction > 0 ? bounds.width : 0), y: bounds.y + bounds.height / 2 }
            : curve.getPointAtLength(0)
          const near = (a, b) => Math.abs(a - b) <= 0.05
          if (!near(tip.x, x) || !near(tip.y, y))
            errors.push([ms, "dependency endpoint differs", i])
          if (i) {
            const length = Math.min(9, Math.abs(x - 38) * 0.85)
            const base = x - direction * length,
              half = 0.43 * direction * length
            const expected = [base, y + half, x, y, base, y - half]
            if (!expected.every((value, j) => near(coords?.[j], value)))
              errors.push([ms, "dependency head geometry differs"])
            if (
              !near(cap.x, x - direction * 0.7 * length) ||
              !near(cap.y, y) ||
              +curve.getAttribute("stroke-width") !== 2
            )
              errors.push([ms, "dependency shaft differs"])
            checks.dockedFrames++
          }
        }
      }
      async function snapshot(ms) {
        p.seek(ms / 1000, true)
        await document.fonts.ready
        const report = p.audit()
        // Compare against authored milliseconds, independent of player rounding.
        const cues = t.timeline.filter((c) => c.tStartMs <= ms && ms < c.tEndMs)
        for (const k of ["overlaps", "clipped", "contrast", "broken"])
          if (report[k].length) errors.push([ms, k, report[k].length])
        if (p.root.querySelector("[data-broken]")) errors.push([ms, "invalid math"])
        const arrows = [...p.root.querySelectorAll(".ly-arrows path")].map((el) =>
          el.getAttribute("d"),
        )
        const arrow = cues.find((c) => c.action === "connect_terms_arrow")
        const current = cues.findLast((c) => c.subtitleTex || c.narrationText)
        if (caption.hidden === !!current) errors.push([ms, "caption visibility"])
        if (current) {
          if (current.subtitleTex) {
            const math = caption.querySelector("[data-latex]")
            if (
              !math?.querySelector(".katex") ||
              math.dataset.latex !== L.copyTex(current.subtitleTex)
            )
              errors.push([ms, "subtitle differs"])
          } else {
            const line = caption.cloneNode(true)
            const parts = [...line.querySelectorAll("[data-latex]")]
            for (const el of parts) el.replaceWith("$" + el.dataset.latex + "$")
            const expected = current.narrationText
            if (
              line.textContent !== L.copyTex(expected) ||
              parts.length !== (expected.match(/\$[^$]+\$/g)?.length ?? 0)
            )
              errors.push([ms, "narration differs"])
          }
        }
        if (arrow ? arrows.length !== 2 : arrows.length !== 0)
          errors.push([ms, "dependencies", arrows.length])
        else if (arrow) checkDocking(ms, arrow)
        checkInk(ms)
        const focus = [...p.root.querySelectorAll(".ly-focus[data-term]")]
          .map((el) => el.dataset.term)
          .sort()
        const expected = cues.flatMap((c) => c.termIds ?? [])
        if (
          expected.some((id) => !focus.includes(id)) ||
          focus.some((id) => !expected.includes(id))
        )
          errors.push([ms, "term highlights differ"])
        return JSON.stringify([
          report.boxes.map((b) => [b.x, b.y, b.w, b.h].map(rounded)),
          focus,
          arrows,
          caption.hidden ? null : caption.textContent,
          [...p.root.querySelectorAll(".ly-notes path")].map((el) => el.getAttribute("d")),
        ])
      }
      const forward = new Map()
      for (const ms of moments) {
        forward.set(ms, await snapshot(ms))
        checks.forward++
        for (const c of t.timeline)
          if (ms === (c.tStartMs + c.tEndMs) / 2) {
            if (c.action === "connect_terms_arrow") checks.arrows++
            if (c.action === "highlight_terms") checks.highlights++
            if (c.subtitleTex) checks.subtitles++
            if (c.action === "draw_anchored_stroke") checks.strokeCues++
          }
      }
      for (const ms of moments.reverse()) {
        if (forward.get(ms) !== (await snapshot(ms))) errors.push([ms, "return pose differs"])
        checks.reverse++
      }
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
      return { checks, errors }
    }, raw)
    for (const [k, v] of Object.entries(reports.checks)) totals[k] += v
    issues.push(...reports.errors.map((x) => [totals.chapters, ...x]))
    if (totals.chapters % 100 === 0)
      console.error(totals.chapters + "/" + files.length, issues.length, "issues")
  }
  assert.equal(hash(), before)
  assert.deepEqual(portableFiles().hashes, hashes, "Portable corpus changed while reading")
  console.log(
    JSON.stringify(
      {
        ...totals,
        hostingSHA256: before,
        issues: issues.length,
        categories: Object.fromEntries(
          [...new Set(issues.map((issue) => issue[2]))].map((key) => [
            key,
            issues.filter((issue) => issue[2] === key).length,
          ]),
        ),
        sample: issues.slice(0, 12),
      },
      null,
      2,
    ),
  )
  assert.equal(session.errors.length + issues.length, 0)
} finally {
  await session.close()
}
