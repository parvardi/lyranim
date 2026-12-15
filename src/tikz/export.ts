import { evolvedField } from "../science/visuals.js"
import { type XY, add, sub, cis, hexMix, round, pathData } from "../math.js"
import {
  type LyranimTapeV1,
  type TextItem,
  type Path,
  type ColorField,
  type Color,
  themes,
  resolve,
  atTime,
  progress,
  pathsAt,
  drawnPath,
  path,
} from "../tape.js"
import { type Frame } from "../player/frame.js"
import {
  type Snapshot,
  type FrameOptions,
  snapshot,
  renderStill,
  measuredStill,
} from "../player/still.js"
import {
  rawItems,
  textMotion,
  layoutInk,
  paintLayers,
  atAnchor,
  positionedPath,
  strokeAt,
} from "../player/snapshot.js"
import type { Dock } from "../geometry/ink.js"
import { cubicData } from "../geometry/arc-length.js"
import { solve, boxAt } from "../layout/index.js"
import { checkedOptions, markTex, copyTex, logicalBox, markup } from "../tex/typeset.js"
import { Cursor } from "./syntax.js"
import { texTree } from "../tex/morph-v2.js"

const coord = ([x, y]: XY) => "(" + round(x) + "," + round(y) + ")"
const opacity = (n: number) => (n < 1 ? ",opacity=" + round(n) : "")
const glyphs: Record<string, string> = {
  "\\": "\\textbackslash{}",
  "~": "\\textasciitilde{}",
  "^": "\\textasciicircum{}",
  "−": "$-$",
  "×": "$\\times$",
  "→": "$\\to$",
  "↦": "$\\mapsto$",
  "·": "$\\cdot$",
  π: "$\\pi$",
  "≤": "$\\leq$",
  "≥": "$\\geq$",
  "∞": "$\\infty$",
  "√": "$\\surd$",
  "∈": "$\\in$",
  "⊢": "$\\vdash$",
  "∀": "$\\forall$",
  "∃": "$\\exists$",
  "✓": "$\\checkmark$",
  "•": "$\\bullet$",
}
export function latexText(v: string) {
  return v.replace(/[\\&$#%_{}~^−×→↦·π≤≥∞√∈⊢∀∃✓•]/g, (x) => glyphs[x] ?? "\\" + x)
}
function mathSource(source: string, macros: Record<string, string>) {
  if (
    /(?:\^\^|\\(?:directlua|special|catcode|input|immediate|scantokens|openin|readline|write|usepackage)\b)/i.test(
      source,
    )
  )
    throw Error("Unsafe TeX command")
  markup(source, macros)
  return source.replace(/(?<!\\)%[^\n]*/g, "")
}
export function macroDefinitions(macros: Record<string, string>) {
  checkedOptions("x", macros)
  return Object.entries(macros).map(([k, v]) => {
    if (/\^\^|\\(?:directlua|special|openin|immediate|scantokens|readline)\b|(?<!\\)%/i.test(v))
      throw Error("Unsafe macro")
    const body = new Cursor("{" + v + "}")
    body.group()
    if (body.rest) throw Error("Unbalanced macro")
    const n = Math.max(0, ...[...v.matchAll(/#([1-9])/g)].map((x) => +x[1]))
    return "\\providecommand{" + k + "}" + (n ? "[" + n + "]" : "") + "{" + v + "}"
  })
}
function marked(value: string, ids: string[], macros: Record<string, string>) {
  if (!ids.length) return copyTex(value)
  return markTex(value, macros).replace(/\\htmlId\{([\w-]+)\}/g, (_, id) =>
    ids.includes(id) ? "\\cancel" : "",
  )
}
function pathSyntax(d: string) {
  let n = 0
  return d
    .replace(
      /[ML]([-\d.]+) ([-\d.]+)/g,
      (m, x, y) => (m[0] === "M" ? "" : ++n % 5 ? " -- " : "\n    -- ") + "(" + x + "," + y + ")",
    )
    .replace(
      /C([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+)/g,
      "\n    .. controls ($1,$2) and ($3,$4) .. ($5,$6)",
    )
    .replace(/Z/g, " -- cycle")
}
const font = (p: TextItem) => p.size ?? (p.kind === "tex" ? 32 : 18)
export type Label = {
  item: TextItem
  at: XY
  value: string
  size: number
  alpha: number
  width?: number
  height?: number
  draw?: number
}
/** Pure Node fallback. KaTeX parses the formulas, but a server without a
 * typesetter must estimate text metrics for docking and automatic labels. */
export function portableFrame(
  picture: Pick<Picture, "frame" | "macros" | "label"> & {
    circle: (p: XY, radius: number, color: Color | undefined, alpha: number, tip?: boolean) => void
    measure?: (item: TextItem, value: string, size: number) => XY
    stroke: (
      d: string,
      w: number,
      color: string,
      fill: string,
      alpha: number,
      fillAlpha: number,
      dash: string | undefined,
      ball: boolean | undefined,
      points: XY[],
      closed?: boolean,
    ) => void
  },
) {
  const { tape, block, t, state, theme, notes } = picture.frame
  const raw = rawItems(tape, block, t, state, theme)
  const labels: Label[] = [],
    docks = new Map<string, Dock>()
  for (const item of raw) {
    const { alpha, draw, offset, pulse } = atTime(item, t)
    if (item.kind === "dot" && item.id)
      docks.set(item.id, {
        at: (!item.constrained && state.points[item.id]) || add(item.at, offset),
        w: 0,
        h: 0,
        radius: item.radius ?? 5,
      })
    if (item.kind !== "tex" && item.kind !== "text") continue
    let value = item.value
    const ids: string[] = []
    for (const e of item.effects ?? [])
      if (t >= e.start) {
        if (e.kind === "match" && t >= e.start + e.duration * 0.5) value = e.tex
        if (e.kind === "cancel" && progress(t, e) >= 0.25) ids.push(...e.ids)
      }
    const { scale, clip } = textMotion(item, pulse, draw, picture.frame.t)
    const size = font(item) * scale
    const [w, h] = picture.measure?.(item, value, size) ?? [
      size *
        0.56 *
        (item.kind === "tex"
          ? copyTex(value)
              .replace(/\\[A-Za-z]+/g, "X")
              .replace(/[{}_^\s]/g, "")
          : value
        ).length,
      size * (/\\(?:d?frac|sum|int)\b/.test(value) ? 2.25 : 1.22),
    ]
    if (item.id) docks.set(item.id, { at: atAnchor(item.at, offset, w, item.align), w, h })
    if (alpha > 0 && draw > 0)
      labels.push({
        at: add(item.at, offset),
        item,
        value: item.kind === "tex" ? marked(value, ids, picture.macros) : value,
        size,
        alpha,
        width: w,
        height: h,
        draw: clip,
      })
  }
  const emit = (p: Path, k: number, a: number) => {
    const g = drawnPath(p, k),
      w = p.width ?? 2.5
    if (g.points.length < 2) return
    const d = g.cubics?.length ? cubicData(g.cubics, g.closed) : pathData(g.points, g.closed)
    picture.stroke(
      d,
      w,
      resolve(theme, p.color),
      p.fill ? resolve(theme, p.fill) : "none",
      a,
      (p.fillOpacity ?? 1) * k,
      p.dash,
      p.ball,
      g.points,
      g.closed,
    )
    if (k < 1 && w) picture.circle(g.points.at(-1)!, Math.max(2, w * 1.25), p.color, a, true)
  }
  for (const item of raw) {
    const { draw, alpha, pulse, offset } = atTime(item, t)
    if (!draw || !alpha) continue
    if (item.kind === "dot") {
      const a = (!item.constrained && item.id && state.points[item.id]) || add(item.at, offset),
        radius = (item.radius ?? 5) * (1 + 0.45 * pulse) * draw
      picture.circle(a, radius, item.color, alpha)
    } else if (item.kind === "path")
      for (const q of pathsAt(item, t)) {
        const p = positionedPath(q, offset, docks)
        paintLayers({ ...p, width: (p.width ?? 2.5) * (1 + 0.6 * pulse) }, draw, (q, k) =>
          emit(q, k, alpha),
        )
      }
  }
  const placement = ({ at, item, width: w = 0, height: h = 0 }: Label) => ({
    anchor: atAnchor(at, [0, 0], w, item.align),
    w,
    h,
    normal: item.normal,
    gap: item.gap,
    preserve: item.prefer === "avoid",
  })
  const auto = labels.filter((x) => x.item.prefer)
  const boxes = solve(
    auto.map(placement),
    auto.length ? layoutInk(raw, t, state, docks) : [],
    labels
      .filter((x) => !x.item.prefer)
      .map(placement)
      .map((x) => boxAt(x.anchor, x.w, x.h)),
    960,
    block.height,
  )
  auto.forEach((l, i) => {
    const { x, y, w, h } = boxes[i]
    l.at = [x + (l.item.align === "left" ? 0 : l.item.align === "right" ? w : w / 2), y + h / 2]
  })
  for (const p of raw)
    if (p.kind === "arrow") {
      const { alpha, draw } = atTime(p, t)
      if (!alpha || !draw) continue
      const term = (id: string) =>
        labels.find(
          (l) =>
            l.item.kind === "tex" &&
            markTex(l.item.value, picture.macros).includes("\\htmlId{" + id + "}"),
        )
      const a = term(p.from),
        b = term(p.to)
      if (!a || !b) continue
      const sign = Math.sign(b.at[1] - a.at[1]) || 1,
        y = a.at[1] + sign * (a.height! / 2 + 12),
        v = b.at[1] - sign * (b.height! / 2 + 12)
      const x = Math.max(30, Math.min(a.at[0] - a.width! / 2, b.at[0] - b.width! / 2) - 64)
      paintLayers(
        path(
          [
            [a.at[0], y],
            [x, y],
            [x, v],
            [b.at[0], v],
          ],
          { arrow: true, width: 2, color: p.color ?? "amber" },
        ),
        draw,
        (q, k) => emit(q, k, alpha),
      )
    }
  labels.forEach((l) => picture.label(l))
  for (const s of [...(tape.strokes ?? []), ...notes])
    if (s.blockId === block.id) {
      const p = strokeAt(tape, s, t)
      if (p) emit(p, 1, 1)
    }
}
class Picture {
  lines: string[] = []
  colors = new Map<string, string>()
  cancel = ""
  readonly macros: Record<string, string>
  constructor(readonly frame: Snapshot) {
    this.macros =
      (frame.tape.metadata?.continuity as { macros?: Record<string, string> })?.macros ?? {}
  }
  color(hex: string) {
    const h = hex.toUpperCase()
    if (!/^#[\dA-F]{6}$/.test(h)) throw Error("Invalid export color")
    const name =
      "ly" + (Object.entries(themes[this.frame.theme]).find(([, v]) => v === h)?.[0] ?? h.slice(1))
    this.colors.set(name, h.slice(1))
    return name
  }
  paint(c?: Color) {
    return this.color(resolve(this.frame.theme, c))
  }
  bp(n: number) {
    return round(n * this.frame.camera.zoom * 0.75) + "bp"
  }
  stroke(
    d: string,
    width: number,
    stroke: string,
    fill: string,
    alpha = 1,
    fillAlpha = 1,
    dash?: string | null,
    ball = false,
  ) {
    if (!d || alpha <= 0) return
    const opts: string[] = []
    if (width > 0 && stroke !== "none") {
      opts.push("draw=" + this.color(stroke), "line width=" + this.bp(width))
      if (alpha < 1) opts.push("draw opacity=" + round(alpha))
      if (dash && dash !== "none") {
        const ds = dash.trim().split(/[ ,]+/).map(Number)
        if (ds.some((n) => !Number.isFinite(n) || n < 0)) throw Error("Invalid dash length")
        if (ds.length % 2) ds.push(...ds)
        if (ds.some((n) => n > 0))
          opts.push(
            "dash pattern=" + ds.map((v, i) => (i % 2 ? "off " : "on ") + this.bp(v)).join(" "),
          )
      }
    }
    if (fill !== "none" && fillAlpha > 0) {
      opts.push((ball ? "ball color=" : "fill=") + this.color(fill))
      if (alpha * fillAlpha < 1) opts.push("fill opacity=" + round(alpha * fillAlpha))
    }
    if (opts.length) this.lines.push("  \\path[" + opts.join(", ") + "] " + pathSyntax(d) + ";")
  }
  circle(at: XY, r: number, color: Color | undefined, a: number) {
    this.lines.push(
      "  \\fill[" +
        this.paint(color) +
        opacity(a) +
        "] " +
        coord(at) +
        " circle[radius=" +
        round(0.75 * r) +
        "bp" +
        "];",
    )
  }
  field(p: ColorField) {
    // Keep raw samples editable. PGF interpolates in RGB between horizontal stops.
    const {
      rows,
      width,
      height,
      at: [x, y],
    } = p
    const n = Math.min(256, Math.ceil(height / 2)),
      h = height / n
    this.lines.push("  \\begin{scope}[transparency group,opacity=" + (p.opacity ?? 1) + "]")
    for (let j = 0; j < n; j++) {
      const v = ((j + 0.5) / n) * (rows.length - 1),
        index = Math.floor(v)
      const row = rows[index].map((c, k) => hexMix(c, rows[index + 1][k], v - index))
      const name = "lygradient" + this.lines.length
      const stops = row.map((c, i) => {
        const rgb = [1, 3, 5].map((k) => round(parseInt(c.slice(k, k + 2), 16) / 255))
        return "rgb(" + this.bp((i * width) / (row.length - 1)) + ")=(" + rgb.join(",") + ")"
      })
      this.lines.push(
        "    \\pgfdeclarehorizontalshading{" +
          name +
          "}{" +
          this.bp(h + (j === n - 1 ? 0 : 0.7)) +
          "}{%\n      " +
          stops.join(";\n      ") +
          "}",
        "    \\pgftext[left,top,at={\\pgfpointxy{" +
          round(x) +
          "}{" +
          round(y + j * h) +
          "}}]{\\pgfuseshading{" +
          name +
          "}}",
      )
    }
    this.lines.push("  \\end{scope}")
  }
  label({ item, at, value, size, alpha, width, height, draw = 1 }: Label) {
    if (alpha < 0.0005 || size <= 0.001 || !value.trim()) return
    const math = item.kind === "tex"
    if (math && value.includes("\\cancel{") && item.effects?.some((e) => e.kind === "cancel"))
      this.cancel = this.paint("coral")
    const cue = item.effects?.findLast(
      (e) => e.kind === "match" && e.start + e.duration <= this.frame.t,
    )
    if (math && cue?.kind === "match" && cue.highlight?.length && value === cue.tex) {
      const tree = texTree(value, this.macros)
      const accent = this.paint("emerald")
      for (const token of tree.tokens.sort((a, b) => b.start - a.start))
        if (cue.highlight.includes(token.id)) {
          value =
            value.slice(0, token.start) +
            "{\\textcolor{" +
            accent +
            "}{" +
            value.slice(token.start, token.end) +
            "}}" +
            value.slice(token.end)
        }
    }
    const text = math
      ? "$\\displaystyle " + mathSource(value, this.macros) + "$"
      : (item.family === "mono"
          ? "\\ttfamily "
          : item.family === "serif"
            ? "\\rmfamily "
            : "\\sffamily ") +
        ((item.weight ?? 400) >= 600 ? "\\bfseries " : "") +
        latexText(value)
    const anchor = item.align === "left" ? "west" : item.align === "right" ? "east" : "center"
    const scale = round((size * this.frame.camera.zoom * 72.27) / 960)
    const mask = draw < 1 && width && height
    if (mask) {
      const x = at[0] - (anchor === "west" ? 0 : anchor === "east" ? width : width * 0.5)
      this.lines.push(
        "  \\begin{scope}",
        "  \\clip " +
          coord([x - 0.1 * width, at[1] - height]) +
          " rectangle " +
          coord([x + width * draw, at[1] + height]) +
          ";",
      )
    }
    this.lines.push(
      "  \\node[anchor=" +
        anchor +
        ", text=" +
        this.paint(item.color) +
        ", scale=" +
        scale +
        opacity(alpha) +
        "] at " +
        coord(at) +
        " {" +
        text +
        "};",
    )
    if (mask) this.lines.push("  \\end{scope}")
  }
  /** Capture transformed tokens at their measured locations, including
   * unmatched denominator rules. At rest emit a single editable formula. */
  flight(el: HTMLElement, item: TextItem, root: HTMLElement) {
    const [a, b] = JSON.parse(el.dataset.transition!) as string[]
    const old = el.querySelector(".ly-old")
    const markedTokens = (v: string) => {
      const tree = texTree(v, this.macros)
      const map = new Map(tree.tokens.map((p) => [p.id, v.slice(p.start, p.end)]))
      if (map.size) return map
      const code = markTex(v, this.macros)
      for (const m of code.matchAll(/\\htmlId\{([\w-]+)\}\{/g)) {
        const start = m.index! + m[0].length
        let d = 1,
          i = start
        for (; i < code.length && d; i++) {
          if (code[i] === "\\") i++
          else if (code[i] === "{") d++
          else if (code[i] === "}") d--
        }
        map.set(m[1], code.slice(start, i - 1))
      }
      return map
    }
    const from = markedTokens(a),
      to = markedTokens(b)
    const tokens = el.querySelectorAll<HTMLElement>(
      "[data-term],.frac-line,.ly-trail,.mbin,.mrel,.mopen,.mclose,.mpunct,.mord,.mop",
    )
    if (!el.querySelector("[data-term]")) return false
    for (const node of tokens) {
      if (
        node.parentElement?.closest("[data-term]") ||
        (!node.dataset.term && node.childElementCount)
      )
        continue
      let opacity = 1,
        k = 1
      for (let p: HTMLElement | null = node; p && p !== root; p = p.parentElement) {
        const style = getComputedStyle(p)
        if (style.visibility === "hidden") {
          opacity = 0
          break
        }
        opacity *= +style.opacity
        if (style.transform !== "none") k *= Math.abs(new DOMMatrix(style.transform).a)
      }
      if (opacity < 0.0005 || k < 1e-6) continue
      const box = logicalBox(node, root)
      if (node.classList.contains("frac-line")) {
        const y = box.y + box.h / 2
        this.stroke(
          pathData([
            [box.x, y],
            [box.x + box.w, y],
          ]),
          box.h,
          resolve(this.frame.theme, item.color),
          "none",
          opacity,
        )
      } else if (node.classList.contains("ly-trail")) {
        this.circle([box.x + box.w / 2, box.y + box.h / 2], box.w / 2, item.color, opacity)
      } else {
        const value = node.dataset.term
          ? (old?.contains(node) ? from : to).get(node.dataset.term)
          : node.textContent
              ?.trim()
              .replace(/−/g, "-")
              .replace(/·/g, "\\cdot")
              .replace(/×/g, "\\times")
              .replace(/≤/g, "\\le")
              .replace(/≥/g, "\\ge")
        if (!value) continue
        const range = document.createRange()
        range.selectNodeContents(node)
        const rect = range.getBoundingClientRect(),
          origin = root.getBoundingClientRect()
        this.label({
          item: {
            ...item,
            align: "center",
            effects: undefined,
            color: node.style.color === "var(--ly-rewrite)" ? "emerald" : item.color,
          },
          at: [rect.left + rect.width / 2 - origin.left, rect.top + rect.height / 2 - origin.top],
          size: parseFloat(getComputedStyle(node).fontSize) * k,
          value,
          alpha: opacity,
        })
      }
    }
    return true
  }
  measured(f: Frame) {
    const draw = (svg: SVGSVGElement) => {
      for (const p of svg.querySelectorAll<SVGPathElement>(":scope > path")) {
        const get = (k: string) => p.getAttribute(k)
        this.stroke(
          get("d")!,
          +(get("stroke-width") ?? 1),
          get("stroke") ?? "none",
          p.dataset.ball ?? get("fill") ?? "none",
          +(get("opacity") ?? 1),
          +(get("fill-opacity") ?? 1),
          get("stroke-dasharray"),
          !!p.dataset.ball,
        )
      }
    }
    draw(f.stage)
    for (const { item, el } of f.labels) {
      if (el.dataset.transition && this.flight(el, item, f.root)) continue
      const box = logicalBox(el, f.root)
      const { pulse, draw } = atTime(item, this.frame.t)
      const { scale, clip } = textMotion(item, pulse, draw, this.frame.t)
      const ids: string[] = []
      // Completed strikes remain editable TeX. While a slash is growing
      // use the same 114% span and -32 degree angle as the player's CSS.
      const partial = [...el.querySelectorAll<HTMLElement>(".ly-cancel")].filter((token) => {
        const fraction = Number(token.style.getPropertyValue("--strike"))
        if (fraction >= 1) ids.push(token.dataset.term!)
        return fraction > 0 && fraction < 1
      })
      const value =
        item.kind === "tex"
          ? marked(
              el.dataset.transition ? el.dataset.latex! : (el.dataset.formula ?? item.value),
              ids,
              this.macros,
            )
          : item.value
      this.label({
        item,
        at: [parseFloat(el.style.left), parseFloat(el.style.top)],
        size: font(item) * scale,
        alpha: +el.style.opacity,
        value,
        width: box.w,
        height: box.h,
        draw: clip,
      })
      for (const token of partial) {
        const { x, y, w, h } = logicalBox(token, f.root)
        const p: XY = [x + w / 2, y + h / 2]
        const d = cis(
          (-32 * Math.PI) / 180,
          0.57 * w * Number(token.style.getPropertyValue("--strike")),
        )
        this.stroke(
          pathData([sub(p, d), add(p, d)]),
          0.055 * parseFloat(getComputedStyle(token).fontSize) * scale,
          resolve(this.frame.theme, "coral"),
          "none",
          +el.style.opacity,
        )
      }
    }
    draw(f.notes)
  }

  build(f?: Frame, worksheet = false) {
    const {
      background,
      block,
      camera: { zoom, x, y },
      t,
    } = this.frame
    const height = worksheet ? block.height : 540
    const bounds = "(0,0) rectangle (960," + height + ")"
    if (background) this.lines.push("  \\fill[" + this.paint("paper") + "] " + bounds + ";")
    this.lines.push("  \\clip " + bounds + ";")
    const transform = x || y || zoom !== 1
    if (transform)
      this.lines.push(
        "  \\begin{scope}[shift={" + coord([x, y]) + "},scale=" + Number(zoom.toFixed(7)) + "]",
      )
    for (const p of block.items)
      if (p.kind === "field") this.field(evolvedField(p, t, this.frame.state.params))
    if (f) this.measured(f)
    else portableFrame(this)
    if (!worksheet)
      for (const item of block.items)
        if (item.kind === "legacy") {
          const b = item.block
          const rich = (s: string) =>
            s
              .split(/(\$[^$]+\$)/g)
              .map((q, i) =>
                i % 2 ? "$" + mathSource(q.slice(1, -1), this.macros) + "$" : latexText(q),
              )
              .join("")
          const body = [
            "\\textbf{" + rich(b.title) + "}",
            b.tikz ? "\\vspace{" + this.bp(b.diagramHeight ?? 300) + "}" : "",
            ...(
              [
                b.before,
                b.tex ? "$\\displaystyle " + b.tex + "$" : "",
                b.text,
                b.after,
                b.question,
              ].filter(Boolean) as string[]
            ).map(rich),
          ].filter(Boolean)
          this.lines.push(
            "  \\node[anchor=north west, text=" +
              this.paint("ink") +
              ", text width=500pt, scale=" +
              round(1.24 * zoom) +
              "] at (32,18) {\\sffamily " +
              body.join("\\par ") +
              "};",
          )
        }
    if (transform) this.lines.push("  \\end{scope}")
    // A worksheet wraps this group in a horizontal resizebox. Each
    // unsuppressed newline after a color definition adds a space there.
    const tail = worksheet ? "%" : ""
    return [
      "% Lyranim frame at " +
        round(t) +
        " s. Coordinates are CSS pixels, measured from the top left.",
      ...[...this.colors].map(([name, h]) => "\\definecolor{" + name + "}{HTML}{" + h + "}" + tail),
      ...(this.cancel
        ? ["\\renewcommand{\\CancelColor}{\\color{" + this.cancel + "}}" + tail]
        : []),
      "\\begin{tikzpicture}[x=.75bp, y=-.75bp, line cap=round, line join=round, every node/.style={inner sep=0pt,outer sep=0pt}]",
      "  \\useasboundingbox " + bounds + ";",
      ...this.lines,
      "\\end{tikzpicture}" + tail,
    ].join("\n")
  }
}
export function worksheetPicture(f: Frame) {
  return new Picture({
    ...snapshot(f.tape, f.block.start * 1000, { theme: f.theme, background: false }),
    block: f.block,
    camera: { x: 0, y: 0, zoom: 1 },
    t: f.time,
  }).build(f, true)
}
function documentFor(s: Snapshot, f?: Frame) {
  const picture = new Picture(s)
  return [
    "\\documentclass[tikz,border=8pt]{standalone}",
    "\\usepackage[T1]{fontenc}",
    "\\usepackage{lmodern,amsmath,amssymb,cancel}",
    ...macroDefinitions(picture.macros),
    "\\begin{document}",
    picture.build(f),
    "\\end{document}",
    "",
  ].join("\n")
}
/** Standalone publication source. The default frame is the end of the scene.
 * The browser variant reads real type metrics. Await toTikzTexMeasured if fonts are still loading. */
export function toTikzTex(
  tape: LyranimTapeV1,
  timestampMs = tape.duration * 1000,
  options: FrameOptions = {},
) {
  const s = snapshot(tape, timestampMs, options)
  if (typeof document === "undefined" || !document.body) return documentFor(s)
  const still = renderStill(s)
  try {
    return documentFor(s, still.frame)
  } finally {
    still.dispose()
  }
}
/** Await fonts and export the frame at timestampMs as standalone TikZ. */
export function toTikzTexMeasured(
  tape: LyranimTapeV1,
  timestampMs = tape.duration * 1000,
  options: FrameOptions = {},
) {
  const s = snapshot(tape, timestampMs, options)
  return measuredStill(s, (f) => documentFor(s, f))
}
