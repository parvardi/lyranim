import { DPTable, TreeStepDiff, stepIndex, type StepSource } from "./discrete/steps.js"
import { validPoint, validId } from "./guards.js"
import { validateStructure } from "./science/molecules.js"
import { validateProbability } from "./science/probability.js"
import { validateRouting } from "./science/attention.js"
import { odeSystems } from "./science/ode.js"
import { unit3, dot3, cross3 } from "./geometry/index.js"
import type { ArrowTip } from "./geometry/ink.js"
import { type XY, inside, clamp, mix, arc, dist, add, sub, scale, perp } from "./math.js"
import {
  type Curve,
  type PathGeometry,
  type Cubic,
  isCubicChain,
  flattenCubics,
  measured,
} from "./geometry/arc-length.js"
import { morphComponents } from "./morph/optical-morph.js"
import { ease, type Ease, rates } from "./easing.js"
import { type FieldMotion, validateField, validatePalette } from "./science/fields.js"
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
type Paint = keyof (typeof themes)[Theme] | `#${string}`
export type Color = Paint | { dark: Paint; light: Paint }
export function resolve(theme: Theme, color: Color = "ink") {
  if (
    typeof color !== "string" &&
    (!color ||
      ![color.dark, color.light].every(
        (p) =>
          typeof p === "string" && (/^#[\da-f]{6}$/i.test(p) || Object.hasOwn(themes[theme], p)),
      ))
  )
    throw Error("Invalid dual-theme paint")
  const key =
    typeof color === "string" ? color : theme === "obsidian-cinema" ? color.dark : color.light
  if (/^#[\da-f]{6}$/i.test(key)) return key
  if (!Object.hasOwn(themes[theme], key)) throw Error("Unknown paint " + key)
  return themes[theme][key as keyof (typeof themes)[Theme]]
}
export type Timing = { start: number; duration: number; ease?: Ease }
export type Effect = Timing &
  (
    | { kind: "write" | "create" | "indicate" | "fade" }
    | { kind: "along"; route: PathGeometry }
    | { kind: "morph"; to: PathGeometry[]; pointwise?: boolean }
    | { kind: "move"; to: XY; pathArc?: number; scale?: number }
    | {
        kind: "match"
        tex: string
        pathArc?: number
        trail?: boolean
        unmatched?: "scale" | "fade"
        highlight?: string[]
        sourceSpan?: SourceSpan
        substitutions?: Record<string, string>
      }
    | { kind: "cancel"; ids: string[] }
  )
export type SourceSpan = { start: number; end: number }
export type Base = {
  /** Keep a label or straight rule in cinema coordinates under camera focus. */
  fixedInFrame?: boolean
  sourceSpan?: SourceSpan
  id?: string
  color?: Color
  opacity?: number
  effects?: Effect[]
  glow?: boolean
}
export type Dot = Base & {
  kind: "dot"
  at: XY
  radius?: number
  draggable?: boolean
  constrained?: boolean
}
export type Path = Base & {
  kind: "path"
  points: XY[]
  cubics?: Cubic[]
  width?: number
  closed?: boolean
  fill?: Color
  ball?: boolean
  fillOpacity?: number
  dash?: string
  arrow?: boolean | "both"
  tip?: ArrowTip
  dock?: { from?: string; to?: string; pad?: number }
}
export type ProofReason = {
  title: string
  body?: string
  tex?: string
  lean?: string
  lines?: { start: number; end: number }
}
export type TextItem = Base & {
  reason?: ProofReason
  kind: "text" | "tex"
  value: string
  at: XY
  size?: number
  weight?: number
  tracking?: number
  reveal?: "wipe" | "scale"
  prefer?: "auto" | "avoid"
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
  /** Hold one complete snapshot per interval without interpolating cells or edges. */
  discrete?: boolean
  slider?: string
  range: XY
  timing: Timing
}
export type ColorField = Base & {
  kind: "field"
  at: XY
  width: number
  height: number
  rows: string[][]
  evolution?: FieldMotion
}
export type Item =
  | ColorField
  | Primitive
  | Redraw
  | (Base & { kind: "model"; model: Model })
  | (Base & { kind: "legacy"; block: LegacyBlock })
export type Slider = {
  blockId?: string
  name: string
  min: number
  max: number
  step: number
  value: number
  label?: string
}
export type Stroke = LegacyStroke
/** A named scene time, in seconds. Independent of legacy chapter cues. */
export type TimelineCue = { id: string; time: number }
type CameraPose = { center: XY; zoom: number }
export type Loupe = CameraPose & {
  at: XY
  radius: number
  start: number
  track?: (Timing & CameraPose)[]
}
export type Block = {
  id: string
  start: number
  height: number
  items: Item[]
  title?: string
  focus?: (Timing & CameraPose)[]
  loupe?: Loupe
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
  timeline?: TimelineCue[]
  metadata?: Record<string, unknown>
}
type Props<T> = Omit<T, "kind" | "at" | "value" | "points">
export const dotAt = (at: XY, opts: Props<Dot> = {}): Dot => ({ kind: "dot", at, ...opts })
export const path = (points: Curve, opts: Props<Path> = {}): Path =>
  isCubicChain(points)
    ? { kind: "path", points: flattenCubics(points), cubics: points, ...opts }
    : { kind: "path", points, ...opts }
export const ring = (center: XY, r: number, opts: Props<Path> = {}) =>
  path(arc(center, r), { closed: true, ...opts })
/** Make selectable math at [x, y] in logical pixels. Omit dollar signs. */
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
export function progress(t: number, c: Timing) {
  if (!c.duration) return ease(c.ease, +(t >= c.start))
  // Remove cancellation noise from the shared classroom clock. Snap only
  // differences within floating-point error of a whole nanosecond.
  const elapsed = t - c.start
  const ns = Math.round(elapsed * 1e9) / 1e9
  const tolerance = 4 * Number.EPSILON * Math.max(Math.abs(t), c.start)
  return ease(c.ease, (Math.abs(ns - elapsed) <= tolerance ? ns : elapsed) / c.duration)
}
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
        // Evaluate about the nearer endpoint so the final pulse is exactly zero.
        if (t >= e.start && t <= e.start + e.duration)
          pulse = Math.sin(Math.PI * Math.min(k, 1 - k))
        break
      case "along":
        if (t >= e.start) offset = sub(measured(e.route).pointAt(k), origin)
        break
      case "move":
        if (t >= e.start) offset = sub(arcMix(add(origin, offset), e.to, k, e.pathArc), origin)
        break
    }
  }
  return { alpha, draw, pulse, offset }
}
const plans = new WeakMap<object, WeakMap<object, ReturnType<typeof morphComponents>>>()
function morphAt(key: object, next: object, a: PathGeometry[], b: PathGeometry[], t: number) {
  let map = plans.get(key)
  if (!map) plans.set(key, (map = new WeakMap()))
  let plan = map.get(next)
  if (!plan) map.set(next, (plan = morphComponents(a, b)))
  return plan(t)
}
export function pathsAt(item: Path, t: number): Path[] {
  let source: PathGeometry[] = [item],
    key: object = item
  for (const e of item.effects ?? []) {
    if (e.kind !== "morph" || t < e.start) continue
    const k = clamp(progress(t, e))
    // Matrix animation preserves the correspondence of the supplied vertices,
    // including reflections and singular intermediate maps.
    if (k < 1 && e.pointwise) {
      const p = source[0],
        target = e.to[0]
      if (source.length !== 1 || p.points.length !== target.points.length)
        throw Error("Incompatible linear map")
      return [
        {
          ...item,
          closed: p.closed,
          cubics: undefined,
          points: p.points.map((q, i) => mix(q, target.points[i], k)),
        },
      ]
    }
    if (k < 1)
      return morphAt(key, e, source, e.to, k).map((g) => ({
        ...item,
        cubics: undefined,
        closed: false,
        ...g,
      }))
    source = e.to
    key = e
  }
  return key === item
    ? [item]
    : source.map((g) => ({ ...item, cubics: undefined, closed: false, ...g }))
}
/** Geometry used by the player, hit tests, pen tip and vector export. */
export function drawnPath(p: Path, k: number, offset: XY = [0, 0]): PathGeometry {
  let points = p.points,
    cubics = p.cubics
  if (k < 1 && points.length) {
    const metric = measured(p)
    cubics = cubics ? metric.prefix(k) : undefined
    points = cubics?.length ? flattenCubics(cubics) : metric.draw(k)
  }
  if (offset[0] || offset[1]) {
    points = points.map((q) => add(q, offset))
    cubics = cubics?.map((c) => c.map((q) => add(q, offset)) as Cubic)
  }
  return { points, cubics, closed: k >= 1 && p.closed }
}
export function redrawFrame(x: Redraw, t: number, params: Record<string, number>) {
  const [a, b] = x.range
  const manual = !!x.slider && a !== b && Object.hasOwn(params, x.slider)
  const k = manual ? clamp((params[x.slider!] - a) / (b - a)) : clamp(progress(t, x.timing))
  if (x.discrete) return x.frames[stepIndex(x.frames.length, k, manual)]
  const index = (x.frames.length - 1) * k,
    i = Math.floor(index),
    f = index - i
  const left = x.frames[i],
    right = x.frames[i + 1]
  if (!right || !f) return left
  if (left.length !== right.length) {
    if (
      left.length &&
      right.length &&
      left.every((p): p is Path => p.kind === "path" && p.points.length > 0) &&
      right.every((p): p is Path => p.kind === "path" && p.points.length > 0)
    )
      return morphAt(left, right, left, right, f).map((p, i) => ({
        ...(left[i] ?? right[i]),
        cubics: undefined,
        closed: false,
        ...p,
      }))
    return left
  }
  return left.map((p, j) => {
    const q = right[j]
    if ("at" in p && "at" in q) return { ...p, at: mix(p.at, q.at, f) }
    if (
      p.kind === "path" &&
      q.kind === "path" &&
      p.points.length &&
      q.points.length &&
      (p.points.length !== q.points.length || !!p.closed !== !!q.closed || p.cubics || q.cubics)
    )
      return { ...p, cubics: undefined, closed: false, ...morphAt(p, q, [p], [q], f)[0] }
    if (p.kind === "path" && q.kind === "path" && p.points.length === q.points.length)
      return { ...p, points: p.points.map((v, n) => mix(v, q.points[n], f)) }
    return p
  })
}
function validGeometry(p: PathGeometry) {
  return (
    !!p &&
    Array.isArray(p.points) &&
    p.points.length <= 200000 &&
    p.points.every(validPoint) &&
    (p.closed === undefined || typeof p.closed === "boolean") &&
    (p.cubics === undefined ||
      (Array.isArray(p.cubics) &&
        p.cubics.length > 0 &&
        p.cubics.length <= 50000 &&
        p.cubics.every(
          (c, i) =>
            Array.isArray(c) &&
            c.length === 4 &&
            c.every(validPoint) &&
            (!i || dist(c[0], p.cubics![i - 1][3]) < 1e-7),
        ) &&
        p.points.length >= 2 &&
        dist(p.points[0], p.cubics[0][0]) < 1e-7 &&
        dist(p.points.at(-1)!, p.cubics.at(-1)![3]) < 1e-7))
  )
}
function validBounds(b: unknown) {
  return (
    Array.isArray(b) && b.length === 4 && b.every(Number.isFinite) && b[0] < b[1] && b[2] < b[3]
  )
}
function unitInterval(x: number) {
  return Number.isFinite(x) && x >= 0 && x <= 1
}
function timing(c: Timing) {
  if (
    !(c.start >= 0 && c.duration >= 0 && Number.isFinite(c.start + c.duration)) ||
    (c.ease != null &&
      !(Array.isArray(c.ease)
        ? c.ease.length >= 2 && c.ease.length <= 64 && c.ease.every(Number.isFinite)
        : Object.hasOwn(rates, c.ease)))
  )
    throw Error("Invalid timing")
}
function validate(item: Item, nested = false) {
  const known = ["path", "tex", "text", "arrow", "dot"]
  if (!(nested ? known : [...known, "redraw", "model", "legacy", "field"]).includes(item.kind))
    throw Error("Unknown item")
  if (
    item.sourceSpan &&
    (!Number.isInteger(item.sourceSpan.start) ||
      !Number.isInteger(item.sourceSpan.end) ||
      item.sourceSpan.start < 0 ||
      item.sourceSpan.end < item.sourceSpan.start)
  )
    throw Error("Invalid source range")
  if (
    "fixedInFrame" in item &&
    item.fixedInFrame !== undefined &&
    (typeof item.fixedInFrame !== "boolean" ||
      (item.fixedInFrame &&
        (!(
          item.kind === "text" ||
          item.kind === "tex" ||
          (item.kind === "path" && !item.cubics && !item.dock)
        ) ||
          item.effects?.some((e) => e.kind === "morph" || e.kind === "along"))))
  )
    throw Error("Invalid fixed item")
  if (item.color !== undefined) resolve("obsidian-cinema", item.color)
  if (
    (item.kind === "dot" || item.kind === "text" || item.kind === "tex" || item.kind === "field") &&
    !validPoint(item.at)
  )
    throw Error("Invalid position")
  if (item.opacity !== undefined && !unitInterval(item.opacity)) throw Error("Invalid opacity")
  if (item.kind === "tex" || item.kind === "text") {
    const r = item.reason
    if (
      r !== undefined &&
      (!r ||
        typeof r.title !== "string" ||
        !r.title.trim() ||
        r.title.length > 512 ||
        [r.body, r.tex, r.lean].some(
          (v) => v !== undefined && (typeof v !== "string" || v.length > 8192),
        ) ||
        (r.lines !== undefined &&
          (!Number.isSafeInteger(r.lines.start) ||
            r.lines.start < 1 ||
            !Number.isSafeInteger(r.lines.end) ||
            r.lines.end < r.lines.start)))
    )
      throw Error("Invalid justification")
    if (
      typeof item.value !== "string" ||
      item.value.length > 8192 ||
      (item.size !== undefined &&
        !(Number.isFinite(item.size) && item.size > 0 && item.size <= 4096)) ||
      (item.tracking !== undefined && !Number.isFinite(item.tracking)) ||
      (item.weight !== undefined && !Number.isFinite(item.weight)) ||
      (item.gap !== undefined && !(Number.isFinite(item.gap) && item.gap >= 0)) ||
      (item.reveal !== undefined && !["wipe", "scale"].includes(item.reveal)) ||
      (item.prefer !== undefined && !["avoid", "auto"].includes(item.prefer)) ||
      (item.align !== undefined && !["left", "center", "right"].includes(item.align)) ||
      (item.family !== undefined && !["serif", "sans", "mono"].includes(item.family))
    )
      throw Error("Invalid text")
    if (item.normal && !validPoint(item.normal)) throw Error("Invalid normal")
  }
  if (item.kind === "path") {
    if (
      !validGeometry(item) ||
      (item.width !== undefined &&
        !(Number.isFinite(item.width) && item.width >= 0 && item.width <= 4096)) ||
      (item.fillOpacity !== undefined && !unitInterval(item.fillOpacity))
    )
      throw Error("Invalid path")
    if (item.tip != null && !["stealth", "latex", "mapsto", "hook", "twohead"].includes(item.tip))
      throw Error("Invalid arrow tip")
    if (
      item.dock &&
      ((item.dock.from != null && !validId(item.dock.from)) ||
        (item.dock.to != null && !validId(item.dock.to)) ||
        (item.dock.pad != null && !(Number.isFinite(item.dock.pad) && item.dock.pad >= 0)))
    )
      throw Error("Invalid docking")
    if (item.ball !== undefined && (typeof item.ball !== "boolean" || !item.fill))
      throw Error("Ball shading requires fill")
    if (item.fill !== undefined) resolve("obsidian-cinema", item.fill)
    if (item.dash && !/^[0-9., ]{1,100}$/.test(item.dash)) throw Error("Invalid dash pattern")
  }
  if (
    item.kind === "dot" &&
    ((item.draggable && !item.id) ||
      (item.constrained !== undefined && typeof item.constrained !== "boolean") ||
      (item.radius !== undefined &&
        !(Number.isFinite(item.radius) && item.radius > 0 && item.radius < 50000)))
  )
    throw Error("Invalid point or missing handle ID")
  if (item.kind === "arrow" && (!validId(item.from) || !validId(item.to)))
    throw Error("Invalid dependency ID")
  if (
    item.kind === "field" &&
    (!(item.width > 0 && item.height > 0 && Number.isFinite(item.width + item.height)) ||
      !Array.isArray(item.rows) ||
      item.rows.length < 2 ||
      item.rows.length > (item.evolution ? 257 : 256) ||
      item.rows.some(
        (row) =>
          !Array.isArray(row) ||
          row.length !== item.rows[0].length ||
          row.length < 2 ||
          row.length > (item.evolution ? 257 : 256) ||
          row.some((c) => typeof c !== "string" || !/^#[a-f0-9]{6}$/i.test(c)),
      ))
  )
    throw Error("Invalid field")
  if (item.kind === "field" && item.evolution !== undefined) {
    const m = item.evolution
    timing(m.timing)
    validateField(m)
    if (
      !validPoint(m.limits) ||
      m.initial.length + 1 !== item.rows.length ||
      m.initial[0].length + 1 !== item.rows[0].length ||
      (m.slider !== undefined && !validId(m.slider))
    )
      throw Error("Incompatible evolution")
    validatePalette(m)
  }
  if (item.kind === "model") {
    const m = item.model
    timing(m.timing)
    if (
      !validPoint(m.center) ||
      !(m.scale > 0 && Number.isFinite(m.scale)) ||
      (m.range && !validPoint(m.range))
    )
      throw Error("Invalid model coordinates")
    if ("camera" in m || "end" in m) {
      for (const view of [m.camera, m.end])
        if (
          view &&
          ([view.phi, view.theta, view.gamma, view.focal].some(
            (x) => x !== undefined && !Number.isFinite(x),
          ) ||
            (view.focal !== undefined && view.focal <= 0) ||
            (view.projection !== undefined &&
              !["perspective", "orthographic"].includes(view.projection)))
        )
          throw Error("Invalid 3D camera")
    }
    switch (m.type) {
      case "locus": {
        const v = m.meter
        if (
          !Array.isArray(m.points) ||
          m.points.length < 2 ||
          m.points.length > 4096 ||
          !m.points.every(validPoint) ||
          (m.slider !== undefined && !validId(m.slider)) ||
          (m.label !== undefined &&
            (typeof m.label !== "string" || !m.label || m.label.length > 256)) ||
          (v !== undefined &&
            (!v ||
              !Number.isFinite(v.target) ||
              (v.tolerance !== undefined && !(v.tolerance >= 0 && Number.isFinite(v.tolerance))) ||
              (v.at !== undefined && !validPoint(v.at)) ||
              (v.values !== undefined &&
                (!Array.isArray(v.values) ||
                  v.values.length !== m.points.length ||
                  !v.values.every(Number.isFinite)))))
        )
          throw Error("Invalid locus")
        break
      }
      case "olympiad":
        if (
          !["euler", "symmedian", "radical", "inversion", "cyclic", "convex"].includes(
            m.construction,
          ) ||
          (m.handle !== undefined &&
            (!validId(m.handle) || !["cyclic", "convex"].includes(m.construction)))
        )
          throw Error("Invalid construction")
        break
      case "inequality":
        if (
          !Array.isArray(m.samples) ||
          m.samples.length < 2 ||
          m.samples.length > 4096 ||
          m.samples.some(
            (p, i) =>
              !Array.isArray(p) ||
              p.length !== 3 ||
              !p.every(Number.isFinite) ||
              p[1] > p[2] ||
              (i > 0 && p[0] <= m.samples[i - 1][0]),
          )
        )
          throw Error("Invalid envelope")
        break
      case "lattice":
        if (!Number.isInteger(m.modulus) || m.modulus < 2 || m.modulus > 120)
          throw Error("Invalid modulus")
        break
      case "crystal":
      case "molecule":
        validateStructure(m.structure, { ...m, cell: m.cell ?? m.type === "crystal" })
        if (m.structure.atoms.length > 4096 || m.structure.bonds.length > 8192)
          throw Error("Molecular model too large")
        break
      case "markov":
      case "density":
        validateProbability(m)
        break
      case "attention":
      case "tensor":
        validateRouting(m)
        break
      case "signal":
        validateField(m)
        if (m.initial.length !== 1 || !Number.isFinite(m.span) || m.span <= 0)
          throw Error("Invalid signal")
        resolve("obsidian-cinema", m.color)
        break
      case "fourier": {
        const n = m.samples ?? 512
        if (
          !Number.isInteger(m.harmonics) ||
          m.harmonics < 1 ||
          m.harmonics > 1024 ||
          !Number.isInteger(n) ||
          n < 2 ||
          n > 8192 ||
          (m.circles !== undefined &&
            !(Number.isInteger(m.circles) && m.circles >= 0 && m.circles <= 1024)) ||
          !Array.isArray(m.contours) ||
          !m.contours.length ||
          m.contours.length > 128 ||
          m.contours.some(
            (line) =>
              !Array.isArray(line) ||
              line.length < 2 ||
              line.length > 65536 ||
              !line.every(validPoint),
          ) ||
          m.contours.length * n * Math.min(m.harmonics, n) > 16000000
        )
          throw Error("Invalid Fourier contours")
        if (m.color !== undefined) resolve("obsidian-cinema", m.color)
        break
      }
      case "ode": {
        const f = m.system,
          dim = f === "lorenz" ? 3 : 2
        if (
          typeof f === "string"
            ? !Object.hasOwn(odeSystems, f)
            : !f ||
              !validBounds(f.bounds) ||
              !Array.isArray(f.vectors) ||
              f.vectors.length < 2 ||
              f.vectors.length > 129 ||
              f.vectors.some(
                (row) =>
                  !Array.isArray(row) ||
                  row.length < 2 ||
                  row.length > 129 ||
                  row.length !== f.vectors[0].length ||
                  !row.every(validPoint),
              )
        )
          throw Error("Invalid differential system")
        if (
          !Array.isArray(m.initial) ||
          m.initial.length !== dim ||
          !m.initial.every(Number.isFinite) ||
          !(Number.isFinite(m.horizon) && m.horizon > 0) ||
          (m.parameters !== undefined &&
            (!Array.isArray(m.parameters) ||
              m.parameters.length > 4 ||
              !m.parameters.every(Number.isFinite))) ||
          (m.handle !== undefined && !validId(m.handle)) ||
          (m.origin !== undefined && !validPoint(m.origin)) ||
          (m.bounds !== undefined && !validBounds(m.bounds)) ||
          (m.samples !== undefined &&
            !(Number.isInteger(m.samples) && m.samples > 0 && m.samples < 50000))
        )
          throw Error("Invalid trajectory")
        const bounds = m.bounds ?? (typeof f === "string" ? undefined : f.bounds)
        if (bounds && !inside([m.initial[0], m.initial[dim - 1]], bounds))
          throw Error("Initial state outside phase window")
        if (
          typeof f !== "string" &&
          bounds &&
          (!inside([bounds[0], bounds[2]], f.bounds) || !inside([bounds[1], bounds[3]], f.bounds))
        )
          throw Error("Trajectory outside sampled field")
        if (m.color !== undefined) resolve("obsidian-cinema", m.color)
        break
      }
      case "sphere": {
        if (
          !["medians", "polar", "lunes", "triangle"].includes(m.construction) ||
          !Array.isArray(m.vertices) ||
          m.vertices.length !== 3 ||
          m.vertices.some((p) => !Array.isArray(p) || p.length !== 3 || !p.every(Number.isFinite))
        )
          throw Error("Invalid spherical construction")
        const [a, b, c] = m.vertices.map(unit3)
        if (Math.abs(dot3(a, cross3(b, c))) < 1e-14) throw Error("Degenerate spherical triangle")
        if (
          [m.camera, m.end].some(
            (v) => v?.projection === "perspective" && (v.focal ?? m.camera?.focal ?? 6) <= 1,
          )
        )
          throw Error("Eye inside sphere")
        break
      }
      case "tusi":
      case "stereographic":
        if (m.turns !== undefined && !Number.isFinite(m.turns))
          throw Error("Invalid angular velocity")
        if (m.type === "tusi" && m.spatial !== undefined && typeof m.spatial !== "boolean")
          throw Error("Invalid spatial setting")
        if (
          m.type === "stereographic" &&
          m.point !== undefined &&
          (!validPoint(m.point) || !(Math.hypot(...m.point) > 0))
        )
          throw Error("Invalid projection point")
        break
      case "honeycomb": {
        const { p, q, layers = 2 } = m
        if (
          !Number.isInteger(p) ||
          !Number.isInteger(q) ||
          p < 3 ||
          q < 3 ||
          p > 128 ||
          q > 1024 ||
          (p - 2) * (q - 2) <= 4 ||
          !Number.isInteger(layers) ||
          layers < 0 ||
          layers > 12 ||
          (m.rotation !== undefined && !Number.isFinite(m.rotation)) ||
          (m.target && (!validPoint(m.target) || Math.hypot(...m.target) >= 1))
        )
          throw Error("Invalid hyperbolic tiling")
        break
      }
      case "tikz":
        if (
          typeof m.source !== "string" ||
          !m.source.trim() ||
          m.source.length > 250000 ||
          !(m.timing.duration > 0) ||
          (m.defaults && !Object.values(m.defaults).every(Number.isFinite))
        )
          throw Error("Invalid TikZ model")
        break
      case "walk":
        if (m.color !== undefined) resolve("obsidian-cinema", m.color)
        if (
          (m.rim !== undefined && typeof m.rim !== "boolean") ||
          !m.points.length ||
          m.points.length > 200000 ||
          !m.points.every(validPoint)
        )
          throw Error("Invalid walk")
        break
      case "triangle":
        if (
          (m.staged !== undefined && typeof m.staged !== "boolean") ||
          m.vertices.length !== 3 ||
          !m.vertices.every(validPoint) ||
          (m.bounds !== undefined && !validBounds(m.bounds)) ||
          (m.handles !== undefined &&
            (m.handles.length !== 3 ||
              new Set(m.handles).size !== 3 ||
              !m.handles.every((x) => typeof x === "string" && x.length > 0)))
        )
          throw Error("Expected three vertices")
        break
      case "sums":
        if (
          !["bell", "sine", "square"].includes(m.curve) ||
          !["left", "right", "midpoint", "trapezoid", "lower", "upper"].includes(m.method) ||
          (m.stretch !== undefined && !Number.isFinite(m.stretch)) ||
          (m.readout !== undefined && !validPoint(m.readout)) ||
          !validPoint(m.domain) ||
          m.domain[0] >= m.domain[1]
        )
          throw Error("Invalid sum")
        break
      case "conformal":
        if (
          !["reciprocal", "exp", "log", "square"].includes(m.map) ||
          !validBounds(m.domain) ||
          (m.output !== undefined && !validBounds(m.output)) ||
          (m.divisions !== undefined &&
            !(Number.isInteger(m.divisions) && m.divisions > 0 && m.divisions <= 512))
        )
          throw Error("Invalid conformal map")
        break
      case "linear":
        if (
          m.matrix.length !== 2 ||
          !m.matrix.every(validPoint) ||
          (m.domain !== undefined && !validBounds(m.domain)) ||
          (m.warp !== undefined && !Number.isFinite(m.warp))
        )
          throw Error("Expected 2 by 2 matrix")
        break
      case "phasors":
        if (
          !Number.isFinite(m.sigma) ||
          (m.readout !== undefined && !validPoint(m.readout)) ||
          !(Number.isInteger(m.n) && m.n > 0 && m.n <= 4096)
        )
          throw Error("Invalid Dirichlet sum")
        break
      case "mesh":
        if (Array.isArray(m.shape)) {
          if (
            m.shape.length > 50000 ||
            m.shape.some(
              (f) =>
                f.vertices.length < 3 ||
                f.vertices.some((v) => v.length !== 3 || !v.every(Number.isFinite)) ||
                !/^#[\da-f]{6}$/i.test(f.color) ||
                (f.wire !== undefined && !/^#[\da-f]{6}$/i.test(f.wire)),
            )
          )
            throw Error("Invalid mesh")
        } else if (!["saddle", "torus", "wave", "crystal"].includes(m.shape))
          throw Error("Unknown surface")
        break
      default:
        throw Error("Unknown model")
    }
  }
  if (item.kind === "redraw") {
    timing(item.timing)
    if (
      !validPoint(item.range) ||
      !item.frames.length ||
      item.frames.length > 10001 ||
      (item.discrete !== undefined && typeof item.discrete !== "boolean")
    )
      throw Error("Invalid redraw track")
    for (const frame of item.frames) for (const p of frame) validate(p, true)
  }
  let contour = item.kind === "path" ? item.points.length : 0
  for (const e of item.effects ?? []) {
    timing(e)
    if (
      ![
        "create",
        "write",
        "move",
        "along",
        "morph",
        "match",
        "fade",
        "indicate",
        "cancel",
      ].includes(e.kind)
    )
      throw Error("Unknown effect")
    if (e.kind === "along" && (!validGeometry(e.route) || !e.route.points.length))
      throw Error("Invalid motion route")
    if (
      e.kind === "morph" &&
      (item.kind !== "path" ||
        !item.points.length ||
        !Array.isArray(e.to) ||
        !e.to.length ||
        e.to.length > 256 ||
        !e.to.every((p) => validGeometry(p) && p.points.length) ||
        (e.pointwise !== undefined &&
          (typeof e.pointwise !== "boolean" ||
            (e.pointwise && (e.to.length !== 1 || e.to[0].points.length !== contour)))))
    )
      throw Error("Invalid morph")
    if (e.kind === "morph") contour = e.to.length === 1 ? e.to[0].points.length : 0
    if (
      e.kind === "move" &&
      (!validPoint(e.to) ||
        (e.scale !== undefined &&
          (!(e.scale > 0 && Number.isFinite(e.scale)) ||
            (item.kind !== "text" && item.kind !== "tex"))))
    )
      throw Error("Invalid motion")
    if (
      "pathArc" in e &&
      e.pathArc !== undefined &&
      (!Number.isFinite(e.pathArc) || Math.abs(e.pathArc) >= Math.PI * 2)
    )
      throw Error("Arc must be shorter than one turn")
    if (
      e.kind === "match" &&
      ((e.unmatched !== undefined && e.unmatched !== "fade" && e.unmatched !== "scale") ||
        (e.trail != null && typeof e.trail !== "boolean") ||
        (e.highlight !== undefined &&
          (!Array.isArray(e.highlight) ||
            e.highlight.length > 1024 ||
            !e.highlight.every(validId))) ||
        (e.sourceSpan !== undefined &&
          (!Number.isSafeInteger(e.sourceSpan.start) ||
            e.sourceSpan.start < 0 ||
            !Number.isSafeInteger(e.sourceSpan.end) ||
            e.sourceSpan.end < e.sourceSpan.start)) ||
        (e.substitutions != null &&
          (typeof e.substitutions !== "object" ||
            Array.isArray(e.substitutions) ||
            Object.keys(e.substitutions).length > 128 ||
            Object.entries(e.substitutions).some(
              ([k, v]) => !k || k.length > 256 || typeof v !== "string" || !v || v.length > 256,
            ))))
    )
      throw Error("Invalid substitutions")
    if (
      e.kind === "match" &&
      (item.kind !== "tex" || typeof e.tex !== "string" || e.tex.length > 8192)
    )
      throw Error("Missing target math")
    if (
      e.kind === "cancel" &&
      (item.kind !== "tex" || !Array.isArray(e.ids) || !e.ids.length || !e.ids.every(validId))
    )
      throw Error("Invalid cancellation")
  }
}

export function parseTape(input: unknown): LyranimTapeV1 {
  const t = (typeof input === "string" ? JSON.parse(input) : input) as LyranimTapeV1
  if (
    t?.version !== 1 ||
    typeof t.title !== "string" ||
    !t.title.trim() ||
    !Array.isArray(t.blocks) ||
    !t.blocks.length ||
    t.blocks.length > 10000 ||
    !(t.duration > 0 && Number.isFinite(t.duration))
  )
    throw Error("Invalid LyranimTapeV1")
  if (t.theme !== undefined && !Object.hasOwn(themes, t.theme)) throw Error("Unknown theme")
  const ids = new Set<string>()
  if (t.timeline !== undefined) {
    if (!Array.isArray(t.timeline) || t.timeline.length > 10000) throw Error("Invalid timeline")
    const named = new Set<string>()
    let prev = 0
    for (const c of t.timeline) {
      if (
        !validId(c?.id) ||
        named.has(c.id) ||
        !Number.isFinite(c.time) ||
        c.time < prev ||
        c.time > t.duration
      )
        throw Error("Invalid or duplicate timeline cue")
      named.add(c.id)
      prev = c.time
    }
  }
  let last = -1
  let blocks: Block[] | undefined
  for (const [index, b] of t.blocks.entries()) {
    if (
      !b.id ||
      typeof b.id !== "string" ||
      ids.has(b.id) ||
      !Array.isArray(b.items) ||
      !Number.isFinite(b.height) ||
      !Number.isFinite(b.start) ||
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
    if (b.items.length > 100000) throw Error("Too many items")
    let expanded: Item[] | undefined
    for (let j = 0; j < b.items.length; j++) {
      let item = b.items[j]
      if (item.kind === "redraw" && "steps" in item) {
        const { steps, ...base } = item as Redraw & { steps: StepSource }
        if (
          item.frames !== undefined ||
          !steps ||
          Object.hasOwn(steps, "tables") === Object.hasOwn(steps, "trees")
        )
          throw Error("Invalid steps")
        item = {
          ...base,
          ...("tables" in steps ? DPTable(steps.tables, steps) : TreeStepDiff(steps.trees, steps)),
        }
        ;(expanded ??= b.items.slice())[j] = item
      }
      validate(item)
      if (item.kind === "model" && item.model.type === "locus") {
        const { slider } = item.model
        if (slider && !t.sliders?.some((s) => s.name === slider && s.min === 0 && s.max === 1))
          throw Error("Expected a unit slider")
      }
    }
    if (expanded) (blocks ??= t.blocks.slice())[index] = { ...b, items: expanded }
    const camera = (p: CameraPose) => validPoint(p.center) && p.zoom > 0 && Number.isFinite(p.zoom)
    const l = b.loupe
    if (
      l !== undefined &&
      (!l ||
        !camera(l) ||
        !validPoint(l.at) ||
        !(
          Number.isFinite(l.radius) &&
          l.radius > 0 &&
          l.radius <= 480 &&
          l.start >= 0 &&
          Number.isFinite(l.start)
        ) ||
        (l.track !== undefined && (!Array.isArray(l.track) || l.track.length > 10000)))
    )
      throw Error("Invalid loupe")
    for (const track of [b.focus, l?.track])
      for (const f of track ?? []) {
        timing(f)
        if (!camera(f)) throw Error("Invalid camera")
      }
  }
  for (const stroke of t.strokes ?? []) {
    if (
      !ids.has(stroke.blockId) ||
      !/^#[\da-f]{6}$/i.test(stroke.color) ||
      !(stroke.width > 0 && stroke.width < 128) ||
      stroke.points.some((p) => !Number.isFinite(p.localX) || !Number.isFinite(p.localY))
    )
      throw Error("Invalid anchored stroke")
  }
  const names = new Set<string>()
  for (const x of t.sliders ?? []) {
    if (
      !validId(x.name) ||
      names.has(x.name) ||
      (x.blockId !== undefined && !ids.has(x.blockId)) ||
      ![x.min, x.max, x.step, x.value].every(Number.isFinite) ||
      !(x.min <= x.value && x.value <= x.max && x.max > x.min && x.step > 0)
    )
      throw Error("Invalid slider")
    names.add(x.name)
  }
  return blocks ? { ...t, blocks } : t
}
export async function tapeBytes(t: LyranimTapeV1) {
  return (
    await new Response(
      new Response(JSON.stringify(t)).body!.pipeThrough(new CompressionStream("gzip")),
    ).arrayBuffer()
  ).byteLength
}
