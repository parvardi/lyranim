import { type XY, add, sub, count, finite, lerp, samples } from "./math.js"
import { geometryOf, type MorphInput } from "./morph/optical-morph.js"
import type { Ease } from "./easing.js"
import {
  type Item,
  type Effect,
  type Primitive,
  type Path,
  type LyranimTapeV1,
  type Block,
  type TextItem,
  type TimelineCue,
  parseTape,
  type Loupe,
  pathsAt,
  atTime,
} from "./tape.js"

type Action =
  { target: Item; effect: Effect } | { run(at: number, items: Item[]): void; start: number }
export type Animation = { actions: Action[]; duration: number; timeline?: TimelineCue[] }
type Options = { duration?: number; ease?: Ease; pathArc?: number }
type EffectData = Effect extends infer E
  ? E extends Effect
    ? Omit<E, "duration" | "start" | "ease">
    : never
  : never
function action(
  target: Item,
  data: EffectData,
  { duration = 1, ease = "smooth" }: Options = {},
): Animation {
  return { duration, actions: [{ target, effect: { ...data, start: 0, duration, ease } }] }
}
export const Write = (m: Item, o?: Options) => action(m, { kind: "write" }, o)
/** Draw a path by distance. Use ease 'linear' for uniform speed. */
export const Create = (m: Item, o?: Options) => action(m, { kind: "create" }, o)
export const FadeOut = (m: Item, o?: Options) => action(m, { kind: "fade" }, o)
export const Indicate = (m: Item, o?: Options) => action(m, { kind: "indicate" }, o)
export const MoveTo = (m: Item, to: XY, o?: Options & { scale?: number }) =>
  action(
    m,
    {
      kind: "move",
      to,
      pathArc: o?.pathArc,
      ...(o?.scale !== undefined ? { scale: o.scale } : {}),
    },
    o,
  )
function geometry(input: MorphInput, closed?: boolean) {
  const g = geometryOf(input, closed)
  return { points: g.points, cubics: g.cubics, closed: g.closed }
}
/** Follow a route by distance over the duration in seconds. */
export const MoveAlongPath = (m: Item, route: MorphInput, o?: Options) =>
  action(m, { kind: "along", route: geometry(route) }, o)
export const MorphPath = (m: Path, to: MorphInput, o?: Options) =>
  action(m, { kind: "morph", to: [geometry(to, Array.isArray(to) ? m.closed : undefined)] }, o)
/** Match winding and starting points. Pass multiple paths to split the shape. */
export const MorphShape = (m: Path, to: MorphInput | Path[], o?: Options) =>
  action(
    m,
    {
      kind: "morph",
      to:
        Array.isArray(to) && to.length && !Array.isArray(to[0])
          ? (to as Path[]).map((p) => geometry(p))
          : [geometry(to as MorphInput, Array.isArray(to) ? true : undefined)],
    },
    o,
  )
/** Match LaTeX subtrees, or use {{term}}. Set pathArc in radians. */
export function TransformMatchingTex(
  m: TextItem,
  to: string | TextItem,
  o?: Options & {
    trail?: boolean
    unmatched?: "scale" | "fade"
    substitutions?: Record<string, string>
  },
) {
  const match = action(
    m,
    {
      kind: "match",
      tex: typeof to === "string" ? to : to.value,
      pathArc: o?.pathArc,
      trail: o?.trail,
      unmatched: o?.unmatched,
      substitutions: o?.substitutions,
    },
    o,
  )
  return typeof to === "string" ? match : AnimationGroup(match, MoveTo(m, to.at, o))
}
export const Cancel = (m: TextItem, ids: string[], o?: Options) =>
  action(m, { kind: "cancel", ids }, o)
