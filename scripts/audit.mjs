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
  for (const base of tapes)
    for (const t of both
      ? [
          { ...base, theme: "obsidian-cinema" },
          { ...base, theme: "warm-monograph" },
        ]
      : [base]) {
      const bytes = gzipSync(JSON.stringify(t)).length
      peak = Math.max(peak, bytes)
      const times = new Set()
      if (fps * t.duration > 1000000) throw Error("Over one million samples. Lower --fps.")
      for (let i = 0; i < fps * t.duration; i++) times.add(i / fps)
      const formulas = new Set()
      const params = []
      function checkpoints(e) {
        for (const k of [0, 0.5, 1]) times.add(e.start + e.duration * k)
        if (e.kind === "match") formulas.add(e.tex)
      }
      function inspect(x) {
        if (x.kind === "tex") formulas.add(x.value)
        if (x.reason?.tex) formulas.add(x.reason.tex)
        for (const e of x.effects ?? []) checkpoints(e)
        if (x.kind === "redraw") {
          checkpoints(x.timing)
          for (const frame of x.frames) for (const primitive of frame) inspect(primitive)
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
              inspect(p)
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
        for (const x of b.items) inspect(x)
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
          if (allSliders && n > 100000) throw Error("Over 100000 steps for " + x.name)
          const values = allSliders
            ? Array.from({ length: n + 1 }, (_, j) => Math.min(x.max, x.min + x.step * j))
            : [x.min, (x.min + x.max) / 2, x.max]
          if (values.at(-1) < x.max - 1e-10) values.push(x.max)
          params.push({ time: last, name: x.name, values })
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
      const reports = await session.page.evaluate(
        async ({ t, times, params }) => {
          await load(t)
          const result = []
          const check = async (time, slider) => {
            const { boxes, strokes, ...r } = await at(time / t.duration)
            result.push({ time, slider, ...r })
          }
          for (const time of times) await check(time)
          for (const { name, time, values } of params) {
            p.seek(time)
            for (const v of values) {
              p.setSlider(name, v)
              await check(time, [name, v])
            }
            delete p.state.params[name]
          }
          return result
        },
        {
          t,
          times: [...times].filter((x) => x >= 0 && x <= t.duration).sort((a, b) => a - b),
          params,
        },
      )
      checks += reports.length
      for (const r of reports) {
        for (const k in totals) totals[k] += r[k].length
        minContrast = Math.min(minContrast, r.minContrast)
      }
      const bad = reports.filter((r) => Object.keys(totals).some((k) => r[k].length))
      if (bytes >= 45000 || bad.length || invalid.length) {
        failed++
        console.error(
          t.title,
          t.theme,
          bytes,
          JSON.stringify([...invalid, ...bad].slice(0, 2)).slice(0, 650),
        )
      }
    }
  return {
    scenes: tapes.length,
    themes: both ? 2 : 1,
    checks,
    failed,
    ...totals,
    peakGzipBytes: peak,
    minContrast: +minContrast.toFixed(2),
    browserErrors: session.errors.length - startErrors,
  }
}
