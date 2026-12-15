import { type Barrier, contrast, cvdContrast } from "../layout/index.js"
import { reserveDot, reservePath } from "../layout/kinetic.js"
import { type XY, add, lerp, mix, hexMix } from "../math.js"
import {
  type Primitive,
  type Theme,
  themes,
  resolve,
  type TextItem,
  type LyranimTapeV1,
  type Block,
  type Path,
  type Stroke,
  atTime,
  pathsAt,
  progress,
  redrawFrame,
  drawnPath,
  path,
} from "../tape.js"
import { type Dock, dockPath, arrowGeometry } from "../geometry/ink.js"
import { magnify } from "../geometry/lens.js"
import { measured } from "../geometry/arc-length.js"
import { type State, expandModel } from "../models.js"
import { portableTikz } from "../adapters/lyran-ai-v6.js"

// Keep the original font size so focus never replaces a selected node.
const inverseZoom = new WeakMap<TextItem, number>()
export function textMotion(item: TextItem, pulse: number, draw: number, t: number) {
  let scale = 1
  for (const e of item.effects ?? [])
    if (e.kind === "move" && e.scale !== undefined && t >= e.start)
      scale = lerp(scale, e.scale, Math.min(1, Math.max(0, progress(t, e))))
  scale *= (1 + 0.09 * pulse) * (inverseZoom.get(item) ?? 1)
  return item.reveal === "scale" ? { scale: scale * draw, clip: 1 } : { scale, clip: draw }
}

