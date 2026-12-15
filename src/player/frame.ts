import { smooth } from "../easing.js"
import { fieldProgress } from "../science/visuals.js"
import { fieldColors } from "../science/fields.js"
import {
  rawItems,
  layoutInk,
  paintLayers,
  positionedPath,
  strokeAt,
  textMotion,
} from "./snapshot.js"
import type { Dock } from "../geometry/ink.js"
import { kineticLayout } from "../layout/kinetic.js"
import {
  prepareTex,
  paintTerms,
  flightMetrics,
  localMark,
  type Metrics,
  type Mark,
} from "../tex/morph-v2.js"
import { cubicData, measured } from "../geometry/arc-length.js"
import { hexMix, type XY, add, mix, dist, arc, pathData } from "../math.js"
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
  themes,
} from "../tape.js"
import { type State } from "../models.js"
import {
  type Box,
  type Barrier,
  solve,
  barriers,
  collisions,
  clipped,
  contrast,
  type CvdContrast,
  cvdContrast,
  boxAt,
} from "../layout/index.js"
import { typeset, formula, logicalBox, terms } from "../tex/index.js"
import { type LegacyBlock } from "../adapters/lyran-ai-v6.js"
export const reasons = new WeakMap<HTMLElement, NonNullable<TextItem["reason"]>>()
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
export function rich(el: HTMLElement, value: string, macros: Record<string, string>) {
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
  cvdContrast: { vision: keyof CvdContrast; label: string; ratio: number; limit: number }[]
  minCvdContrast: CvdContrast
  strokes: number
  minContrast: number
}
export function partial(pts: XY[], k: number) {
  return k >= 1 || pts.length < 2 ? pts : measured({ points: pts }).draw(k)
}
type Entry = { el: HTMLElement; item: TextItem; box: Box; scale: number; metric?: Metrics }
function anchor(item: TextItem) {
  return item.align === "left" ? 0 : item.align === "right" ? 1 : 0.5
}
function isLabel(p: Block["items"][number]): p is TextItem {
  return p.kind === "text" || p.kind === "tex"
}
export class Frame {
  readonly root: HTMLElement
  readonly stage: SVGSVGElement
  readonly layer: HTMLElement
  readonly notes: SVGSVGElement
  readonly uid = "ly" + serial++
  readonly macros: Record<string, string>
  #kinetic?: ReturnType<typeof kineticLayout>
  #sizes = new Map<string, Metrics>()
  #cueLinks: boolean
  #proseMarks: Mark[] = []
  get marks() {
    return this.#proseMarks.concat(
      this.#entries.flatMap(({ box, scale, metric }) =>
        metric!.marks.map((m) => ({
          id: m.id,
          x: box.x + scale * m.x,
          y: box.y + scale * m.y,
          h: m.h * scale,
        })),
      ),
    )
  }
  #legacy?: HTMLElement
  #texts = new Map<number, { el: HTMLElement; signature: string }>()
  #pool: {
    el: SVGPathElement
    attrs: Record<string, string | number>
    index?: number
    span?: Primitive["sourceSpan"]
    drag?: string
    ball?: string
  }[] = []
  #ink: Barrier[] = []
  #used = 0
  #pathsClipped: string[] = []
  #entries: Entry[] = []
  time = 0
  get labels() {
    return this.#entries.map(({ el, item }) => ({ el, item }))
  }
  #sourceIndex = 0
  #span?: Primitive["sourceSpan"]
  #source(el: SVGElement | HTMLElement) {
    const key = String(this.#sourceIndex)
    if (el.dataset.item !== key) el.dataset.item = key
    const range = this.#span && this.#span.start + ":" + this.#span.end
    if (el.dataset.source !== range) {
      if (range) el.dataset.source = range
      else delete el.dataset.source
    }
  }

  #barriersEnabled = false
  #fills: { points: XY[]; fill: string; alpha: number }[] = []
  #auditing = false
  #fields = new Map<ColorField, { rows: string[][]; update?: (t: number, state: State) => void }>()
  constructor(
    parent: HTMLElement,
    public tape: LyranimTapeV1,
    public block: Block,
    public theme: Theme,
    vectorFields = false,
  ) {
    this.root = html("article", "ly-frame", parent)
    this.root.dataset.block = block.id
    this.root.style.height = block.height + "px"
    this.root.style.background = themes[theme].paper
    this.root.style.color = themes[theme].ink
    this.root.style.setProperty("--ly-rewrite", themes[theme].emerald)
    this.root.style.setProperty("--ly-cancel", themes[theme].coral)
    this.root.style.setProperty("--ly-focus", themes[theme].amber)
    this.#cueLinks = tape.cues?.some((c) => c.action === "connect_terms_arrow") ?? false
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
      if (item.kind === "field") this.#mountField(item, i, vectorFields)
    })
    const legacy = block.items.find((i) => i.kind === "legacy")
    const proseLayout = () => {
      if (this.#legacy && this.#cueLinks)
        this.#proseMarks = terms(this.#legacy, this.root).map((v) => localMark(v, 0, 0))
    }
    if (legacy?.kind === "legacy") {
      this.#legacy = this.#prose(legacy.block)
      this.#legacy.addEventListener("toggle", proseLayout, true)
    }
    const prepare = () => {
      proseLayout()
      this.#sizes.clear()
      for (const item of block.items)
        if (item.kind === "tex") prepareTex(this.layer, item, this.macros)
      const auto = block.items.some((p) => "prefer" in p && p.prefer)
      if (
        !this.#cueLinks &&
        !auto &&
        !block.items.some((p) => p.kind === "arrow" || (p.kind === "path" && p.dock))
      )
        return
      const labels = block.items.filter(isLabel)
      const initial = this.#measure(labels)
      if (
        auto &&
        block.items.some(
          (p) =>
            p.kind === "redraw" || p.effects?.some((e) => e.kind === "move" || e.kind === "along"),
        )
      ) {
        const sizes = new Map<TextItem, XY>()
        for (const [p, box] of initial) {
          const k = p.effects?.some((e) => e.kind === "indicate") ? 1.09 : 1
          sizes.set(p, [box.w * k, box.h * k])
        }
        this.#kinetic = kineticLayout(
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
  }
  #mountField(field: ColorField, index: number, vector: boolean) {
    const {
      at: [x, y],
      width,
      height,
      rows,
      evolution,
    } = field
    const g = svg("g", this.stage, { opacity: field.opacity ?? 1 })
    this.#sourceIndex = index
    this.#span = field.sourceSpan
    this.#source(g)
    const surface: { rows: string[][]; update?: (t: number, state: State) => void } = { rows }
    this.#fields.set(field, surface)
    if (!evolution) return this.#field(field, index, g)
    let last = NaN
    let paint: (colors: string[][]) => void
    if (vector)
      paint = (colors) => {
        g.replaceChildren()
        this.#field({ ...field, rows: colors }, index, g)
      }
    else {
      const n = rows[0].length,
        m = rows.length,
        holder = svg("foreignObject", g, { x, y, width, height, overflow: "hidden" })
      const canvas = html("canvas", "", holder)
      canvas.width = n
      canvas.height = m
      // The end samples are centered on the two edges of the domain.
      canvas.style.cssText =
        "display:block;position:relative;width:" +
        (n * 100) / (n - 1) +
        "%;height:" +
        (m * 100) / (m - 1) +
        "%;left:" +
        -50 / (n - 1) +
        "%;top:" +
        -50 / (m - 1) +
        "%"
      const context = canvas.getContext("2d", { alpha: false })!,
        buffer = context.createImageData(n, m)
      paint = (colors) => {
        let i = 0
        for (const row of colors)
          for (const c of row) {
            const rgb = parseInt(c.slice(1), 16)
            buffer.data[i++] = rgb >> 16
            buffer.data[i++] = (rgb >> 8) & 255
            buffer.data[i++] = rgb & 255
            buffer.data[i++] = 255
          }
        context.putImageData(buffer, 0, 0)
      }
    }
    surface.update = (t, state) => {
      const k = fieldProgress(evolution, t, state.params)
      if (k !== last) {
        paint((surface.rows = fieldColors(evolution, k)))
        last = k
      }
    }
  }
  #field(field: ColorField, index: number, g: SVGGElement) {
    const {
      at: [x, y],
      width,
      height,
      rows,
    } = field
    const n = Math.min(256, Math.ceil(height / 2))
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
        height: height / n,
        "shape-rendering": "crispEdges",
        fill: "url(#" + id + ")",
      })
    }
  }
  #prose(b: LegacyBlock) {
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
  #ballFills = new Map<string, string>()
  #ball(color: string) {
    const existing = this.#ballFills.get(color)
    if (existing) return existing
    const id = this.uid + "ball" + this.#ballFills.size
    const g = svg("radialGradient", this.stage.firstElementChild!, { id, fx: 0.3, fy: 0.3 })
    for (const [offset, t] of [
      [0, 0.85],
      [0.36, 0.25],
      [0.72, -0.3],
      [1, -0.5],
    ])
      svg("stop", g, {
        offset,
        "stop-color": hexMix(color, t > 0 ? "#FFFFFF" : "#000000", Math.abs(t)),
      })
    const paint = "url(#" + id + ")"
    this.#ballFills.set(color, paint)
    return paint
  }
  #paint(pts: XY[], item: Path, k: number, alpha: number, color: string, id?: string, pulse = 0) {
    if (pts.length < 2 || alpha <= 0 || k <= 0) return
    const geometry = k < 1 ? drawnPath({ ...item, points: pts }, k) : item
    const visible = k < 1 ? geometry.points : pts
    const width = item.width ?? 2.5,
      fill = item.fill ? resolve(this.theme, item.fill) : "none"
    if (this.#auditing && fill !== "none")
      this.#fills.push({ points: visible, fill, alpha: alpha * (item.fillOpacity ?? 1) * k })
    // Compare against our last paint, without reading the live DOM for
    // every attribute of every facet. A slot may change owner on any seek.
    const slot =
      this.#pool[this.#used] ??
      (this.#pool[this.#used] = {
        el: svg("path", this.stage, { "stroke-linecap": "round", "stroke-linejoin": "round" }),
        attrs: {},
      })
    this.#used++
    const el = slot.el
    if (slot.index !== this.#sourceIndex || slot.span !== this.#span) {
      slot.index = this.#sourceIndex
      slot.span = this.#span
      this.#source(el)
    }
    const ball = item.ball ? fill : undefined
    if (slot.ball !== ball) {
      slot.ball = ball
      if (ball) el.dataset.ball = ball
      else delete el.dataset.ball
    }
    const attrs: Record<string, string | number> = {
      d: geometry.cubics?.length
        ? cubicData(geometry.cubics, geometry.closed)
        : pathData(visible, geometry.closed),
      fill: item.ball ? this.#ball(fill) : fill,
      "fill-opacity": (item.fillOpacity ?? 1) * k,
      stroke: width ? color : "none",
      "stroke-width": width,
      opacity: alpha,
      "stroke-dasharray": item.dash ?? "none",
      // Temporary emphasis follows the pulse, including its fade back to rest.
      filter:
        this.theme !== "obsidian-cinema"
          ? "none"
          : item.glow
            ? "url(#" + this.uid + ")"
            : pulse > 0
              ? "drop-shadow(0 0 5px " +
                color +
                Math.round(255 * pulse)
                  .toString(16)
                  .padStart(2, "0") +
                ")"
              : "none",
    }
    for (const key in attrs)
      if (attrs[key] !== slot.attrs[key]) el.setAttribute(key, String(attrs[key]))
    slot.attrs = attrs
    if (slot.drag !== id) {
      slot.drag = id
      if (id) el.dataset.drag = id
      else delete el.dataset.drag
      el.style.pointerEvents = id ? "all" : ""
      // Chromium can start a native pan on an SVG path despite touch-action.
      // Limit cancellation to the handle, including when this slot is reused.
      el.ontouchstart = id
        ? (e) => {
            if (e.cancelable) e.preventDefault()
          }
        : null
    }
    if (this.#barriersEnabled) {
      if (width || item.fill) {
        for (const barrier of barriers(visible, width, k >= 1 && item.closed))
          this.#ink.push(barrier)
        if (id || (item.fill && pts.length === 25)) {
          const a = mix(pts[0], pts[12], 0.5)
          this.#ink.push({ a, b: a, radius: dist(a, pts[0]) })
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
        this.#pathsClipped.push("path " + this.#used)
    }
    if (k < 1 && width > 0) {
      // Taper only the light. The point uses the very same length as the ink.
      const light = smooth(Math.min(1, 32 * k, 32 * (1 - k)))
      this.#disc(
        visible.at(-1)!,
        Math.max(2, width * 1.25),
        item.color ?? "ink",
        alpha * light,
        true,
      )
    }
  }
  #disc(
    at: XY,
    r: number,
    color: Color,
    alpha: number,
    glow?: boolean,
    id?: string,
    pulse?: number,
  ) {
    this.#paint(
      arc(at, r, 0, Math.PI * 2, 24),
      { kind: "path", points: [], fill: color, width: 0, glow, closed: true },
      1,
      alpha,
      resolve(this.theme, color),
      id,
      pulse,
    )
  }
  // Measure all reachable label faces at mount, including text revealed
  // late in the scene. Generated labels use the same cache by typography.
  #measure(labels: TextItem[], t?: number) {
    const keys = new Map<TextItem, string>()
    const pending = new Map<string, HTMLElement>()
    for (const p of labels) {
      const face = (value: string, highlight?: string[]) => {
        const key = JSON.stringify([
          p.kind,
          value,
          p.size,
          p.weight,
          p.tracking,
          p.family,
          !!highlight?.length,
        ])
        if (!this.#sizes.has(key) && !pending.has(key)) {
          const el = html("span", "ly-type", this.layer)
          Object.assign(el.style, {
            visibility: "hidden",
            fontSize: (p.size ?? (p.kind === "tex" ? 32 : 18)) + "px",
            fontFamily: "var(--" + (p.family ?? "sans") + ")",
            fontWeight: String(p.weight ?? 400),
            letterSpacing: (p.tracking ?? 0) + "px",
          })
          if (p.kind === "text") el.textContent = value
          else if (highlight?.length) paintTerms(el, value, this.macros, highlight)
          else typeset(el, value, this.macros)
          pending.set(key, el)
        }
        return key
      }
      let key = face(p.value)
      for (const e of p.effects ?? []) {
        if (e.kind !== "match") continue
        if (t === undefined) face(e.tex, e.highlight)
        else if (t >= e.start) key = face(e.tex, e.highlight)
      }
      keys.set(p, key)
    }
    for (const [key, el] of pending) {
      const { x, y, w, h } = logicalBox(el, this.root)
      const marks = terms(el, this.root).map((token) => localMark(token, x, y))
      this.#sizes.set(key, { w, h, marks })
    }
    if (pending.size) {
      if (document.fonts.status === "loading")
        void document.fonts.ready.then(() => pending.forEach((_, key) => this.#sizes.delete(key)))
      for (const el of pending.values()) el.remove()
    }
    const result = new Map<TextItem, Metrics>()
    for (const [p, key] of keys) result.set(p, this.#sizes.get(key)!)
    // Keep the current scene resident even in large blocks. Evict only old
    // generated values when a slider is producing unbounded new labels.
    if (this.#sizes.size > 512 && t !== undefined) {
      const active = new Set(keys.values())
      for (const key of this.#sizes.keys()) if (!active.has(key)) this.#sizes.delete(key)
    }
    return result
  }
  #dockBoxes(raw: Primitive[], t: number, metrics: Map<TextItem, Metrics>, state: State) {
    const boxes = new Map<string, Dock>()
    for (const p of raw) {
      if (!p.id) continue
      const { offset, pulse } = atTime(p, t)
      if (p.kind === "dot")
        boxes.set(p.id, {
          at: (!p.constrained && state.points[p.id]) || add(p.at, offset),
          w: 0,
          h: 0,
          radius: (p.radius ?? 5) * (1 + 0.45 * pulse),
        })
      if (isLabel(p)) {
        const { w, h } = metrics.get(p)!,
          at = add(p.at, offset),
          k = textMotion(p, pulse, 1, t).scale
        at[0] += (0.5 - anchor(p)) * w * (p.reveal === "scale" ? k : 1)
        boxes.set(p.id, { at, w: w * k, h: h * k })
      }
    }
    return boxes
  }
  render(t: number, state: State, notes: Stroke[] = [], audit = false) {
    this.time = t
    const { root, block, theme } = this
    this.#used = 0
    this.#fills = []
    this.#auditing = audit
    this.#ink = []
    this.#pathsClipped = []
    this.#entries = []
    const indices: number[] = [],
      raw = rawItems(
        this.tape,
        block,
        t,
        state,
        theme,
        indices,
        !block.focus?.length || !root.closest(".ly-classroom"),
      )
    for (const item of block.items) {
      if (item.kind === "field") {
        this.#fields.get(item)?.update?.(t, state)
        if (
          clipped(
            { x: item.at[0], y: item.at[1], w: item.width, h: item.height },
            960,
            block.height,
          )
        )
          this.#pathsClipped.push("field")
        continue
      }
    }

    this.#barriersEnabled = audit
    const docked = raw.some((p) => p.kind === "path" && p.dock)
    const metrics =
      this.#cueLinks || docked || raw.some((p) => p.kind === "arrow" || (isLabel(p) && p.prefer))
        ? this.#measure(raw.filter(isLabel), t)
        : new Map<TextItem, Metrics>()
    const docks = docked ? this.#dockBoxes(raw, t, metrics, state) : new Map<string, Dock>()
    const alive = new Set<number>()
    const links: {
      from: string
      to: string
      color: Color
      k: number
      alpha: number
      index: number
      span?: Primitive["sourceSpan"]
    }[] = []
    // Vector subdivision changes the path count. Keep formula identity independent of that count.
    let textIndex = -1
    for (const [j, item] of raw.entries()) {
      this.#sourceIndex = indices[j]
      this.#span = item.sourceSpan ?? block.items[this.#sourceIndex]?.sourceSpan
      // A generated facet already has its final geometry for this pose.
      // Bypass effect and layer allocation only for a single complete path.
      if (
        item.kind === "path" &&
        !item.effects?.length &&
        !item.dock &&
        !item.arrow &&
        !(item.fill && item.glow)
      ) {
        const alpha = item.opacity ?? 1
        if (alpha > 0) this.#paint(item.points, item, 1, alpha, resolve(theme, item.color))
        continue
      }
      if (item.kind === "tex" || item.kind === "text") textIndex++
      const i = textIndex
      const { alpha, draw, pulse, offset } = atTime(item, t)
      if (alpha <= 0 || draw <= 0) continue
      const color = resolve(theme, item.color)
      if (item.kind === "dot") {
        const at = (!item.constrained && item.id && state.points[item.id]) || add(item.at, offset)
        this.#disc(
          at,
          (item.radius ?? 5) * (1 + pulse * 0.45) * draw,
          item.color ?? "ink",
          alpha,
          item.glow,
          item.draggable ? item.id : undefined,
          pulse,
        )
      } else if (item.kind === "path") {
        for (const q of pathsAt(item, t)) {
          const p = positionedPath(q, offset, docks)
          paintLayers(
            pulse ? { ...p, width: (p.width ?? 2.5) * (1 + 0.6 * pulse) } : p,
            draw,
            (q, k) => this.#paint(q.points, q, k, alpha, color, undefined, pulse),
          )
        }
      } else if (item.kind === "arrow")
        links.push({
          from: item.from,
          to: item.to,
          color: item.color ?? "amber",
          k: draw,
          alpha,
          index: this.#sourceIndex,
          span: this.#span,
        })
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
          item.effects?.filter((e) => (e.kind === "match" || e.kind === "cancel") && e.start <= t),
          !!active,
          size,
          item.weight,
          item.tracking,
          item.family,
        ])
        let record = this.#texts.get(i)
        if (!record) {
          // A newly revealed earlier line belongs before any later line that
          // survived the seek. Retain those nodes and their selection ranges.
          record = { el: html("span", "ly-type"), signature: "" }
          const after = this.#entries.at(-1)?.el ?? this.#legacy
          this.layer.insertBefore(record.el, after ? after.nextSibling : this.layer.firstChild)
          this.#texts.set(i, record)
        }
        const el = record.el
        for (const e of item.effects ?? [])
          if (e.kind === "match" && e.sourceSpan && e.start <= t) this.#span = e.sourceSpan
        this.#source(el)
        if (reasons.has(el) && !item.reason) {
          reasons.delete(el)
          delete el.dataset.reason
          el.removeAttribute("tabindex")
          el.removeAttribute("aria-haspopup")
          if (item.kind === "text") {
            el.removeAttribute("role")
            el.removeAttribute("aria-label")
          } else {
            el.setAttribute("role", "math")
            el.setAttribute("aria-label", el.dataset.latex ?? item.value)
          }
        }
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
        const { scale, clip } = textMotion(item, pulse, draw, t)
        Object.assign(el.style, {
          left: at[0] + "px",
          top: at[1] + "px",
          fontSize: size + "px",
          fontWeight: String(item.weight ?? 400),
          letterSpacing: (item.tracking ?? 0) + "px",
          color,
          opacity: String(alpha),
          fontFamily: "var(--" + (item.family ?? "sans") + ")",
          clipPath: clip < 1 ? "inset(-20% " + (100 - 100 * clip) + "% -20% -10%)" : "",
          transformOrigin: item.reveal === "scale" ? (item.align ?? "center") : "",
          transform:
            "translate(" +
            (item.align === "left" ? "0" : item.align === "right" ? "-100%" : "-50%") +
            ",-50%) scale(" +
            scale +
            ")",
        })
        flip?.(root)
        if (item.reason) {
          reasons.set(el, item.reason)
          el.dataset.reason = ""
          el.tabIndex = 0
          el.setAttribute("role", "button")
          el.setAttribute("aria-haspopup", "dialog")
          el.setAttribute(
            "aria-label",
            (el.dataset.latex ?? item.value) + " — " + item.reason.title,
          )
        }
        const metric = flightMetrics(el) ?? metrics.get(item)
        if (metric) at[0] += (0.5 - anchor(item)) * metric.w * (item.reveal === "scale" ? scale : 1)
        this.#entries.push({
          el,
          item,
          box: metric ? boxAt(at, metric.w * scale, metric.h * scale) : boxAt(at, 0, 0),
          metric,
          scale,
        })
      }
    }
    for (const [i, v] of this.#texts)
      if (!alive.has(i)) {
        v.el.remove()
        this.#texts.delete(i)
      }
    const auto = this.#entries.filter((x) => x.item.prefer)
    if (auto.length) {
      const plan = this.#kinetic
      const offsets =
        plan?.plan.clear && !Object.keys(state.points).length ? plan.offsets(t, state.params) : null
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
              layoutInk(raw, t, state, docks),
              this.#entries.filter((x) => !x.item.prefer).map((x) => x.box),
              960,
              block.height,
            )
      auto.forEach((e, i) => {
        const b = (e.box = result[i])
        e.el.style.left =
          b.x +
          b.w / 2 +
          (anchor(e.item) - 0.5) * (e.item.reveal === "scale" ? b.w : e.metric!.w) +
          "px"
        e.el.style.top = b.y + b.h / 2 + "px"
      })
    }
    if (links.length) {
      const tokens = this.marks
      for (const link of links) {
        this.#sourceIndex = link.index
        this.#span = link.span
        const a = tokens.find((v) => v.id === link.from),
          b = tokens.find((v) => v.id === link.to)
        if (a && b) {
          const dir = Math.sign(b.y - a.y) || 1,
            x = a.x,
            y = a.y + dir * (a.h / 2 + 12),
            u = b.x,
            v = b.y - dir * (b.h / 2 + 12)
          const r = dir * Math.min(22, Math.abs(v - y) / 3),
            margin = Math.max(
              30,
              Math.min(
                ...this.#entries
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
          paintLayers(
            { kind: "path", points: p, color: link.color, width: 2, arrow: true },
            link.k,
            (q, k) => this.#paint(q.points, q, k, link.alpha, resolve(theme, link.color)),
          )
        }
      }
    }
    while (this.#pool.length > this.#used) this.#pool.pop()!.el.remove()
    this.annotate(t, notes)
  }
  annotate(t: number, notes: Stroke[]) {
    this.notes.replaceChildren()
    for (const s of [...(this.tape.strokes ?? []), ...notes]) {
      if (s.blockId !== this.block.id) continue
      const stroke = strokeAt(this.tape, s, t)
      if (!stroke) continue
      const { points } = stroke
      if (!/^#[\da-f]{6}$/i.test(s.color)) throw Error("Invalid ink")
      if (this.#barriersEnabled) {
        this.#ink.push(...barriers(points, s.width))
        if (points.some((p) => clipped(boxAt(p, s.width, s.width), 960, this.block.height)))
          this.#pathsClipped.push("ink " + s.id)
      }
      svg("path", this.notes, {
        d: pathData(points),
        stroke: s.color,
        "stroke-width": s.width,
        "stroke-linecap": "round",
        fill: "none",
      })
    }
  }
  audit(): Report {
    const boxes = this.#entries.map((e) => {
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
    const names = this.#entries.map((x) => x.item.value)
    if (this.#legacy)
      for (const el of this.#legacy.querySelectorAll<HTMLElement>("h3,p,.ly-equation,summary")) {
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
    const result = collisions(boxes, this.#ink, 960, this.block.height)
    if (this.root.closest(".ly-cinema") && this.block.focus?.length) {
      const view = this.root.closest(".ly-viewport")!.getBoundingClientRect()
      for (const el of [...this.#entries.map((e) => e.el), ...this.#pool.map((p) => p.el)]) {
        const b = el.getBoundingClientRect()
        if (
          b.left < view.left - 0.1 ||
          b.right > view.right + 0.1 ||
          b.top < view.top - 0.1 ||
          b.bottom > view.bottom + 0.1
        )
          this.#pathsClipped.push("camera: " + el.tagName)
      }
    }
    const low: string[] = [],
      broken = [...this.root.querySelectorAll<HTMLElement>("[data-broken]")].map(
        (n) => n.dataset.broken!,
      )
    let minContrast = 21
    const simulated: Report["cvdContrast"] = [],
      minimum = { deuteranopia: 21, protanopia: 21 }
    function checkVision(a: string, b: string, label: string, limit: number) {
      const ratios = cvdContrast(a, b)
      for (const vision of ["deuteranopia", "protanopia"] as const) {
        const ratio = ratios[vision]
        if (ratio < limit) simulated.push({ vision, label, ratio, limit })
        minimum[vision] = Math.min(minimum[vision], ratio)
      }
    }
    for (const [i, { el, item }] of this.#entries.entries()) {
      const box = boxes[i],
        x = box.x + box.w / 2,
        y = box.y + box.h / 2
      let paper: string = themes[this.theme].paper
      for (const field of this.block.items)
        if (field.kind === "field") {
          const u = (x - field.at[0]) / field.width,
            v = (y - field.at[1]) / field.height
          if (u >= 0 && v >= 0 && u <= 1 && v <= 1) {
            const row = this.#fields.get(field)!.rows[Math.round(v * (field.rows.length - 1))]
            paper = hexMix(paper, row[Math.round(u * (row.length - 1))], field.opacity ?? 1)
          }
        }
      for (const { points, fill, alpha } of this.#fills) {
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
        const fg = hexMix(paper, foreground, opacity)
        checkVision(fg, paper, item.value, limit)
        const ratio = contrast(fg, paper)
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
      clipped: [...this.#pathsClipped, ...result.clipped.map((i) => names[i])],
      broken,
      contrast: low,
      cvdContrast: simulated,
      minCvdContrast: minimum,
      minContrast,
      strokes: this.#ink.length,
    }
  }
}
