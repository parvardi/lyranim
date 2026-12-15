import { type XY, lerp, samples } from "./math.js"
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
  ) {}
  getValue() {
    return this.value
  }
  setValue(value: number) {
    this.value = value
    return this
  }
}
/** Sample a drawing function at authoring time. Name the tracker for a slider. */
export function alwaysRedraw(
  tracker: ValueTracker,
  to: number,
  draw: (x: number) => Primitive | Primitive[],
  opts: Options & { steps?: number } = {},
): Animation {
  const duration = opts.duration ?? 2
  return {
    duration,
    actions: [
      {
        start: 0,
        run(start, items) {
          const from = tracker.value
          const frames = samples(opts.steps ?? 30, (t) => {
            tracker.value = lerp(from, to, t)
            const result = draw(tracker.value)
            return structuredClone(Array.isArray(result) ? result : [result])
          })
          items.push({
            kind: "redraw",
            frames,
            range: [from, to],
            slider: tracker.name,
            timing: { start, duration, ease: opts.ease },
          })
        },
      },
    ],
  }
}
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
  let t = 0,
    b: Block = { id: "main", start: 0, height: 540, items: [] }
  const blocks = [b],
    refs = new Map<Item, Item>()
  const timeline: TimelineCue[] = []
  for (const beat of script()) {
    if ("timeline" in beat)
      for (const c of beat.timeline ?? []) timeline.push({ id: c.id, time: t + c.time })
    if ("block" in beat) {
      if (!t && !b.items.length) blocks.pop()
      b = { id: beat.block, start: t, title: beat.title, height: beat.height ?? 540, items: [] }
      blocks.push(b)
      refs.clear()
      continue
    }
    if ("focus" in beat)
      (b.focus ??= []).push({
        start: t,
        center: beat.focus,
        zoom: beat.zoom,
        duration: beat.duration,
      })
    else
      for (const a of beat.actions) {
        if ("run" in a) {
          a.run(t + a.start, b.items)
          continue
        }
        if (!refs.has(a.target)) {
          const clone = structuredClone(a.target)
          refs.set(a.target, clone)
          b.items.push(clone)
        }
        const item = refs.get(a.target)!
        ;(item.effects ??= []).push({ ...a.effect, start: t + a.effect.start })
      }
    t += beat.duration
  }
  return parseTape({
    version: 1,
    title,
    duration: t || 1,
    blocks,
    ...options,
    ...(timeline.length ? { timeline: timeline.sort((a, b) => a.time - b.time) } : {}),
  })
}