export function cameraAt(b: Block, t: number) {
  let center: XY = [480, b.height / 2],
    zoom = Math.min(1, 540 / b.height)
  for (const cue of b.focus ?? [])
    if (t >= cue.start) {
      const k = progress(t, cue)
      center = mix(center, cue.center, k)
      zoom = lerp(zoom, cue.zoom, k)
    }
  return { zoom, x: 480 - center[0] * zoom, y: 270 - center[1] * zoom }
}
// A v6 chapter has one named palette. Resolve a private copy once per
// theme so an annotated chapter never recomputes luminance on every frame.
// Literal paint values and the original data are left intact.
type Palette = Record<string, string>
const palettes = new WeakMap<Palette, Partial<Record<Theme, Palette>>>()
function diagramColors(tape: LyranimTapeV1, theme: Theme) {
  const source = (tape.metadata?.continuity as { colors?: Palette })?.colors
  if (!source || typeof source !== "object") return
  let cached = palettes.get(source)
  if (!cached) palettes.set(source, (cached = {}))
  if (cached[theme]) return cached[theme]
  const colors = { ...source }
  const { paper, ink } = themes[theme]
  for (const [key, color] of Object.entries(colors))
    if (typeof color === "string" && /^#[\da-f]{6}$/i.test(color))
      for (let step = 1; step <= 16; step++) {
        const swatch = colors[key]
        if (Math.min(contrast(swatch, paper), ...Object.values(cvdContrast(swatch, paper))) >= 4.5)
          break
        colors[key] = hexMix(color, ink, step / 16)
      }
  return (cached[theme] = colors)
}

export function rawItems(
  tape: LyranimTapeV1,
  block: Block,
  t: number,
  state: State,
  theme: Theme,
  indices?: number[],
  cinema = true,
) {
  const raw: Primitive[] = []
  block.items.forEach((item, i) => {
    if (item.kind === "field") return
    const start = raw.length
    if (item.kind === "legacy") {
      const b = item.block
      if (b.tikz) {
        const cue = tape.cues?.find(
          (c) => c.blockId === block.id && c.action === "animate_tikz_layer",
        )
        const colors = diagramColors(tape, theme)
        raw.push(...portableTikz(b.tikz, 58, (cue?.tStartMs ?? 0) / 1000, state.params, colors))
      }
    } else if (item.kind === "model" || item.kind === "redraw") {
      const list =
        item.kind === "model"
          ? expandModel(item.model, t, state, block)
          : redrawFrame(item, t, state.params)
      for (const p of list)
        raw.push(item.effects ? { ...p, effects: [...item.effects, ...(p.effects ?? [])] } : p)
    } else raw.push(item)
    if (indices) for (let j = start; j < raw.length; j++) indices.push(i)
  })
  // A line of code also changes colour while it is indicated. Use the
  // shared raw frame so portable exports show the same active line.
  raw.forEach((p, i) => {
    if (p.kind === "text" && p.family === "mono") {
      const { pulse } = atTime(p, t)
      if (pulse > 0)
        raw[i] = {
          ...p,
          color: hexMix(
            resolve(theme, p.color),
            themes[theme].amber,
            Math.min(1, 3 * pulse),
          ) as `#${string}`,
        }
    }
  })
  const lens = block.loupe
  if (lens && t >= lens.start) {
    let { center, zoom } = lens
    for (const cue of lens.track ?? [])
      if (t >= cue.start) {
        const k = progress(t, cue)
        center = mix(center, cue.center, k)
        zoom = lerp(zoom, cue.zoom, k)
      }
    const ink: Primitive[] = []
    for (const p of raw) {
      const { draw, offset, alpha } = atTime(p, t)
      if (draw <= 0 || alpha <= 0) continue
      if (p.kind === "path")
        for (const q of pathsAt(p, t))
          ink.push({ ...q, ...drawnPath(q, draw, offset), opacity: alpha })
      if (p.kind === "dot")
        ink.push({
          ...p,
          effects: undefined,
          opacity: alpha,
          radius: (p.radius ?? 5) * draw,
          at: (!p.constrained && p.id && state.points[p.id]) || add(p.at, offset),
        })
    }
    magnify(
      ink,
      center,
      lens.at,
      lens.radius,
      zoom,
      (p) => {
        raw.push(p)
        indices?.push(-1)
      },
      true,
    )
  }
  if (cinema && block.focus?.length) {
    const { x, y, zoom } = cameraAt(block, t)
    const point = ([a, b]: XY): XY => [(a - x) / zoom, (b - y) / zoom]
    raw.forEach((p, i) => {
      if (!p.fixedInFrame) return
      const effects = p.effects?.map((e) => (e.kind === "move" ? { ...e, to: point(e.to) } : e))
      if (p.kind === "path")
        raw[i] = { ...p, points: p.points.map(point), width: (p.width ?? 2.5) / zoom, effects }
      if (p.kind === "text" || p.kind === "tex") {
        const q = { ...p, at: point(p.at), effects }
        inverseZoom.set(q, 1 / zoom)
        raw[i] = q
      }
    })
  }
  return raw
}
export function positionedPath(q: Path, offset: XY, docks: Map<string, Dock>) {
  let p = offset[0] || offset[1] ? { ...q, ...drawnPath(q, 1, offset) } : q
  if (p.dock)
    p = {
      ...p,
      cubics: undefined,
      ...dockPath(p, docks.get(p.dock.from ?? ""), docks.get(p.dock.to ?? ""), p.dock.pad),
    }
  return p
}
/** A partial closed stroke has no closing chord. Fade the complete
 * silhouette independently so SVG and TikZ never invent that edge.
 * Retain its filter throughout the reveal. Switching the glow on when
 * the stroke closes would brighten every interior pixel at once.
 * Keep the layers independent at rest too, since blur after merging
 * differs from merging two blurred strokes, especially below unit alpha. */
export function paintLayers(p: Path, k: number, paint: (q: Path, draw: number) => void) {
  if (p.fill && k > 0 && (k < 1 || p.arrow || p.glow)) {
    paint(
      {
        ...p,
        width: 0,
        arrow: false,
        fillOpacity: (p.fillOpacity ?? 1) * k * k * (3 - 2 * k),
      },
      1,
    )
    if (p.width === 0) return
    p = { ...p, fill: undefined, ball: undefined }
  }
  if (!p.arrow || p.points.length < 2 || k <= 0) return paint(p, k)
  const { shaft, heads, width } = arrowGeometry(
    drawnPath(p, k),
    p.width ?? 2.5,
    p.tip,
    p.arrow === "both",
  )
  if (shaft.points.length < 2) return
  paint({ ...p, cubics: undefined, closed: false, ...shaft, width, arrow: false }, 1)
  for (const { points, filled } of heads)
    paint(
      path(points, {
        width: filled ? 0 : width,
        color: p.color,
        closed: filled,
        fill: filled ? (p.color ?? "ink") : undefined,
        glow: filled && k < 1,
      }),
      1,
    )
}

/** Separate placement envelopes from the actual, possibly incomplete ink
 * passed to the auditor. Seek order must never affect a label's position. */
export function layoutInk(raw: Primitive[], t: number, state: State, docks: Map<string, Dock>) {
  const ink: Barrier[] = []
  for (const p of raw) {
    if (p.kind !== "path" && p.kind !== "dot") continue
    const { alpha, offset } = atTime(p, t)
    if (!alpha) continue
    if (p.kind === "dot") {
      const point = !p.constrained && p.id && state.points[p.id]
      reserveDot(ink, p, point || add(p.at, offset), !point)
    } else for (const q of pathsAt(p, t)) reservePath(ink, positionedPath(q, offset, docks))
  }
  return ink
}
export function strokeAt(tape: LyranimTapeV1, s: Stroke, t: number) {
  const c = tape.cues?.find((c) => c.strokeId === s.id)
  const from = (c?.tStartMs ?? 0) / 1000,
    to = (c?.tEndMs ?? 0) / 1000
  const k = !c || t >= to ? 1 : t <= from ? 0 : (t - from) / (to - from)
  if (!k || !s.points.length) return
  const points = s.points.map((p): XY => [p.localX, p.localY])
  return path(k === 1 ? points : measured({ points }).draw(k), {
    color: s.color as `#${string}`,
    width: s.width,
  })
}
export function atAnchor(p: XY, offset: XY, w: number, align?: string): XY {
  return add(add(p, offset), [align === "left" ? w / 2 : align === "right" ? -w / 2 : 0, 0])
}