function interval(duration: number) {
  if (!(duration >= 0 && Number.isFinite(duration))) throw RangeError("Invalid duration")
  return duration
}
export const wait = (duration: number): Animation => ({ duration, actions: [] })
/** Mark the current scene time without advancing it. */
export const cue = (id: string): Animation => ({ ...wait(0), timeline: [{ id, time: 0 }] })
export function LaggedStart(animations: Animation[], lagRatio = 0.16): Animation {
  let cursor = 0,
    duration = 0
  const actions: Action[] = []
  const timeline: TimelineCue[] = []
  for (const a of animations) {
    for (const c of a.timeline ?? []) timeline.push({ id: c.id, time: cursor + c.time })
    for (const x of a.actions)
      actions.push(
        "target" in x
          ? { ...x, effect: { ...x.effect, start: x.effect.start + cursor } }
          : { ...x, start: x.start + cursor },
      )
    duration = Math.max(duration, cursor + a.duration)
    cursor += a.duration * lagRatio
  }
  return timeline.length ? { actions, duration, timeline } : { actions, duration }
}
export const Succession = (...animations: Animation[]) => LaggedStart(animations, 1)
export const AnimationGroup = (...animations: Animation[]) => LaggedStart(animations, 0)
/** Play actions simultaneously, advancing by the longest duration. */
export const play = AnimationGroup
export class ValueTracker {
  constructor(
    public value: number,
    public name?: string,
  ) {
    finite(value)
  }
  getValue() {
    return this.value
  }
  incrementValue(delta: number) {
    return this.setValue(this.value + delta)
  }
  setValue(value: number) {
    finite(value)
    this.value = value
    return this
  }
}
export type Draw = (x: number) => Primitive | Primitive[]
export type RedrawOptions = Options & { steps?: number }
export type Update<T extends Primitive = Primitive> = (
  copy: T,
  value: number,
) => Primitive | Primitive[] | void
/** Sample a drawing function at authoring time. Name the tracker for a slider. */
export function alwaysRedraw(
  tracker: ValueTracker,
  to: number,
  draw: Draw,
  opts?: RedrawOptions,
): Animation {
  const duration = interval(opts?.duration ?? 2)
  const steps = count(opts?.steps ?? 30, 10000)
  finite(tracker.value, to)
  return {
    duration,
    actions: [
      {
        start: 0,
        run(start, items) {
          const from = tracker.value
          let frames
          try {
            frames = samples(steps, (t) => {
              tracker.value = lerp(from, to, t)
              const result = draw(tracker.value)
              return structuredClone(Array.isArray(result) ? result : [result])
            })
          } catch (error) {
            tracker.value = from
            throw error
          }
          items.push({
            kind: "redraw",
            frames,
            range: [from, to],
            slider: tracker.name,
            timing: { start, duration, ease: opts?.ease },
          })
        },
      },
    ],
  }
}
/** Update fresh copies at authoring time. No callable enters the tape. */
export function addUpdater<T extends Primitive>(
  item: T,
  tracker: ValueTracker,
  to: number,
  update: Update<T>,
  options?: RedrawOptions,
) {
  return alwaysRedraw(
    tracker,
    to,
    (x) => {
      const copy = structuredClone(item)
      return update(copy, x) ?? copy
    },
    options,
  )
}
export const add_updater = addUpdater
export const always_redraw = alwaysRedraw
export type Beat =
  | Animation
  | { block: string; title?: string; height?: number }
  | { focus: XY; zoom: number; duration: number }
export const focus = (center: XY, zoom: number, duration = 1): Beat => ({
  focus: center,
  zoom,
  duration,
})
export const block = (id: string, title?: string, height = 540): Beat => ({
  block: id,
  title,
  height,
})
/** Yield actions in order from a generator. Durations are in seconds. */
export function scene(
  title: string,
  script: () => Iterable<Beat>,
  options: Pick<LyranimTapeV1, "theme" | "source" | "sliders" | "metadata"> = {},
): LyranimTapeV1 {
  const result = new MovingCameraScene(title)
  for (const b of script()) result.step(b)
  return result.toTape(options)
}

