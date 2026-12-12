import { type XY, clamp, lerp, mix, arc, dist, add, sub, scale, perp } from "./math.js"
import { ease, type Ease, rates } from "./easing.js"
import type { Model } from "./models.js"
import type { LegacyBlock, LegacyCue, LegacyStroke } from "./adapters/lyran-ai-v6.js"
export const themes = {
  "obsidian-cinema": {
    paper: "#070B14",
    ink: "#F3F6FC",
    muted: "#ABBED5",
    cyan: "#54DEFA",
    amber: "#FFCA73",
    emerald: "#56EDB3",
    coral: "#FF887A",
    violet: "#BCACFF",
    minor: "#152135",
    major: "#2A405B",
  },
  "warm-monograph": {
    paper: "#FAF8F3",
    ink: "#171822",
    muted: "#4E5664",
    cyan: "#00647B",
    amber: "#8B4C03",
    emerald: "#006348",
    coral: "#A02F2B",
    violet: "#5E4295",
    minor: "#E9E5DD",
    major: "#C8C4BD",
  },
} as const
export type Theme = keyof typeof themes
export type Color = keyof (typeof themes)[Theme] | `#${string}`
export function resolve(theme: Theme, key: Color = "ink") {
  if (/^#[\da-f]{6}$/i.test(key)) return key
  if (!Object.hasOwn(themes[theme], key)) throw Error("Unknown paint " + key)
  return themes[theme][key as keyof (typeof themes)[Theme]]
}
export type Timing = { start: number; duration: number; ease?: Ease }
export type Effect = Timing &
  (
    | { kind: "write" | "create" | "indicate" | "fade" }
    | { kind: "move"; to: XY; pathArc?: number }
    | { kind: "match"; tex: string; pathArc?: number }
    | { kind: "cancel"; ids: string[] }
  )
export type Base = {
  id?: string
  color?: Color
  opacity?: number
  effects?: Effect[]
  glow?: boolean
}
export type Dot = Base & { kind: "dot"; at: XY; radius?: number; draggable?: boolean }
export type Path = Base & {
  kind: "path"
  points: XY[]
  width?: number
  closed?: boolean
  fill?: Color
  fillOpacity?: number
  dash?: string
  arrow?: boolean | "both"
}
export type TextItem = Base & {
  kind: "text" | "tex"
  value: string
  at: XY
  size?: number
  weight?: number
  tracking?: number
  prefer?: "auto"
  normal?: XY
  gap?: number
  family?: "serif" | "mono" | "sans"
  align?: "left" | "right" | "center"
}
export type Link = Base & { kind: "arrow"; from: string; to: string }
export type Primitive = Dot | Path | TextItem | Link
export type Redraw = Base & {
  kind: "redraw"
  frames: Primitive[][]
  slider?: string
  range: XY
  timing: Timing
}
export type ColorField=Base & {kind:"field";at:XY;width:number;height:number;rows:string[][]}
export type Item =
  | ColorField
  | Primitive
  | Redraw
  | (Base & { kind: "model"; model: Model })
  | (Base & { kind: "legacy"; block: LegacyBlock })
export type Slider = {
 blockId?:string
  name: string
  min: number
  max: number
  step: number
  value: number
  label?: string
}
export type Stroke = LegacyStroke
export type Block = {
  id: string
  start: number
  height: number
  items: Item[]
  title?: string
  focus?: (Timing & { center: XY; zoom: number })[]
  lines?: { start: number; end: number }
}
export type LyranimTapeV1 = {
  version: 1
  title: string
  duration: number
  blocks: Block[]
  theme?: Theme
  sliders?: Slider[]
  source?: string
  strokes?: Stroke[]
  cues?: LegacyCue[]
  metadata?: Record<string, unknown>
}
type Props<T> = Omit<T, "kind" | "at" | "value" | "points">
export const dotAt = (at: XY, opts: Props<Dot> = {}): Dot => ({ kind: "dot", at, ...opts })
export const path = (points: XY[], opts: Props<Path> = {}): Path => ({
  kind: "path",
  points,
  ...opts,
})
export const ring = (center: XY, r: number, opts: Props<Path> = {}) =>
  path(arc(center, r), { closed: true, ...opts })
export const tex = (value: string, at: XY = [480, 270], opts: Props<TextItem> = {}): TextItem => ({
  kind: "tex",
  value,
  at,
  ...opts,
})
export const label = (p: XY, value: string, opts: Props<TextItem> = {}) =>
  tex(value, p, { size: 19, prefer: "auto", ...opts })
export const text = (value: string, at: XY, opts: Props<TextItem> = {}): TextItem => ({
  kind: "text",
  value,
  at,
  ...opts,
})
export const connect = (from: string, to: string, opts: Base = {}): Link => ({
  kind: "arrow",
  from,
  to,
  ...opts,
})
export const model = (spec: Model, opts: Base = {}): Item => ({
  kind: "model",
  model: spec,
  ...opts,
})
export const progress = (t: number, c: Timing) =>
  ease(c.ease, c.duration ? (t - c.start) / c.duration : +(t >= c.start))
export function arcMix(a: XY, b: XY, t: number, theta = 0): XY {
  if (Math.abs(theta) < 1e-6 || !dist(a, b)) return mix(a, b, t)
  const d = sub(b, a),
    h = 1 / (2 * Math.tan(theta / 2)),
    c = add(mix(a, b, 0.5), scale(perp(d), h)),
    v = sub(a, c)
  return add(c, add(scale(v, Math.cos(theta * t)), scale(perp(v), Math.sin(theta * t))))
}
export function atTime(item: Primitive, t: number) {
  let alpha = item.opacity ?? 1,
    draw = 1,
    pulse = 0,
    offset: XY = [0, 0],
    origin: XY = "at" in item ? item.at : item.kind === "path" ? (item.points[0] ?? [0, 0]) : [0, 0]
  for (const e of item.effects ?? []) {
    const k = progress(t, e)
    switch (e.kind) {
      case "write":
      case "create":
        draw *= clamp(k)
        break
      case "fade":
        alpha *= 1 - clamp(k)
        break
      case "indicate":
        pulse = Math.sin(Math.PI * k)
        break
      case "move":
        if (t >= e.start) offset = sub(arcMix(add(origin, offset), e.to, k, e.pathArc), origin)
        break
    }
  }
  return { alpha, draw, pulse, offset }
}
export function redrawFrame(x: Redraw, t: number, params: Record<string, number>) {
  const [a, b] = x.range
  const k =
    x.slider && params[x.slider] != null
      ? clamp((params[x.slider] - a) / (b - a))
      : clamp(progress(t, x.timing))
  const index = (x.frames.length - 1) * k,
    i = Math.floor(index),
    f = index - i
  const left = x.frames[i],
    right = x.frames[i + 1]
  if (!right || left.length !== right.length || !f) return left
  return left.map((p, j) => {
    const q = right[j]
    if ("at" in p && "at" in q) return { ...p, at: mix(p.at, q.at, f) }
    if (p.kind === "path" && q.kind === "path" && p.points.length === q.points.length)
      return { ...p, points: p.points.map((v, n) => mix(v, q.points[n], f)) }
    return p
  })
}
export function parseTape(input: unknown): LyranimTapeV1 {
  const t = (typeof input === "string" ? JSON.parse(input) : input) as LyranimTapeV1
  if (
    t?.version !== 1 ||
    !t.title ||
    typeof t.title !== "string" ||
    !Array.isArray(t.blocks) ||
    !t.blocks.length ||
    t.blocks.length > 10000 ||
    !(t.duration > 0 && Number.isFinite(t.duration))
  )
    throw Error("Invalid LyranimTapeV1")
  if (t.theme && !Object.hasOwn(themes, t.theme)) throw Error("Unknown theme")
  const ids = new Set<string>()
  let last = -1
  for (const b of t.blocks) {
    if (
      !b.id ||
      ids.has(b.id) ||
      !Array.isArray(b.items) ||
      !(
        b.height > 0 &&
        b.height <= 50000 &&
        b.start >= 0 &&
        b.start >= last &&
        b.start <= t.duration
      )
    )
      throw Error("Invalid block " + b.id)
    ids.add(b.id)
    last = b.start
    for (const item of b.items) {
      if (!["path", "tex", "text", "arrow", "dot", "redraw", "model", "legacy", "field"].includes(item.kind))
        throw Error("Unknown item")
      if (item.color) resolve(t.theme ?? "obsidian-cinema", item.color)
      if (
        item.kind === "path" &&
        (!Array.isArray(item.points) ||
          item.points.length > 200000 ||
          item.points.some((p) => p.length !== 2 || !p.every(Number.isFinite)))
      )
        throw Error("Invalid path")
      if (
        "at" in item &&
        (!Array.isArray(item.at) || item.at.length !== 2 || !item.at.every(Number.isFinite))
      )
        throw Error("Invalid position")
      for (const e of item.effects ?? [])
        if (
          !(e.start >= 0 && e.duration >= 0 && Number.isFinite(e.start + e.duration)) ||
          (e.ease &&
            !(Array.isArray(e.ease) ? e.ease.every(Number.isFinite) : Object.hasOwn(rates, e.ease)))
        )
          throw Error("Invalid timing")
    }
  }
  for (const x of t.sliders ?? [])
    if (
      !/^[a-zA-Z][\w-]*$/.test(x.name) ||
      !(x.min <= x.value && x.value <= x.max && x.max > x.min && x.step > 0)
    )
      throw Error("Invalid slider")
  return t
}
export async function tapeBytes(t: LyranimTapeV1) {
  return (
    await new Response(
      new Response(JSON.stringify(t)).body!.pipeThrough(new CompressionStream("gzip")),
    ).arrayBuffer()
  ).byteLength
}
