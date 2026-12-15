import { gzipSync } from "node:zlib"
import { markup, sliders, compileTikz } from "../dist/index.js"

// Use identical formula, motion, slider, layout and size gates for the CLI
// and the manuscript upgrader. Always include every sampled failure.
export async function auditTapes(
  session,
  tapes,
  { both = false, fps = 0, allSliders = false } = {},
) {
  const startErrors = session.errors.length
  let failed = 0,
    checks = 0,
    peak = 0,
    minContrast = 21
  const totals = { overlaps: 0, clipped: 0, broken: 0, contrast: 0 }
  const quality = {
    "phone-320-legibility": 0,
    "pacing-dead-air": 0,
    "cognitive-density": 0,
    "micro-flash": 0,
    "cvd-contrast": 0,
  }
  const minCvdContrast = { deuteranopia: 21, protanopia: 21 }
  const phoneChecks = { 320: 0, 390: 0 }
  const findings = []
  for (const base of tapes)
    for (const t of both
      ? [
          { ...base, theme: "obsidian-cinema" },
          { ...base, theme: "warm-monograph" },
        ]
      : [base]) {
      const bytes = gzipSync(JSON.stringify(t)).length
      peak = Math.max(peak, bytes)
      const issues = []
      const times = new Set(t.timeline?.map((c) => c.time))
      const flash = (start, end, name) => {
        if (end > start && end - start < 0.35 - 1e-9)
          issues.push({ rule: "micro-flash", time: start, end, name })
      }
      for (const c of t.cues ?? []) {
        const a = c.tStartMs / 1000,
          b = c.tEndMs / 1000
        times.add(a).add(b)
        if (c.termIds?.length) flash(a, b, c.action)
      }
      // Probe actual rendered progress between events, including constant
      // model outputs, no-op moves and pauses inside an authored track.
      if (t.duration * 4 > 1000000) throw Error("Over one million pacing samples")
      for (let i = 0; i < t.duration * 4; i++) times.add(i / 4)
      if (fps * t.duration > 1000000) throw Error("Over one million samples. Lower --fps.")
      for (let i = 0; i < fps * t.duration; i++) times.add(i / fps)
      const formulas = new Set()
      const params = []
      function checkpoints(e) {
        if (e.start > 0) times.add(e.start - 1e-7)
        for (const k of [0, 0.5, 1]) times.add(e.start + e.duration * k)
        if (e.kind === "match") formulas.add(e.tex)
      }
      function inspect(x, start, end) {
        // A quick entrance which stays readable is not a flash. Intersect
        // each reveal with its effective lifetime in this block.
        let first = start,
          last = end
        const effects = x.effects ?? []
        for (const e of effects) {
          const reverse = Array.isArray(e.ease) && e.ease[0] === 1 && e.ease.at(-1) === 0
          if (e.kind === "fade" || reverse) last = Math.min(last, e.start + e.duration)
          else if (e.kind === "write" || e.kind === "create") first = Math.max(first, e.start)
        }
        if (x.opacity !== 0) {
          if (
            first > start ||
            last < end ||
            t.blocks.length > 1 ||
            effects.some((e) => e.kind === "write" || e.kind === "create")
          )
            flash(first, last, x.value ?? x.kind)
          for (const e of effects) {
            if (e.kind === "indicate")
              flash(
                Math.max(first, e.start),
                Math.min(last, e.start + e.duration),
                x.value ?? x.kind,
              )
            if (e.kind === "match") {
              const next = effects.find((q) => q.kind === "match" && q.start > e.start)
              flash(Math.max(first, e.start), Math.min(last, next?.start ?? end), e.tex)
            }
          }
        }
        if (x.kind === "tex") formulas.add(x.value)
        if (x.reason?.tex) formulas.add(x.reason.tex)
        for (const e of x.effects ?? []) checkpoints(e)
        if (x.kind === "redraw") {
          checkpoints(x.timing)
          if (x.discrete && x.frames.length > 1) {
            const step = x.timing.duration / x.frames.length
            for (let i = 0; i < x.frames.length; i++) {
              const a = x.timing.start + i * step
              times.add(a).add(a + step / 2)
              flash(
                i ? Math.max(first, a) : first,
                i + 1 === x.frames.length ? last : Math.min(last, a + step),
                "step " + (i + 1),
              )
            }
          }
          for (const frame of x.frames)
            for (const primitive of frame) inspect(primitive, start, end)
        }
        if (x.kind === "model") {
          checkpoints(x.model.timing)
          if (x.model.type === "tikz") {
            const m = x.model
            for (const p of compileTikz(m.source, {
              ...m.timing,
              scale: m.scale,
              origin: m.center,
              params: m.defaults,
              animate: m.animate,
              draggable: m.draggable,
            }).items)
              inspect(p, start, end)
          }
        }
        if (x.kind === "field" && x.evolution) checkpoints(x.evolution.timing)
        if (x.kind === "legacy" && x.block.tex) formulas.add(x.block.tex)
      }
      for (const [i, b] of t.blocks.entries()) {
        const end = t.blocks[i + 1]?.start ?? t.duration
        const last = i === t.blocks.length - 1 ? end : end - Math.min(1e-5, (end - b.start) * 0.01)
        for (const k of [0, 0.15, 0.3, 0.45, 0.5, 0.6, 0.75, 0.9, 1])
          times.add(k === 1 ? last : b.start + (end - b.start) * k)
        for (const e of b.focus ?? []) checkpoints(e)
        if (b.loupe) {
          checkpoints({ start: b.loupe.start, duration: 0 })
          for (const e of b.loupe.track ?? []) checkpoints(e)
          flash(Math.max(b.start, b.loupe.start), end, "loupe")
        }
        for (const x of b.items) inspect(x, b.start, end)
        const names = new Set(
          b.items.flatMap((x) =>
            x.kind === "legacy"
              ? sliders(x.block.tikz ?? "").map((v) => v.name)
              : x.kind === "model"
                ? [x.model.slider]
                : x.kind === "redraw"
                  ? [x.slider]
                  : x.kind === "field"
                    ? [x.evolution?.slider]
                    : [],
          ),
        )
        for (const x of t.sliders ?? []) {
          if (x.blockId ? x.blockId !== b.id : !names.has(x.name) && i !== t.blocks.length - 1)
            continue
          const n = Math.floor((x.max - x.min) / x.step + 1e-10)
          if (n > 100000) throw Error("Over 100000 steps for " + x.name)
          const sweep = Array.from({ length: n + 1 }, (_, j) => Math.min(x.max, x.min + x.step * j))
          const values = allSliders ? sweep : [x.min, (x.min + x.max) / 2, x.max]
          if (sweep.at(-1) < x.max - 1e-10) sweep.push(x.max)
          params.push({ time: last, name: x.name, values, sweep })
        }
      }
      const invalid = []
      for (const tex of formulas) {
        try {
          markup(tex, t.metadata?.continuity?.macros)
        } catch (e) {
          invalid.push(String(e))
        }
      }
      totals.broken += invalid.length
      const samples = [...times].filter((x) => x >= 0 && x <= t.duration).sort((a, b) => a - b)
      const bad = []
      const viewport = session.page.viewportSize()
      try {
        for (const width of [960, 320, 390]) {
          await session.page.setViewportSize({ width, height: viewport.height })
          const result = await session.page.evaluate(
            async ({ t, times, params, width }) => {
              const mount = document.querySelector("#mount")
              const before = mount.style.width
              mount.style.width = width + "px"
              try {
                await load(t, { mode: "cinema" })
                if (p.root.querySelector(".ly-viewport").clientWidth !== width)
                  throw Error("Incorrect audit width")
                const reports = [],
                  issues = []
                let signature,
                  since = 0,
                  previous = 0
                const cuts = new Set(t.timeline?.map((c) => c.time))
                for (const c of t.cues ?? []) cuts.add(c.tStartMs / 1000).add(c.tEndMs / 1000)
                function finish(end) {
                  if (end - since > 2.5 + 1e-9)
                    issues.push({ rule: "pacing-dead-air", time: since, end })
                }
                const check = async (time, slider) => {
                  const { boxes, strokes, ...r } = await at(time / t.duration)
                  reports.push({ width, time, slider, ...r })
                  // Short axis labels and matrix entries carry less reading
                  // load than complete statements. Also bound total coverage.
                  const load = boxes.reduce((s, b) => s + (b.w <= 64 && b.h <= 40 ? 0.5 : 1), 0)
                  const area = boxes.reduce((s, b) => s + b.w * b.h, 0) / (960 * 540)
                  if (load > 20 || area > 0.33)
                    issues.push({ rule: "cognitive-density", time, width, slider, load, area })
                  if (width === 960 && !slider) {
                    const frame = p.root.querySelector(".ly-frame")
                    const next =
                      frame.outerHTML +
                      Array.from(frame.querySelectorAll("canvas"), (c) => c.toDataURL()).join("")
                    if (next !== signature || cuts.has(time)) {
                      finish(cuts.has(time) ? time : previous)
                      since = time
                      signature = next
                    }
                    previous = time
                  }
                }
                for (const time of times) await check(time)
                if (width === 960) finish(t.duration)
                for (const { name, time, values, sweep } of params) {
                  p.seek(time)
                  for (const v of width === 960 ? values : sweep) {
                    p.setSlider(name, v)
                    await check(time, [name, v])
                  }
                  delete p.state.params[name]
                }
                return { reports, issues }
              } finally {
                mount.style.width = before
              }
            },
            { t, times: samples, params, width },
          )
          issues.push(...result.issues)
          checks += result.reports.length
          if (width !== 960) phoneChecks[width] += result.reports.length
          for (const r of result.reports) {
            minContrast = Math.min(minContrast, r.minContrast)
            for (const vision in minCvdContrast)
              minCvdContrast[vision] = Math.min(minCvdContrast[vision], r.minCvdContrast[vision])
            for (const finding of r.cvdContrast)
              issues.push({
                rule: "cvd-contrast",
                time: r.time,
                width,
                slider: r.slider,
                ...finding,
              })
            if (width !== 960 && (r.overlaps.length || r.clipped.length))
              issues.push({ rule: "phone-320-legibility", ...r })
            for (const k in totals)
              if (width === 960 || k === "broken" || k === "contrast") totals[k] += r[k].length
            if (Object.keys(totals).some((k) => r[k].length)) bad.push(r)
          }
        }
      } finally {
        await session.page.setViewportSize(viewport)
      }
      for (const issue of issues) {
        quality[issue.rule]++
        findings.push({ title: t.title, theme: t.theme, ...issue })
      }
      if (bytes >= 45000 || bad.length || invalid.length || issues.length) {
        failed++
        console.error(
          t.title,
          t.theme,
          bytes,
          JSON.stringify([...invalid, ...bad, ...issues].slice(0, 2)).slice(0, 650),
        )
      }
    }
  return {
    scenes: tapes.length,
    themes: both ? 2 : 1,
    checks,
    failed,
    ...totals,
    ...quality,
    phoneChecks,
    findings,
    peakGzipBytes: peak,
    minContrast: +minContrast.toFixed(2),
    minCvdContrast,
    browserErrors: session.errors.length - startErrors,
  }
}
