import type { LyranimTapeV1, Slider } from "../tape.js"

/** Join chapter-local clocks and namespace their slider names. */
export function assembleBook(showcase: readonly LyranimTapeV1[]): LyranimTapeV1 {
  const sliders: Slider[] = []
  let clock = 0
  const blocks = showcase.map((t, i) => {
    const b = structuredClone(t.blocks[0])
    const offset = clock
    b.start = offset
    clock += t.duration
    const prefix = "p" + i + "-"
    sliders.push(...(t.sliders ?? []).map((x) => ({ ...x, name: prefix + x.name, blockId: b.id })))
    for (const item of b.items) {
      if (item.effects) item.effects = item.effects.map((e) => ({ ...e, start: e.start + offset }))
      const m =
        item.kind === "model"
          ? item.model
          : item.kind === "redraw"
            ? item
            : item.kind === "field"
              ? item.evolution
              : null
      if (m) {
        // Several models can share one timing. Never mutate it through an alias.
        m.timing = { ...m.timing, start: m.timing.start + offset }
        if (m.slider) m.slider = prefix + m.slider
      }
    }
    return b
  })
  return {
    version: 1,
    title: "Lyranim • " + showcase.length + " studies",
    duration: clock,
    blocks,
    sliders,
  }
}
