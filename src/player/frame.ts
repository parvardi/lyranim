import {hexMix,
  type XY,
  add,
  scale,
  mix,
  sub,
  norm,
  lerp,
  clamp,
  dist,
  round,
  arc,
  pathData,
} from "../math.js"
import {
  type Block,
  type Primitive,
  type Path,
  type Theme,
  type LyranimTapeV1,
  type Color,
  type TextItem,type ColorField,
  type Stroke,
  atTime,
  resolve,
  redrawFrame,
  progress,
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
  if (k >= 1) return pts
  const lengths = pts.slice(1).map((p, i) => dist(pts[i], p))
  let left = lengths.reduce((a, b) => a + b, 0) * k
  for (let i = 0; i < lengths.length; i++) {
    if (left <= lengths[i])
      return [...pts.slice(0, i + 1), mix(pts[i], pts[i + 1], left / (lengths[i] || 1))]
    left -= lengths[i]
  }
  return pts
}
export function arrowHead(a: XY, b: XY, len = 10) {
  const v = scale(sub(b, a), len / (dist(a, b) || 1)),
    o = sub(b, v),
    w: XY = [v[1] * 0.45, -v[0] * 0.45]
  return [add(o, w), b, sub(o, w)]
}
type Entry = { el: HTMLElement; item: TextItem; box: Box; flip?: ReturnType<typeof formula> }
export class Frame {
  readonly root: HTMLElement
  readonly stage: SVGSVGElement
  readonly layer: HTMLElement
  readonly notes: SVGSVGElement
  readonly uid = "ly" + serial++
  readonly macros: Record<string, string>
  private legacy?: HTMLElement
  private texts = new Map<number, { el: HTMLElement; signature: string }>()
  private pool: SVGPathElement[] = []
  private ink: Barrier[] = []
  private used = 0
  private pathsClipped: string[] = []
  private entries: Entry[] = []
  private rawItems: Primitive[] = []
  private barriersEnabled = false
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
    block.items.forEach((item,i)=>{if(item.kind==="field")this.field(item,i)})
    const legacy = block.items.find((i) => i.kind === "legacy")
    if (legacy?.kind === "legacy") this.legacy = this.prose(legacy.block)
  }
  private field(field:ColorField,index:number){
    const {at:[x,y],width,height,rows}=field
    if(rows.length<2||rows.length>256||rows.some(row=>row.length!==rows[0].length||row.length<2||row.length>256||row.some(color=>!/^#[a-f0-9]{6}$/i.test(color))))throw Error("Invalid colour field")
    const n=Math.min(256,Math.ceil(height/2)),g=svg("g",this.stage,{opacity:field.opacity??1})
    const defs=svg("defs",g)
    for(let i=0;i<n;i++){
      const v=(i+.5)/n*(rows.length-1),j=Math.floor(v)
      const id=this.uid+"r"+index+"_"+i,gradient=svg("linearGradient",defs,{id})
      rows[j].forEach((a,k)=>svg("stop",gradient,{offset:k/(rows[j].length-1),"stop-color":hexMix(a,rows[j+1][k],v-j)}))
      svg("rect",g,{x,y:y+i*height/n,width,height:height/n+(i===n-1?0:.65),fill:"url(#"+id+")"})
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
    const width = item.width ?? 2.5,
      fill = item.fill ? resolve(this.theme, item.fill) : "none"
    const el = this.pool[this.used] ?? (this.pool[this.used] = svg("path", this.stage))
    this.used++
    attr(el, {
      d: pathData(pts, item.closed),
      fill,
      "fill-opacity": (item.fillOpacity ?? 1) * k,
      stroke: width ? color : "none",
      "stroke-width": width,
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      opacity: alpha,
      "stroke-dasharray": k < 1 ? "1" : (item.dash ?? "none"),
      "stroke-dashoffset": k < 1 ? 1 - k : 0,
      filter: item.glow && this.theme === "obsidian-cinema" ? "url(#" + this.uid + ")" : "none",
    })
    if (k < 1) el.setAttribute("pathLength", "1")
    else el.removeAttribute("pathLength")
    if (id) {
      el.dataset.drag = id
      el.style.pointerEvents = "all"
    } else {
      delete el.dataset.drag
      el.style.pointerEvents = ""
    }
    const visible = k < 1 ? partial(item.closed ? [...pts, pts[0]] : pts, k) : pts
    if (this.barriersEnabled) {
      if (width || item.fill) {
        this.ink.push(...barriers(visible, width, k >= 1 && item.closed))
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
      const head = (a: XY, b: XY) =>
        this.paint(
          arrowHead(a, b, Math.min(dist(a, b) * 0.8, 7 + width)),
          { kind: "path", points: [], width: 1, closed: true, fill: item.color ?? "ink" },
          1,
          alpha,
          color,
        )
      head(visible.at(-2)!, visible.at(-1)!)
      if (item.arrow === "both") head(visible[1], visible[0])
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
  render(t: number, state: State, notes: Stroke[] = [], audit = false) {
    const { root, block, theme } = this
    this.used = 0
    this.ink = []
    this.pathsClipped = []
    this.entries = []
    const raw: Primitive[] = []
    for (const item of block.items) {
      if(item.kind==="field"){if(clipped({x:item.at[0],y:item.at[1],w:item.width,h:item.height},960,block.height))this.pathsClipped.push("field");continue}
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
            ? expandModel(item.model, t, state)
            : redrawFrame(item, t, state.params)
        for (const p of list)
          raw.push(item.effects ? { ...p, effects: [...item.effects, ...(p.effects ?? [])] } : p)
      } else raw.push(item)
    }
    this.rawItems = raw
    this.barriersEnabled = audit || raw.some((p) => "prefer" in p && p.prefer === "auto")
    const alive = new Set<number>()
    const links: { from: string; to: string; color: Color; k: number }[] = []
    for (const [i, item] of raw.entries()) {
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
        this.paint(
          offset[0] || offset[1] ? item.points.map((p) => add(p, offset)) : item.points,
          pulse ? { ...item, width: (item.width ?? 2.5) * (1 + 0.6 * pulse), glow: true } : item,
          draw,
          alpha,
          color,
        )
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
          active ? t : null,
        ])
        let record = this.texts.get(i)
        if (!record) {
          record = { el: html("span", "ly-type", this.layer), signature: "" }
          this.texts.set(i, record)
        }
        const el = record.el
        let flip: Entry["flip"]
        if (record.signature !== sig) {
          record.signature = sig
          el.className = "ly-type"
          delete el.dataset.broken
          delete el.dataset.latex
          if (item.kind === "tex") flip = formula(el, item, t, this.macros)
          else el.textContent = item.value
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
          transform: "translate(" + (item.align==="left"?"0":item.align==="right"?"-100%":"-50%") + ",-50%) scale(" + (1 + 0.09 * pulse) + ")",
        })
        this.entries.push({ el, item, box: boxAt(at, 0, 0), flip })
      }
    }
    for (const [i, v] of this.texts)
      if (!alive.has(i)) {
        v.el.remove()
        this.texts.delete(i)
      }
    if (this.barriersEnabled || links.length)
      for (const entry of this.entries) entry.box = logicalBox(entry.el, root)
    const auto = this.entries.filter((x) => x.item.prefer)
    if (auto.length) {
      const result = solve(
        auto.map(({ item, box }) => ({
          anchor: [box.x + box.w / 2, box.y + box.h / 2],
          w: box.w,
          h: box.h,
          normal: item.normal,
          gap: item.gap,
        })),
        this.ink,
        this.entries.filter((x) => !x.item.prefer).map((x) => x.box),
        960,
        block.height,
      )
      auto.forEach((e, i) => {
        const b = (e.box = result[i])
        e.el.style.left = b.x + b.w / 2 + "px"
        e.el.style.top = b.y + b.h / 2 + "px"
      })
    }
    for (const e of this.entries) e.flip?.(root)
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
            margin = Math.max(30,Math.min(...this.entries.filter(e=>e.box.y>Math.min(y,v)-100&&e.box.y<Math.max(y,v)+100).map(e=>e.box.x),x,u)-64),p: XY[] = [[x, y]]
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
      const points=partial(s.points.map(p=>[p.localX,p.localY]),k)
      if(this.barriersEnabled){
        this.ink.push(...barriers(points,s.width))
        if(points.some(p=>clipped(boxAt(p,s.width,s.width),960,this.block.height)))this.pathsClipped.push("ink "+s.id)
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
      const b=logicalBox(e.el,this.root)
      for(const node of e.el.querySelectorAll("[data-flip],.ly-old")){
       const q=logicalBox(node,this.root),x=Math.min(b.x,q.x),y=Math.min(b.y,q.y)
       b.w=Math.max(b.x+b.w,q.x+q.w)-x;b.h=Math.max(b.y+b.h,q.y+q.h)-y;b.x=x;b.y=y
      }
      return b
    })
    const result = collisions(boxes, this.ink, 960, this.block.height)
    const low: string[] = [],
      broken = [...this.root.querySelectorAll<HTMLElement>("[data-broken]")].map(
        (n) => n.dataset.broken!,
      )
    let minContrast = 21
    for (const { el, item } of this.entries) {
      const ratio = contrast(resolve(this.theme, item.color), themes[this.theme].paper)
      if (ratio < ((item.size ?? (item.kind === "tex" ? 32 : 18)) >= 24 ? 3 : 4.5))
        low.push(item.value)
      minContrast = Math.min(minContrast, ratio)
    }
    const names = this.entries.map((x) => x.item.value)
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
