import { type Dock, dockPath, arrowShapes } from "../geometry/ink.js"
import { kineticLayout } from "../layout/kinetic.js"
import { prepareTex } from "../tex/morph-v2.js"
import { cubicData, measured } from "../geometry/arc-length.js"
import { hexMix, type XY, add, scale, mix, sub, clamp, dist, arc, pathData } from "../math.js"
import {
  type Block,
  type Primitive,
  type Path,
  type Theme,
  type LyranimTapeV1,
  type Color,
  type TextItem,
  type ColorField,
  type Stroke,
  atTime,
  drawnPath,
  pathsAt,
  resolve,
  redrawFrame,
  themes,
} from "../tape.js"
import { type State, expandModel } from "../models.js"
import {
  type Box,
  type Barrier,
  solve,
  barriers,
  collisions,
  clipped,
  contrast,
  boxAt,
} from "../layout/index.js"
import { typeset, formula, logicalBox, terms } from "../tex/index.js"
import { portableTikz, type LegacyBlock } from "../adapters/lyran-ai-v6.js"
export function html<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls = "",
  parent?: Element,
  value?: string,
) {
  const el = document.createElement(tag)
  el.className = cls
  parent?.append(el)
  if (value != null) el.textContent = value
  return el
}
export function svg<K extends keyof SVGElementTagNameMap>(
  tag: K,
  parent: Element,
  attrs: Record<string, string | number> = {},
) {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag)
  parent.append(el)
  attr(el, attrs)
  return el
}
export function attr(el: Element, attrs: Record<string, string | number>) {
  for (const [k, v] of Object.entries(attrs)) {
    const s = String(v)
    if (el.getAttribute(k) !== s) el.setAttribute(k, s)
  }
}
function rich(el: HTMLElement, value: string, macros: Record<string, string>) {
  value.split(/\$([^$]+)\$/g).forEach((s, i) => {
    if (i % 2) typeset(html("span", "", el), s, macros, false)
    else el.append(s)
  })
}
let serial = 0
export type Report = {
  boxes: Box[]
  overlaps: string[]
  clipped: string[]
  broken: string[]
  contrast: string[]
  strokes: number
  minContrast: number
}
export function partial(pts: XY[], k: number) {
  return k >= 1 || pts.length < 2 ? pts : measured({ points: pts }).draw(k)
}
export function arrowHead(a: XY, b: XY, len = 10) {
  const v = scale(sub(b, a), len / (dist(a, b) || 1)),
    o = sub(b, v),
    w: XY = [v[1] * 0.45, -v[0] * 0.45]
  return [add(o, w), b, sub(o, w)]
}
type Entry = { el: HTMLElement; item: TextItem; box: Box; scale: number; key: string }
export class Frame {
  readonly root: HTMLElement
  readonly stage: SVGSVGElement
  readonly layer: HTMLElement
  readonly notes: SVGSVGElement
  readonly uid = "ly" + serial++
  readonly macros: Record<string, string>
  private kinetic?: ReturnType<typeof kineticLayout>
  private sizes = new Map<string, XY>()
  private legacy?: HTMLElement
  private texts = new Map<number, { el: HTMLElement; signature: string }>()
  private pool: SVGPathElement[] = []
  private ink: Barrier[] = []
  private used = 0
  private pathsClipped: string[] = []
  private entries: Entry[] = []

