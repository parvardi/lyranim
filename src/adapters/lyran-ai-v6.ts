import { type XY, arc } from "../math.js"
import {
  type LyranimTapeV1,
  type Slider,
  type Primitive,
  type Color,
  type Effect,
  path,
  tex,
  parseTape,
} from "../tape.js"
export type LegacyBlock = {
  id: string
  kind: string
  title: string
  height: number
  text?: string
  tex?: string
  tikz?: string
  diagramHeight?: number
  before?: string
  after?: string
  question?: string
  answer?: string
  lean?: string
  lines?: { start: number; end: number }
}
export type LegacyStroke = {
  id: string
  blockId: string
  color: string
  width: number
  points: { localX: number; localY: number }[]
}
export type LegacyCue = {
  blockId: string
  tStartMs: number
  tEndMs: number
  action: string
  subtitleTex?: string
  narrationText?: string
  termIds?: string[]
  strokeId?: string
  audioR2Key?: string
  wordOffsetsMs?: number[]
}
export type LyranVectorTapeV6 = {
  version: 6
  viewport: { width: 960 }
  title: string
  chapterId: string
  durationMs: number
  source: string
  blocks: LegacyBlock[]
  timeline: LegacyCue[]
  strokes: LegacyStroke[]
  continuity: { macros: Record<string, string>; colors: Record<string, string> }
  lean?: unknown
  anchors?: unknown
  grounding?: unknown
}
const palette: Record<string, Color> = {
  ink: "ink",
  teal: "emerald",
  blue: "cyan",
  red: "coral",
  gold: "amber",
  slate: "muted",
  muted: "muted",
  gray: "muted",
  grey: "muted",
  cyan: "cyan",
  green: "emerald",
  mint: "emerald",
  violet: "violet",
  purple: "violet",
  coral: "coral",
  amber: "amber",
  yellow: "amber",
  orange: "amber",
  rose: "coral",
  pink: "coral",
  navy: "#1E3458",
  white: "#FFFFFF",
  black: "#000000",
  warning: "coral",
  sky: "cyan",
  accent: "emerald",
  focus: "amber",
  hypothesis: "cyan",
  goal: "emerald",
}
export function sliders(source: string): Slider[] {
  return [
    ...source.matchAll(
      /^[ \t]*[#%]\s*@slider\s+([\w-]+)\s+([\d.-]+)\s+([\d.-]+)\s+([\d.-]+)\s+([\d.-]+)/gm,
    ),
  ].map(([, name, a, b, step, value]) => ({ name, min: +a, max: +b, step: +step, value: +value }))
}
// The portable catalogue uses affine slider coordinates. Reject unknown syntax.
function coordinate(expr: string, vars: Record<string, number>) {
  if (!/^[+-]?[\w.]+(?:[+*-][\w.]+)*$/.test(expr)) throw Error("Unsupported v6 coordinate " + expr)
  const n = expr.match(/[+-]?[^+-]+/g)!.reduce((s, term) => {
    const v = term
      .replace(/^[+-]/, "")
      .split("*")
      .reduce((p, x) => p * (Object.hasOwn(vars, x) ? vars[x] : Number(x)), 1)
    return s + (term.startsWith("-") ? -v : v)
  }, 0)
  if (!Number.isFinite(n)) throw Error("Invalid v6 coordinate")
  return n
}
export function portableTikz(
  source: string,
  offset = 0,
  start = 0,
  params: Record<string, number> = {},
  colors: Record<string, string> = {},
): Primitive[] {
  const vars = { ...Object.fromEntries(sliders(source).map((x) => [x.name, x.value])), ...params }
  let timing: Effect = { kind: "create", start, duration: 1 }
  const items: Primitive[] = []
  const commands = source.replace(/^[ \t]*(%[^\n]*|#[^\n]*)/gm, "$1;").split(/(?<!\\);/)
  for (const cmd of commands.map((x) => x.trim()).filter(Boolean)) {
    const beat = cmd.match(/^[#%]\s*@beat:\s*(\d+)\.\.(\d+)/)
    if (beat) {
      timing = {
        kind: "create",
        start: start + +beat[1] / 1000,
        duration: (+beat[2] - +beat[1]) / 1000,
      }
      continue
    }
    if (/^[#%]/.test(cmd)) continue
    const parsed = cmd.match(/^\\(draw|filldraw|fill|node)\b\s*(?:\[([^\]]*)\])?\s*(.*)$/s)
    if (!parsed) throw Error("Unsupported v6 command " + cmd.slice(0, 40))
    const [, kind, style = "", body] = parsed
    const tokens = style
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean)
    const attrs = new Map(tokens.map((t) => t.split("=").map((x) => x.trim()) as [string, string]))
    const paint = (name: string): Color => {
      if (Object.hasOwn(colors, name) && /^#[\da-f]{6}$/i.test(colors[name]))
        return colors[name] as Color
      if (/^#[\da-f]{6}$/i.test(name)) return name as Color
      if (Object.hasOwn(palette, name)) return palette[name]
      throw Error("Unknown portable colour " + name)
    }
    const base =
      tokens.find(
        (x) => Object.hasOwn(palette, x) || Object.hasOwn(colors, x) || x.startsWith("#"),
      ) ?? "ink"
    const color = paint(attrs.get(kind === "node" ? "text" : "draw") ?? attrs.get("color") ?? base)
    const opacity = Number(attrs.get("opacity") ?? 1)
    const fillOpacity = Number(attrs.get("fill opacity") ?? 1)
    if (![opacity, fillOpacity].every((x) => x >= 0 && x <= 1))
      throw Error("Invalid portable opacity")
    const coords = (str: string) =>
      [...str.matchAll(/\(([^()]+)\)/g)].map(([, v]) =>
        v.split(",").map((x) => coordinate(x.trim(), vars)),
      )
    const effects = [timing]
    if (kind === "node") {
      const parts = body.match(/^at\s*(\([^)]+\))\s*\{\$?(.*?)\$?\}$/s)
      if (!parts) throw Error("Unsupported node")
      const [[x, y]] = coords(parts[1])
      items.push(
        tex(parts[2], [x, y + offset], {
          size: 17,
          color,
          opacity,
          effects,
          prefer: "avoid",
          gap: 4,
        }),
      )
      continue
    }
    if (!/^\([^)]+\)(?:\s*(?:rectangle|circle|--)\s*\([^)]+\))+(?:\s*--\s*cycle)?$/.test(body))
      throw Error("Unsupported path syntax")
    const points = coords(body),
      [[x, y], [a, b]] = points
    const pts: XY[] = body.includes("rectangle")
      ? [
          [x, y],
          [a, y],
          [a, b],
          [x, b],
        ]
      : body.includes("circle")
        ? arc([x, y], a)
        : (points as XY[])
    if (
      points[0].length !== 2 ||
      points.slice(1).some((p) => p.length !== (body.includes("circle") ? 1 : 2))
    )
      throw Error("Invalid portable coordinate")
    const fill = attrs.has("fill")
      ? attrs.get("fill") === "none"
        ? undefined
        : paint(attrs.get("fill") ?? base)
      : kind !== "draw"
        ? color
        : undefined
    const width =
      kind === "fill"
        ? 0
        : Number(
            attrs.get("line width") ??
              (attrs.has("ultra thick")
                ? 6
                : attrs.has("very thick")
                  ? 4
                  : attrs.has("thick")
                    ? 3
                    : attrs.has("thin")
                      ? 1
                      : 2),
          )
    if (!(width >= 0 && width <= 48)) throw Error("Invalid portable line width")
    items.push(
      path(
        pts.map(([x, y]) => [x, y + offset]),
        {
          color,
          fill,
          closed: kind === "fill" || /rectangle|circle|cycle/.test(body),
          fillOpacity,
          opacity,
          width,
          dash: attrs.has("dashed") ? "9 7" : attrs.has("dotted") ? "1 6" : undefined,
          arrow: attrs.has("<->") ? "both" : attrs.has("->"),
          effects,
        },
      ),
    )
  }
  return items
}
export function fromLyranV6(data: unknown): LyranimTapeV1 {
  const t = data as LyranVectorTapeV6
  if (
    t?.version !== 6 ||
    t.viewport?.width !== 960 ||
    !Array.isArray(t.blocks) ||
    t.blocks.length > 200 ||
    !Array.isArray(t.timeline) ||
    t.timeline.length > 2048 ||
    !Array.isArray(t.strokes) ||
    !t.continuity ||
    !/^https:\/\/[^\s]+$/.test(t.source) ||
    new TextEncoder().encode(JSON.stringify(t)).length > 1000000
  )
    throw Error("Expected Lyran.AI v6 chapter")
  const { version, viewport, title, durationMs, blocks, timeline, source, strokes, ...metadata } = t
  const controls = new Map<string, Slider>()
  const result = blocks.map((block) => {
    const { id, height, lines, title } = block
    const reveal = timeline.find((c) => c.blockId === id && c.action === "reveal_block")
    if (!reveal) throw Error("Missing reveal " + id)
    const start = reveal.tStartMs / 1000
    for (const s of sliders(block.tikz ?? "")) controls.set(s.name, s)
    return { id, height, start, title, lines, items: [{ kind: "legacy" as const, block }] }
  })
  return parseTape({
    version: 1,
    title,
    source,
    duration: durationMs / 1000,
    blocks: result,
    sliders: [...controls.values()],
    strokes,
    cues: timeline,
    metadata,
  })
}
export function adaptTape(input: unknown) {
  const value = typeof input === "string" ? JSON.parse(input) : input
  return value?.version === 6 ? fromLyranV6(value) : parseTape(value)
}

/** Convert cue-local v6 offsets to absolute narration seconds. */
export function legacyWords(cue: LegacyCue) {
  const text = cue.narrationText?.trim()
  const starts = cue.wordOffsetsMs
  if (
    !Number.isSafeInteger(cue.tStartMs) ||
    cue.tStartMs < 0 ||
    !Number.isSafeInteger(cue.tEndMs) ||
    !text ||
    !Array.isArray(starts) ||
    starts.length !== text.split(/\s+/).length ||
    !starts.every(
      (t, i) =>
        Number.isSafeInteger(t) &&
        t >= 0 &&
        t < cue.tEndMs - cue.tStartMs &&
        (!i || t > starts[i - 1]),
    )
  )
    throw Error("Expected one increasing millisecond offset per v6 word")
  return text.split(/\s+/).map((text, i) => ({
    text,
    start: (cue.tStartMs + starts[i]) / 1000,
    end: (i + 1 === starts.length ? cue.tEndMs : cue.tStartMs + starts[i + 1]) / 1000,
  }))
}
