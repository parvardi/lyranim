import { parseTape, themes, type LyranimTapeV1, type Theme, type Stroke } from "../tape.js"
import { type State } from "../models.js"
import type { Mode } from "../player/index.js"

export type SceneView = {
  time?: number
  rate?: number
  theme?: Theme
  mode?: Mode
  state?: State
  notes?: Stroke[]
  // Optional draft text is inert. A link is always rendered from the tape.
  draft?: { lang: "ts" | "tikz" | "dsl"; source: string }
}
export type SharedScene = SceneView & { tape: LyranimTapeV1 }
const limit = 8 * 1024 * 1024
export function checked(data: SharedScene): SharedScene {
  const { tape, time, rate, theme, mode, state, notes, draft } = data
  if (!tape || typeof tape !== "object") throw Error("Expected a scene tape object")
  parseTape(tape)
  if (
    (time !== undefined && !(Number.isFinite(time) && time >= 0 && time <= tape.duration)) ||
    (rate !== undefined && !(Number.isFinite(rate) && rate > 0)) ||
    (theme !== undefined && !(typeof theme === "string" && Object.hasOwn(themes, theme))) ||
    (mode !== undefined && mode !== "cinema" && mode !== "classroom") ||
    (draft !== undefined &&
      (!draft || !["ts", "tikz", "dsl"].includes(draft.lang) || typeof draft.source !== "string"))
  )
    throw Error("Invalid shared view")
  if (notes !== undefined) {
    if (!Array.isArray(notes)) throw Error("Invalid notes")
    parseTape({ ...tape, strokes: notes })
  }
  if (state !== undefined) {
    const point = (p: unknown) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)
    const dict = (o: unknown) => !!o && typeof o === "object" && !Array.isArray(o)
    if (
      !state ||
      !point(state.orbit) ||
      !dict(state.points) ||
      !Object.values(state.points).every(point) ||
      (state.orbits !== undefined &&
        (!dict(state.orbits) || !Object.values(state.orbits).every(point))) ||
      !dict(state.params) ||
      !Object.entries(state.params).every(
        ([key, n]) =>
          Number.isFinite(n) &&
          tape.sliders?.some((s) => s.name === key && n >= s.min && n <= s.max),
      )
    )
      throw Error("Invalid shared geometry")
  }
  // Select known fields only. Do not apply arbitrary link properties to a player.
  return {
    tape,
    ...(time !== undefined ? { time } : {}),
    ...(rate !== undefined ? { rate } : {}),
    ...(theme ? { theme } : {}),
    ...(mode ? { mode } : {}),
    ...(state ? { state } : {}),
    ...(notes ? { notes } : {}),
    ...(draft ? { draft } : {}),
  }
}

/** Restore live variables without inheriting properties from untrusted JSON. */
export function restoreState(target: State, source: State) {
  for (const key of ["params", "points", "orbits"] as const)
    target[key] = Object.assign(Object.create(null), source[key] ?? {})
  target.orbit = [...source.orbit]
}

/** Lossless UTF-8 JSON plus zlib deflate, encoded as a URL fragment. */
export async function encodeScene(tape: LyranimTapeV1, view: SceneView = {}): Promise<string> {
  const json = JSON.stringify(checked({ ...view, tape }))
  const bytes = new TextEncoder().encode(json)
  if (bytes.length > limit) throw RangeError("Scene exceeds 8 MiB")
  const compressed = new Uint8Array(
    await new Response(
      new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate")),
    ).arrayBuffer(),
  )
  let raw = ""
  for (let i = 0; i < compressed.length; i += 16384)
    raw += String.fromCharCode(...compressed.subarray(i, i + 16384))
  return "#scene=" + btoa(raw).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "")
}

export async function decodeScene(hash: string): Promise<SharedScene> {
  if (
    !hash.startsWith("#scene=") ||
    hash.length > limit * 1.5 ||
    !/^[a-zA-Z0-9_-]+$/.test(hash.slice(7))
  )
    throw Error("Invalid scene fragment")
  const s = hash.slice(7).replaceAll("-", "+").replaceAll("_", "/")
  const bytes = Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
  const reader = new Blob([bytes])
    .stream()
    .pipeThrough(new DecompressionStream("deflate"))
    .getReader()
  const decoder = new TextDecoder("utf-8", { fatal: true })
  let raw = "",
    n = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if ((n += value.length) > limit) throw RangeError("Inflated scene exceeds 8 MiB")
      raw += decoder.decode(value, { stream: true })
    }
    return checked(JSON.parse(raw + decoder.decode()))
  } finally {
    await reader.cancel().catch(() => {})
  }
}