/** One mutable authoring clock. Each export is a detached, seekable v1 tape. */
export class MovingCameraScene {
  protected current: Block = { id: "main", start: 0, height: 540, items: [] }
  private blocks = [this.current]
  private refs = new Map<Item, Item>()
  private timeline: TimelineCue[] = []
  private saved?: { center: XY; zoom: number }
  protected clock = 0
  constructor(public title: string) {}
  get time() {
    return this.clock
  }
  private remember(item: Item) {
    if (!this.refs.has(item)) {
      const copy = structuredClone(item)
      this.refs.set(item, copy)
      this.current.items.push(copy)
    }
    return this.refs.get(item)!
  }
  add(...items: (Item | Item[])[]) {
    let end = this.time
    for (const item of items.flat())
      if (!this.refs.has(item)) {
        const copy = this.remember(item)
        for (const e of copy.effects ?? []) end = Math.max(end, e.start + e.duration)
        if (copy.kind === "redraw") end = Math.max(end, copy.timing.start + copy.timing.duration)
        if (this.time)
          (copy.effects ??= []).unshift({ kind: "create", start: this.time, duration: 0 })
      }
    this.clock = end
    return this
  }
  wait(seconds = 1) {
    return this.step(wait(seconds))
  }
  play(...animations: Animation[]) {
    const first = this.current.items.length
    this.step(play(...animations))
    for (const p of this.current.items.slice(first)) {
      if (p.kind === "redraw" && p.timing.start > 0)
        (p.effects ??= []).unshift({ kind: "create", start: p.timing.start, duration: 0 })
    }
    return this
  }
  focus(center: XY, zoom: number, duration = 1) {
    return this.step(focus(center, zoom, duration))
  }
  saveState() {
    const b = this.current
    const { center, zoom } = b.focus?.at(-1) ?? {
      center: [480, b.height / 2] as XY,
      zoom: Math.min(1, 540 / b.height),
    }
    this.saved = { center: [...center], zoom }
    return this
  }
  restore(duration = 1) {
    if (!this.saved) throw Error("Save camera first")
    return this.focus(this.saved.center, this.saved.zoom, duration)
  }
  step(beat: Beat) {
    const t = this.time,
      b = this.current
    if ("timeline" in beat)
      for (const c of beat.timeline ?? []) this.timeline.push({ id: c.id, time: t + c.time })
    if ("block" in beat) {
      if (!t && !b.items.length) this.blocks.pop()
      this.current = {
        id: beat.block,
        start: t,
        title: beat.title,
        height: beat.height ?? 540,
        items: [],
      }
      this.blocks.push(this.current)
      this.refs.clear()
      this.saved = undefined
      return this
    }
    interval(beat.duration)
    if ("focus" in beat)
      (b.focus ??= []).push({
        start: t,
        center: [...beat.focus],
        zoom: beat.zoom,
        duration: beat.duration,
      })
    else
      for (const a of beat.actions) {
        if ("run" in a) {
          a.run(t + a.start, b.items)
          continue
        }
        const item = this.remember(a.target)
        ;(item.effects ??= []).push({ ...a.effect, start: t + a.effect.start })
      }
    this.clock += beat.duration
    return this
  }
  toTape(options: Pick<LyranimTapeV1, "theme" | "source" | "sliders" | "metadata"> = {}) {
    return parseTape(
      structuredClone({
        version: 1,
        title: this.title,
        duration: this.time || 1,
        blocks: this.blocks,
        ...options,
        ...(this.timeline.length
          ? { timeline: this.timeline.slice().sort((a, b) => a.time - b.time) }
          : {}),
      }),
    )
  }
}

export class ZoomedScene extends MovingCameraScene {
  constructor(title: string) {
    super(title)
  }
  activateZooming({
    at = [790, 150],
    radius = 112,
    center = [480, 270],
    zoom = 3,
  }: Partial<Omit<Loupe, "start" | "track">> = {}) {
    if (this.current.loupe) throw Error("Loupe already active")
    this.current.loupe = { start: this.time, at: [...at], radius, center: [...center], zoom }
    return this
  }
  zoomTo(center: XY, zoom: number, duration = 1) {
    const l = this.current.loupe
    if (!l) throw Error("Activate loupe first")
    interval(duration)
    ;(l.track ??= []).push({ start: this.time, center: [...center], zoom, duration })
    return this.wait(duration)
  }
}

/** Apply a y-up map about the stage centre, including singular transformations. */
export class LinearTransformationScene extends MovingCameraScene {
  constructor(title: string) {
    super(title)
  }
  applyMatrix([[a, b], [c, d]]: [XY, XY], duration = 1) {
    finite(a, b, c, d)
    interval(duration)
    const origin: XY = [480, this.current.height / 2]
    const map = (p: XY) => {
      const [x, y] = sub(p, origin)
      return add(origin, [a * x - b * y, d * y - c * x])
    }
    const start = this.time
    for (const item of this.current.items) {
      if (item.fixedInFrame || !(item.kind === "path" || ("at" in item && item.kind !== "field")))
        continue
      const { alpha, offset } = atTime(item, start)
      if (!alpha) continue
      if (item.kind === "path") {
        const parts = pathsAt(item, start)
        if (parts.length !== 1) throw Error("Incompatible linear map")
        const points = parts[0].points.map((p) => sub(map(add(p, offset)), offset))
        ;(item.effects ??= []).push({
          kind: "morph",
          pointwise: true,
          start,
          duration,
          to: [{ points, closed: parts[0].closed }],
        })
      } else
        (item.effects ??= []).push({ kind: "move", start, duration, to: map(add(item.at, offset)) })
    }
    return this.wait(duration)
  }
}
