import { preparePaper } from "./styles.js"
import { type LyranimTapeV1, type Stroke, type Theme, parseTape, themes } from "../tape.js"
import { type State, state } from "../models.js"
import { Frame, html } from "./frame.js"
import { cameraAt } from "./snapshot.js"

export type FrameOptions = { theme?: Theme; state?: State; notes?: Stroke[]; background?: boolean }

/** Only this API boundary uses milliseconds. Renderers and cues share the v1 clock. */
export function snapshot(tape: LyranimTapeV1, timestampMs: number, options: FrameOptions = {}) {
  parseTape(tape)
  if (!Number.isFinite(timestampMs)) throw RangeError("Expected a finite timestamp in milliseconds")
  const t = Math.max(0, Math.min(timestampMs / 1000, tape.duration))
  const block = tape.blocks.findLast((b) => b.start <= t) ?? tape.blocks[0]
  const theme = options.theme ?? tape.theme ?? "obsidian-cinema"
  if (!Object.hasOwn(themes, theme)) throw RangeError("Unknown theme")
  if (options.notes?.length) parseTape({ ...tape, strokes: options.notes })
  return {
    tape,
    block,
    t,
    theme,
    camera: cameraAt(block, t),
    state: options.state ?? state(),
    notes: options.notes ?? [],
    background: options.background !== false,
  }
}
export type Snapshot = ReturnType<typeof snapshot>

export function renderStill(s: Snapshot) {
  const host = html("div", "ly-paper", document.body)
  const paper = preparePaper(host)
  paper.style.setProperty("--paper", themes[s.theme].paper)
  try {
    const frame = new Frame(paper, s.tape, s.block, s.theme, true)
    const render = () => {
      frame.render(s.t, s.state, s.notes)
      if (paper.querySelector("[data-broken]")) throw Error("Cannot export invalid math")
    }
    render()
    return { frame, render, dispose: () => host.remove() }
  } catch (e) {
    host.remove()
    throw e
  }
}

export async function measuredStill<T>(s: Snapshot, fn: (frame: Frame) => T | Promise<T>) {
  const still = renderStill(s)
  try {
    // Force initial font selection before waiting. Rebuild the plan if a face
    // arrived after measurement, including fonts used only by a later match.
    still.frame.root.getBoundingClientRect()
    await document.fonts.ready
    still.render()
    await document.fonts.ready
    return await fn(still.frame)
  } finally {
    still.dispose()
  }
}