  private barriersEnabled = false
  private fills: { points: XY[]; fill: string; alpha: number }[] = []
  private auditing = false
  constructor(
    parent: HTMLElement,
    public tape: LyranimTapeV1,
    public block: Block,
    public theme: Theme,
  ) {
    this.root = html("article", "ly-frame", parent)
    this.root.dataset.block = block.id
    this.root.style.height = block.height + "px"
    this.root.style.background = themes[theme].paper
    this.root.style.color = themes[theme].ink
    this.macros = (tape.metadata?.continuity as { macros: Record<string, string> })?.macros ?? {}
    this.stage = svg("svg", this.root, { width: 960, height: block.height, "aria-hidden": "true" })
    const filter = svg("filter", svg("defs", this.stage), {
      id: this.uid,
      x: "-100%",
      y: "-100%",
      width: "300%",
      height: "300%",
      "color-interpolation-filters": "sRGB",
      filterUnits: "userSpaceOnUse",
    })
    attr(filter, { x: -32, y: -32, width: 1024, height: block.height + 64 })
    svg("feGaussianBlur", filter, { stdDeviation: 5, result: "wide" })
    svg("feGaussianBlur", filter, { in: "SourceGraphic", stdDeviation: 1.8, result: "tight" })
    const merge = svg("feMerge", filter)
    for (const input of ["wide", "tight", "SourceGraphic"]) svg("feMergeNode", merge, { in: input })
    this.layer = html("div", "ly-layer", this.root)
    this.notes = svg("svg", this.root, { width: 960, height: block.height, class: "ly-notes" })
    block.items.forEach((item, i) => {
      if (item.kind === "field") this.field(item, i)
    })
    const prepare = () => {
      this.sizes.clear()
      for (const item of block.items)
        if (item.kind === "tex") prepareTex(this.layer, item, this.macros)
      if (
        block.items.some((p) => "prefer" in p && p.prefer) &&
        block.items.some((p) => p.effects?.some((e) => e.kind === "move" || e.kind === "along"))
      ) {
        const spans = block.items
          .filter((p): p is TextItem => p.kind === "text" || p.kind === "tex")
          .map((p) => {
            const el = html("span", "ly-type", this.layer)
            Object.assign(el.style, {
              visibility: "hidden",
              fontSize: (p.size ?? (p.kind === "tex" ? 32 : 18)) + "px",
              fontFamily: "var(--" + (p.family ?? "sans") + ")",
              fontWeight: String(p.weight ?? 400),
              letterSpacing: (p.tracking ?? 0) + "px",
            })
            if (p.kind === "tex") typeset(el, p.value, this.macros)
            else el.textContent = p.value
            return { el, p }
          })
        const sizes = new Map<TextItem, XY>()
        for (const { el, p } of spans) {
          const box = logicalBox(el, this.root),
            k = p.effects?.some((e) => e.kind === "indicate") ? 1.09 : 1
          sizes.set(p, [box.w * k, box.h * k])
        }
        spans.forEach(({ el }) => el.remove())
        this.kinetic = kineticLayout(
          block,
          tape.blocks[tape.blocks.indexOf(block) + 1]?.start ?? tape.duration,
          sizes,
        )
      }
    }
    prepare()
    if (document.fonts.status === "loading")
      void document.fonts.ready.then(() => {
        if (this.root.isConnected) prepare()
      })
    const legacy = block.items.find((i) => i.kind === "legacy")
    if (legacy?.kind === "legacy") this.legacy = this.prose(legacy.block)
  }
  private field(field: ColorField, index: number) {
    const {
      at: [x, y],
      width,
      height,
      rows,
    } = field
    const n = Math.min(256, Math.ceil(height / 2)),
      g = svg("g", this.stage, { opacity: field.opacity ?? 1 })
    const defs = svg("defs", g)
    for (let i = 0; i < n; i++) {
      const v = ((i + 0.5) / n) * (rows.length - 1),
        j = Math.floor(v)
      const id = this.uid + "r" + index + "_" + i,
        gradient = svg("linearGradient", defs, { id })
      rows[j].forEach((a, k) =>
        svg("stop", gradient, {
          offset: k / (rows[j].length - 1),
          "stop-color": hexMix(a, rows[j + 1][k], v - j),
        }),
      )
      svg("rect", g, {
        x,
        y: y + (i * height) / n,
        width,
        height: height / n + (i === n - 1 ? 0 : 0.65),
        fill: "url(#" + id + ")",
      })
    }
  }
  private prose(b: LegacyBlock) {
    const el = html("div", "ly-prose", this.layer)
    rich(html("h3", "", el), b.title, this.macros)
    if (b.tikz) html("div", "", el).style.height = (b.diagramHeight ?? 300) + "px"
    for (const k of ["before", "tex", "text", "after", "question"] as const) {
      const v = b[k]
      if (!v) continue
      if (k === "tex") typeset(html("div", "ly-equation", el), v, this.macros)
      else rich(html("p", "", el), v, this.macros)
    }
    if (b.answer || b.lean || b.lines) {
      const details = html("details", "", el)
      html(
        "summary",
        "",
        details,
        b.answer
          ? "Check answer"
          : "Source lines " + (b.lines?.start ?? "") + "–" + (b.lines?.end ?? ""),
      )
      if (b.answer) rich(html("p", "", details), b.answer, this.macros)
      const lean =
        b.lean ??
        (this.tape.metadata?.lean as { source?: string })?.source
          ?.split("\n")
          .slice((b.lines?.start ?? 1) - 1, b.lines?.end)
          .join("\n")
      if (lean) html("pre", "", details, lean)
    }
    return el
  }
  private paint(pts: XY[], item: Path, k: number, alpha: number, color: string, id?: string) {
    if (pts.length < 2 || alpha <= 0 || k <= 0) return
    const geometry = k < 1 ? drawnPath({ ...item, points: pts }, k) : item
    const visible = k < 1 ? geometry.points : pts
    const width = item.width ?? 2.5,
      fill = item.fill ? resolve(this.theme, item.fill) : "none"
    if (this.auditing && fill !== "none")
      this.fills.push({ points: visible, fill, alpha: alpha * (item.fillOpacity ?? 1) * k })
    const el = this.pool[this.used] ?? (this.pool[this.used] = svg("path", this.stage))
    this.used++
    attr(el, {
      d: geometry.cubics?.length
        ? cubicData(geometry.cubics, geometry.closed)
        : pathData(visible, geometry.closed),
      fill,
      "fill-opacity": (item.fillOpacity ?? 1) * k,
      stroke: width ? color : "none",
      "stroke-width": width,
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      opacity: alpha,
      "stroke-dasharray": item.dash ?? "none",
      filter: item.glow && this.theme === "obsidian-cinema" ? "url(#" + this.uid + ")" : "none",
    })
    if (id) {
      el.dataset.drag = id
      el.style.pointerEvents = "all"
    } else {
      delete el.dataset.drag
      el.style.pointerEvents = ""
    }
    if (this.barriersEnabled) {
      if (width || item.fill) {
        for (const barrier of barriers(visible, width, k >= 1 && item.closed))
          this.ink.push(barrier)
        if (id || (item.fill && pts.length === 25)) {
          const a = mix(pts[0], pts[12], 0.5)
          this.ink.push({ a, b: a, radius: dist(a, pts[0]) })
        }
      }
      if (
        pts.some(
          ([x, y]) =>
            x < width / 2 - 0.01 ||
            y < width / 2 - 0.01 ||
            x > 960 - width / 2 + 0.01 ||
            y > this.block.height - width / 2 + 0.01,
        )
      )
        this.pathsClipped.push("path " + this.used)
    }
    if (item.arrow && visible.length > 1) {
      for (const head of arrowShapes(visible, width, item.tip, item.arrow === "both")) {
        this.paint(
          head.points,
          {
            kind: "path",
            points: head.points,
            width: head.filled ? 1 : width,
            closed: head.filled,
            fill: head.filled ? (item.color ?? "ink") : undefined,
          },
          1,
          alpha,
          color,
        )
      }
    }
    if (k < 1 && width > 0)
      this.disc(visible.at(-1)!, Math.max(2, width * 1.25), item.color ?? "ink", alpha, true)
  }
  private disc(at: XY, r: number, color: Color, alpha: number, glow?: boolean, id?: string) {
    this.paint(
      arc(at, r, 0, Math.PI * 2, 24),
      { kind: "path", points: [], fill: color, width: 0, glow, closed: true },
      1,
      alpha,
      resolve(this.theme, color),
      id,
    )
  }
  private dockBoxes(raw: Primitive[], t: number) {
    const boxes = new Map<string, Dock>(),
      pending: { el: HTMLElement; key: string }[] = []
    const points: { item: TextItem; key: string }[] = []
    for (const p of raw) {
      if (!p.id) continue
      if (p.kind === "dot")
        boxes.set(p.id, { at: add(p.at, atTime(p, t).offset), w: 0, h: 0, radius: p.radius ?? 5 })
      if (p.kind !== "tex" && p.kind !== "text") continue
      const key = "dock" + JSON.stringify([p.kind, p.value, p.size, p.weight, p.tracking, p.family])
      points.push({ item: p, key })
      if (this.sizes.has(key)) continue
      const el = html("span", "ly-type", this.layer)
      Object.assign(el.style, {
        visibility: "hidden",
        fontSize: (p.size ?? (p.kind === "tex" ? 32 : 18)) + "px",
        fontFamily: "var(--" + (p.family ?? "sans") + ")",
        fontWeight: String(p.weight ?? 400),
        letterSpacing: (p.tracking ?? 0) + "px",
      })
      if (p.kind === "tex") typeset(el, p.value, this.macros)
      else el.textContent = p.value
      pending.push({ el, key })
    }
    for (const { el, key } of pending) {
      const box = logicalBox(el, this.root)
      this.sizes.set(key, [box.w, box.h])
    }
    if (pending.length && document.fonts.status === "loading")
      void document.fonts.ready.then(() => pending.forEach(({ key }) => this.sizes.delete(key)))
    for (const { el } of pending) el.remove()
    for (const { item, key } of points) {
      const [w, h] = this.sizes.get(key)!,
        at = add(item.at, atTime(item, t).offset)
      at[0] += item.align === "left" ? w / 2 : item.align === "right" ? -w / 2 : 0
      boxes.set(item.id!, { at, w, h })
    }
    return boxes
  }
  render(t: number, state: State, notes: Stroke[] = [], audit = false) {
    const { root, block, theme } = this
    this.used = 0
    this.fills = []
    this.auditing = audit
    this.ink = []
    this.pathsClipped = []
    this.entries = []
    const raw: Primitive[] = []
    for (const item of block.items) {
      if (item.kind === "field") {
        if (
          clipped(
            { x: item.at[0], y: item.at[1], w: item.width, h: item.height },
            960,
            block.height,
          )
        )
          this.pathsClipped.push("field")
        continue
      }
      if (item.kind === "legacy") {
        const b = item.block
        if (b.tikz) {
          const cue = this.tape.cues?.find(
            (c) => c.blockId === block.id && c.action === "animate_tikz_layer",
          )
          const colors = (this.tape.metadata?.continuity as { colors: Record<string, string> })
            ?.colors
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
    }

    this.barriersEnabled = audit || raw.some((p) => "prefer" in p && !!p.prefer)
    const docks = raw.some((p) => p.kind === "path" && p.dock)
      ? this.dockBoxes(raw, t)
      : new Map<string, Dock>()
    const alive = new Set<number>()
    const links: { from: string; to: string; color: Color; k: number }[] = []
    // Vector subdivision changes the path count. Keep formula identity independent of that count.
    let textIndex = -1
    for (const item of raw) {
      if (item.kind === "tex" || item.kind === "text") textIndex++
      const i = textIndex
      const { alpha, draw, pulse, offset } = atTime(item, t)
      if (alpha <= 0 || draw <= 0) continue
      const color = resolve(theme, item.color)
      if (item.kind === "dot") {
        const at = (item.id && state.points[item.id]) || add(item.at, offset)
        this.disc(
          at,
          (item.radius ?? 5) * (1 + pulse * 0.45) * draw,
          item.color ?? "ink",
          alpha,
          item.glow || pulse > 0.1,
          item.draggable ? item.id : undefined,
        )
      } else if (item.kind === "path") {
        for (const q of pathsAt(item, t)) {
          let p = offset[0] || offset[1] ? { ...q, ...drawnPath(q, 1, offset) } : q
          if (p.dock)
            p = {
              ...p,
              cubics: undefined,
              ...dockPath(p, docks.get(p.dock.from ?? ""), docks.get(p.dock.to ?? ""), p.dock.pad),
            }
          this.paint(
            p.points,
            pulse ? { ...p, width: (p.width ?? 2.5) * (1 + 0.6 * pulse), glow: true } : p,
            draw,
            alpha,
            color,
          )
        }
      } else if (item.kind === "arrow")
        links.push({ from: item.from, to: item.to, color: item.color ?? "amber", k: draw })
      else {
        alive.add(i)
        const at = add(item.at, offset),
          size = item.size ?? (item.kind === "tex" ? 32 : 18)
        const active = item.effects?.some(
          (e) =>
            (e.kind === "match" || e.kind === "cancel") &&
            e.start <= t &&
            t <= e.start + e.duration,
        )
        const sig = JSON.stringify([
          item.value,
          item.kind,
          item.effects?.filter((e) => e.start <= t),
          !!active,
          size,
          item.weight,
          item.tracking,
          item.family,
        ])
        let record = this.texts.get(i)
        if (!record) {
          record = { el: html("span", "ly-type", this.layer), signature: "" }
          this.texts.set(i, record)
        }
        const el = record.el
        let flip: ReturnType<typeof formula>
        if (record.signature !== sig) {
          record.signature = sig
          if (item.kind === "tex") flip = formula(el, item, t, this.macros)
          else {
            el.className = "ly-type"
            for (const key of ["broken", "latex", "transition", "formula"]) delete el.dataset[key]
            el.removeAttribute("role")
            el.removeAttribute("aria-label")
            el.textContent = item.value
          }
        } else if (active) flip = formula(el, item, t, this.macros)
        Object.assign(el.style, {
          left: at[0] + "px",
          top: at[1] + "px",
          fontSize: size + "px",
          fontWeight: String(item.weight ?? 400),
          letterSpacing: (item.tracking ?? 0) + "px",
          color,
          opacity: String(alpha),
          fontFamily: "var(--" + (item.family ?? "sans") + ")",
          clipPath: draw < 1 ? "inset(-20% " + (100 - 100 * draw) + "% -20% -10%)" : "",
          transform:
            "translate(" +
            (item.align === "left" ? "0" : item.align === "right" ? "-100%" : "-50%") +
            ",-50%) scale(" +
            (1 + 0.09 * pulse) +
            ")",
        })
        flip?.(root)
        this.entries.push({ el, item, box: boxAt(at, 0, 0), key: sig, scale: 1 + 0.09 * pulse })
      }
    }
    for (const [i, v] of this.texts)
      if (!alive.has(i)) {
        v.el.remove()
        this.texts.delete(i)
      }
    if (this.barriersEnabled || links.length)
      for (const entry of this.entries) {
        // Size is independent of the frame's camera and absolute position.
        // Batch the first reads after construction. No per-frame layout reads
        // for matching, moving or pulsing the same formula.
        let size = this.sizes.get(entry.key)
        if (!size) {
          const box = logicalBox(entry.el, root)
          size = [box.w / entry.scale, box.h / entry.scale]
          if (this.sizes.size >= 512) this.sizes.clear()
          this.sizes.set(entry.key, size)
        }
        const w = size[0] * entry.scale,
          h = size[1] * entry.scale
        const factor = entry.item.align === "left" ? 0 : entry.item.align === "right" ? 1 : 0.5
        entry.box = { x: entry.box.x - factor * w, y: entry.box.y - h / 2, w, h }
      }
    const auto = this.entries.filter((x) => x.item.prefer)
    if (auto.length) {
      const plan = this.kinetic
      const offsets =
        plan?.plan.clear && !Object.keys(state.points).length
          ? plan.plan.offsets(t - block.start)
          : null
      const result =
        offsets && plan
          ? auto.map(({ item, box }) => {
              const [x, y] = offsets[plan.labels.indexOf(item)]
              return { ...box, x: box.x + x, y: box.y + y }
            })
          : solve(
              auto.map(({ item, box }) => ({
                anchor: [box.x + box.w / 2, box.y + box.h / 2],
                w: box.w,
                h: box.h,
                normal: item.normal,
                gap: item.gap,
                preserve: item.prefer === "avoid",
              })),
              this.ink,
              this.entries.filter((x) => !x.item.prefer).map((x) => x.box),
              960,
              block.height,
            )
      auto.forEach((e, i) => {
        const b = (e.box = result[i])
        e.el.style.left =
          b.x + b.w * (e.item.align === "left" ? 0 : e.item.align === "right" ? 1 : 0.5) + "px"
        e.el.style.top = b.y + b.h / 2 + "px"
      })
    }
    if (links.length) {
      const tokens = terms(this.layer, root)
      for (const link of links) {
        const a = tokens.find((v) => v.id === link.from),
          b = tokens.find((v) => v.id === link.to)
        if (a && b) {
          const dir = Math.sign(b.at[1] - a.at[1]) || 1,
            x = a.at[0],
            y = a.at[1] + dir * (a.box.h / 2 + 12),
            u = b.at[0],
            v = b.at[1] - dir * (b.box.h / 2 + 12)
          const r = dir * Math.min(22, Math.abs(v - y) / 3),
            margin = Math.max(
              30,
              Math.min(
                ...this.entries
                  .filter((e) => e.box.y > Math.min(y, v) - 100 && e.box.y < Math.max(y, v) + 100)
                  .map((e) => e.box.x),
                x,
                u,
              ) - 64,
            ),
            p: XY[] = [[x, y]]
          p.push(
            ...arc([margin, y + r], Math.abs(r), (-dir * Math.PI) / 2, (-dir * Math.PI) / 2, 12),
            ...arc([margin, v - r], Math.abs(r), Math.PI, (-dir * Math.PI) / 2, 12),
            [u, v],
          )
          this.paint(
            p,
            { kind: "path", points: p, color: link.color, width: 2, arrow: true },
            link.k,
            1,
            resolve(theme, link.color),
          )
        }
      }
    }
    while (this.pool.length > this.used) this.pool.pop()!.remove()
    this.annotate(t, notes)
  }
  annotate(t: number, notes: Stroke[]) {
    this.notes.replaceChildren()
    for (const s of [...(this.tape.strokes ?? []), ...notes]) {
      if (s.blockId !== this.block.id) continue
      const c = this.tape.cues?.find((c) => c.strokeId === s.id)
      const k = c ? clamp((t * 1000 - c.tStartMs) / (c.tEndMs - c.tStartMs)) : 1
      if (!k) continue
      if (!/^#[\da-f]{6}$/i.test(s.color)) throw Error("Invalid ink")
      const points = partial(
        s.points.map((p) => [p.localX, p.localY]),
        k,
      )
      if (this.barriersEnabled) {
        this.ink.push(...barriers(points, s.width))
        if (points.some((p) => clipped(boxAt(p, s.width, s.width), 960, this.block.height)))
          this.pathsClipped.push("ink " + s.id)
      }
      svg("path", this.notes, {
        d: pathData(
          partial(
            s.points.map((p) => [p.localX, p.localY]),
            k,
          ),
        ),
        stroke: s.color,
        "stroke-width": s.width,
        "stroke-linecap": "round",
        fill: "none",
      })
    }
  }
  audit(): Report {
    const boxes = this.entries.map((e) => {
      const b = logicalBox(e.el, this.root)
      for (const node of e.el.querySelectorAll("[data-flip],.ly-old")) {
        const q = logicalBox(node, this.root),
          x = Math.min(b.x, q.x),
          y = Math.min(b.y, q.y)
        b.w = Math.max(b.x + b.w, q.x + q.w) - x
        b.h = Math.max(b.y + b.h, q.y + q.h) - y
        b.x = x
        b.y = y
      }
      return b
    })
    const names = this.entries.map((x) => x.item.value)
    if (this.legacy)
      for (const el of this.legacy.querySelectorAll<HTMLElement>("h3,p,.ly-equation,summary")) {
        if (el.closest("details:not([open])") && el.tagName !== "SUMMARY") continue
        const range = document.createRange()
        range.selectNodeContents(el)
        const r = range.getBoundingClientRect(),
          b = this.root.getBoundingClientRect(),
          scale = b.width / 960
        if (!r.width) continue
        boxes.push({
          x: (r.x - b.x) / scale,
          y: (r.y - b.y) / scale,
          w: r.width / scale,
          h: r.height / scale,
        })
        names.push(el.textContent?.slice(0, 40) ?? "prose")
      }
    const result = collisions(boxes, this.ink, 960, this.block.height)
    if (this.root.closest(".ly-cinema") && this.block.focus?.length) {
      const view = this.root.closest(".ly-viewport")!.getBoundingClientRect()
      for (const el of [...this.entries.map((e) => e.el), ...this.pool]) {
        const b = el.getBoundingClientRect()
        if (
          b.left < view.left - 0.1 ||
          b.right > view.right + 0.1 ||
          b.top < view.top - 0.1 ||
          b.bottom > view.bottom + 0.1
        )
          this.pathsClipped.push("camera: " + el.tagName)
      }
    }
    const low: string[] = [],
      broken = [...this.root.querySelectorAll<HTMLElement>("[data-broken]")].map(
        (n) => n.dataset.broken!,
      )
    let minContrast = 21
    for (const [i, { el, item }] of this.entries.entries()) {
      const box = boxes[i],
        x = box.x + box.w / 2,
        y = box.y + box.h / 2
      let paper: string = themes[this.theme].paper
      for (const field of this.block.items)
        if (field.kind === "field") {
          const u = (x - field.at[0]) / field.width,
            v = (y - field.at[1]) / field.height
          if (u >= 0 && v >= 0 && u <= 1 && v <= 1) {
            const row = field.rows[Math.round(v * (field.rows.length - 1))]
            paper = hexMix(paper, row[Math.round(u * (row.length - 1))], field.opacity ?? 1)
          }
        }
      for (const { points, fill, alpha } of this.fills) {
        let inside = false
        for (let j = 0, l = points.length - 1; j < points.length; l = j++) {
          const [u, v] = points[j],
            [a, b] = points[l]
          if (v > y !== b > y && x < ((a - u) * (y - v)) / (b - v) + u) inside = !inside
        }
        if (inside) paper = hexMix(paper, fill, alpha)
      }
      const limit = (item.size ?? (item.kind === "tex" ? 32 : 18)) >= 24 ? 3 : 4.5
      const check = (foreground: string, opacity: number) => {
        const ratio = contrast(hexMix(paper, foreground, opacity), paper)
        if (ratio < limit) low.push(item.value)
        minContrast = Math.min(minContrast, ratio)
      }
      check(resolve(this.theme, item.color), item.opacity ?? 1)
      for (const token of el.querySelectorAll<HTMLElement>(
        ".ly-cancel,.katex-html [style*=color]:not([data-flip])",
      )) {
        const rgb = getComputedStyle(token).color.match(/\d+/g)
        if (rgb)
          check(
            "#" +
              rgb
                .slice(0, 3)
                .map((v) => (+v).toString(16).padStart(2, "0"))
                .join(""),
            (item.opacity ?? 1) * Number(getComputedStyle(token).opacity),
          )
      }
    }
    return {
      boxes,
      overlaps: result.overlaps.map((v) => v + " " + names[parseInt(v)]),
      clipped: [...this.pathsClipped, ...result.clipped.map((i) => names[i])],
      broken,
      contrast: low,
      minContrast,
      strokes: this.ink.length,
    }
  }
}
