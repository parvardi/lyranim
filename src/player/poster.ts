import katex, { type KatexOptions } from "katex"
import { round, count, dist, hexMix, seq } from "../math.js"
import { type LyranimTapeV1, type TextItem, resolve, themes } from "../tape.js"
import {
  type Box,
  type Barrier,
  boxAt,
  barriers,
  collisions,
  contrast,
  clipped,
} from "../layout/index.js"
import { checkedOptions } from "../tex/typeset.js"
import { portableFrame } from "../tikz/export.js"
import { evolvedField } from "../science/visuals.js"
import { type FrameOptions, snapshot } from "./still.js"
import { cameraAt, atAnchor } from "./snapshot.js"

export type PosterOptions = Omit<FrameOptions, "background"> & {
  /** Uniform intervals. Both endpoints are also candidates. */
  samples?: number
  /** Select a specific frame in seconds instead of ranking the candidates. */
  time?: number
}
const escape = (s: string) =>
  s
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
const translate = (x: number, y: number) => "translate(" + round(x) + " " + round(y) + ")"

// Use the pinned KaTeX parser and its MathML tree for semantic glyphs. Only
// emit our own SVG elements. Tape markup, ids and styles never enter the SVG.
type MathNode = {
  type?: string
  text?: string
  children?: MathNode[]
  attributes?: Record<string, string>
}
type Run = { w: number; h: number; svg: string }
function run(
  { type, children = [], text, attributes }: MathNode,
  size: number,
  italic = false,
): Run {
  if (text !== undefined) {
    const w =
      size *
      [...text].reduce(
        (s, c) =>
          s +
          (/\s/.test(c)
            ? 0.31
            : /[il.,'|]/.test(c)
              ? 0.32
              : /[MWΣ∑]/.test(c)
                ? 0.87
                : /[a-z]/.test(c)
                  ? 0.5
                  : 0.57),
        0,
      )
    return {
      w,
      h: size * 1.2,
      svg: w
        ? '<text y="' +
          round(size * 0.33) +
          '" font-size="' +
          round(size) +
          '" textLength="' +
          round(w) +
          '" lengthAdjust="spacingAndGlyphs"' +
          (italic ? ' font-style="italic"' : "") +
          ">" +
          escape(text) +
          "</text>"
        : "",
    }
  }
  if (attributes?.mathvariant === "double-struck") {
    const v = children.map((p) => p.text ?? "").join("")
    if (/^[A-Z]+$/.test(v))
      return run(
        {
          text: v.replace(
            /[A-Z]/g,
            (c) =>
              "ℂℍℕℙℚℝℤ"["CHNPQRZ".indexOf(c)] ??
              String.fromCodePoint(0x1d538 + c.charCodeAt(0) - 65),
          ),
        },
        size,
      )
  }
  const stack =
    type === "mfrac" ||
    type === "mtable" ||
    type === "munder" ||
    type === "mover" ||
    type === "munderover"
  const script = type === "msub" || type === "msup" || type === "msubsup"
  const parts = children.map((p, i) =>
    run(
      p,
      size * (type === "mfrac" ? 0.85 : i && (script || (stack && type !== "mtable")) ? 0.68 : 1),
      type === "mi" && !attributes?.mathvariant,
    ),
  )
  // Bars stretch to the measured base and share its baseline. Using a
  // separate text row leaves an accent floating above e.g. a sample mean.
  if (
    (type === "mover" || type === "munder") &&
    /^[‾ˉ]$/.test(children[1]?.children?.[0]?.text ?? "")
  ) {
    const p = parts[0],
      y = type === "mover" ? -p.h / 2 : p.h / 2 - size * 0.05
    return {
      ...p,
      svg:
        p.svg +
        '<rect y="' +
        round(y) +
        '" width="' +
        round(p.w) +
        '" height="' +
        round(size * 0.05) +
        '"/>',
    }
  }
  if (type === "mover") parts.reverse()
  if (type === "munderover") parts.unshift(parts.pop()!)
  if (type === "msqrt" || type === "mroot") {
    const p = parts[0],
      root = run({ text: "√" }, size)
    const index = type === "mroot" ? run(children[1], size * 0.48) : undefined
    const x = index?.w ?? 0,
      w = x + root.w + p.w,
      h = Math.max(size * 1.4, p.h + size * 0.15)
    return {
      w,
      h,
      svg:
        (index ? '<g transform="' + translate(0, -size * 0.4) + '">' + index.svg + "</g>" : "") +
        '<g transform="' +
        translate(x, 0) +
        " scale(1 " +
        h / (size * 1.2) +
        ')">' +
        root.svg +
        '</g><g transform="' +
        translate(w - p.w, 0) +
        '">' +
        p.svg +
        '</g><rect x="' +
        round(w - p.w) +
        '" y="' +
        round(-p.h / 2) +
        '" width="' +
        round(p.w) +
        '" height="' +
        round(size * 0.05) +
        '"/>',
    }
  }
  const gap = size * (type === "mo" ? 0.13 : type === "mtd" ? 0.3 : 0)
  let x = gap,
    w = 2 * gap,
    h = size * 1.15,
    svg = ""
  if (stack) {
    w = Math.max(0, ...parts.map((p) => p.w)) + size * 0.18
    h = parts.reduce((s, p) => s + p.h, 0)
  }
  let y = -h / 2
  for (const [i, p] of parts.entries()) {
    const dy = script && i ? size * (type === "msup" || i === 2 ? -0.44 : 0.28) : 0
    svg +=
      '<g transform="' +
      translate(stack ? (w - p.w) / 2 : x, stack ? y + p.h / 2 : dy) +
      '">' +
      p.svg +
      "</g>"
    if (stack) {
      y += p.h
      if (!i && type === "mfrac" && attributes?.linethickness !== "0px")
        svg +=
          '<rect y="' +
          round(y) +
          '" width="' +
          round(w) +
          '" height="' +
          round(size * 0.05) +
          '"/>'
    } else {
      h = Math.max(h, p.h + 2 * Math.abs(dy))
      if (type !== "msubsup" || i !== 1) {
        x += p.w
        w += p.w
      } else w += Math.max(0, p.w - parts[2].w)
    }
  }
  if (type === "menclose")
    svg +=
      '<path d="M0 ' +
      round(h / 2) +
      "L" +
      round(w) +
      " " +
      round(-h / 2) +
      '" stroke="currentColor"/>'
  return {
    w,
    h,
    svg:
      type !== "menclose" && parts.length === 1 && !stack && !gap && !script ? parts[0].svg : svg,
  }
}

/** Deterministic, DOM-free poster. The selected tape time is in data-time (seconds). */
export function renderPosterSvg(tape: LyranimTapeV1, options?: PosterOptions): string {
  const base = snapshot(tape, 0, options)
  const { theme, state } = base,
    paper = themes[theme].paper
  const macros = (tape.metadata?.continuity as { macros?: Record<string, string> })?.macros ?? {}
  const cache = new Map<string, Run>()
  function typeset(item: TextItem, value: string, size: number) {
    const key = item.kind + size + ":" + value
    let r = cache.get(key)
    if (!r) {
      const tree =
        item.kind === "text"
          ? { text: value }
          : (
              katex as unknown as { __renderToDomTree: (v: string, opts: KatexOptions) => MathNode }
            ).__renderToDomTree(value, { ...checkedOptions(value, macros), output: "mathml" })
              .children![0].children![0].children![0]
      r = run(tree, size)
      cache.set(key, r)
    }
    return r
  }
  const n = count(options?.samples ?? 20, 120),
    time = options?.time
  if (time !== undefined && !(Number.isFinite(time) && time >= 0 && time <= tape.duration))
    throw RangeError("Invalid poster time")
  const times = time === undefined ? seq(n + 1, (i) => tape.duration * (i / n)) : [time]
  let best = -Infinity,
    poster = ""
  for (const t of times) {
    const source = tape.blocks.findLast((b) => b.start <= t) ?? tape.blocks[0],
      camera = cameraAt(source, t)
    const block = { ...source, items: [...source.items] }
    for (const p of source.items)
      if (p.kind === "legacy") {
        const b = p.block
        block.items.push({ kind: "text", value: b.title, at: [480, 32], size: 25 })
        if (b.tex)
          block.items.push({
            kind: "tex",
            value: b.tex,
            at: [480, b.tikz ? (b.diagramHeight ?? 300) + 100 : block.height / 2],
            size: 28,
          })
      }
    const { x, y, zoom } = camera
    const ink: Barrier[] = [],
      boxes: Box[] = []
    let score = 0,
      issues = 0,
      body = ""
    const weight = (c: string, a: number) =>
      Math.min(1, (contrast(paper, hexMix(paper, c, a)) - 1) / 4)
    const outside = (b: Box) =>
      clipped(b, 960, block.height) ||
      clipped({ x: x + b.x * zoom, y: y + b.y * zoom, w: b.w * zoom, h: b.h * zoom })
    for (const p of block.items)
      if (p.kind === "field") {
        const { at, width, height, rows } = evolvedField(p, t, state.params)
        const dx = width / rows[0].length,
          dy = height / rows.length
        body +=
          '<g transform="' +
          translate(...at) +
          " scale(" +
          dx +
          " " +
          dy +
          ')" opacity="' +
          (p.opacity ?? 1) +
          '" shape-rendering="crispEdges">'
        for (const [i, row] of rows.entries())
          for (const [j, c] of row.entries()) {
            body += '<path fill="' + c + '" d="M' + j + " " + i + 'h1v1h-1Z"/>'
            score += (weight(c, p.opacity ?? 1) * dx * dy) / 5000
          }
        body += "</g>"
      }
    portableFrame({
      frame: { ...base, block, camera, t },
      macros,
      measure(item, value, size) {
        const { w, h } = typeset(item, value, size)
        return [w, h]
      },
      stroke(d, w, c, fill, a, opacity, dash, _ball, points, closed) {
        if (w) for (const seg of barriers(points, w, closed)) ink.push(seg)
        if (points.some((p) => outside(boxAt(p, w, w)))) issues++
        let length = 0
        for (let i = 1; i < points.length; i++) length += dist(points[i - 1], points[i])
        score +=
          Math.min(3, length / 120) *
          (w ? weight(c, a) : fill === "none" ? 0 : weight(fill, a * opacity))
        body +=
          '<path d="' +
          d +
          '" stroke="' +
          c +
          '" stroke-width="' +
          w +
          '" fill="' +
          fill +
          '" opacity="' +
          a +
          '" fill-opacity="' +
          opacity +
          '"' +
          (dash ? ' stroke-dasharray="' + dash + '"' : "") +
          "/>"
      },
      circle(p, r, c, a, tip) {
        const color = resolve(theme, c)
        // A temporary drawing tip is still visible ink. Reward only mathematical points.
        if (!tip) score += Math.min(1, (r / 5) ** 2) * weight(color, a)
        ink.push({ a: p, b: p, radius: r })
        if (outside(boxAt(p, r * 2, r * 2))) issues++
        body +=
          '<circle cx="' +
          round(p[0]) +
          '" cy="' +
          round(p[1]) +
          '" r="' +
          round(r) +
          '" fill="' +
          color +
          '" opacity="' +
          a +
          '"/>'
      },
      label({ item, value, size, at, alpha, draw = 1 }) {
        const { w, h, svg } = typeset(item, value, size),
          color = resolve(theme, item.color)
        const b = boxAt(atAnchor(at, [0, 0], w, item.align), w, h)
        boxes.push(b)
        if (outside(b)) issues++
        if (
          draw < 1 ||
          item.effects?.some((e) => e.kind === "match" && t > e.start && t < e.start + e.duration)
        )
          issues++
        score +=
          (item.kind === "tex" ? 3 : 1) * Math.min(2, (w + h) / 90) * weight(color, alpha) * draw
        const family =
          item.kind === "tex"
            ? "serif"
            : item.family === "mono"
              ? "monospace"
              : item.family === "serif"
                ? "serif"
                : "sans-serif"
        const visible =
          draw < 1
            ? '<svg width="' +
              round(w * draw) +
              '" y="' +
              round(-h / 2) +
              '" height="' +
              round(h) +
              '" overflow="hidden"><g transform="' +
              translate(0, h / 2) +
              '">' +
              svg +
              "</g></svg>"
            : svg
        body +=
          '<g transform="' +
          translate(b.x, b.y + h / 2) +
          '" opacity="' +
          alpha +
          '" font-family="' +
          family +
          '" font-weight="' +
          (item.weight ?? 400) +
          '" fill="' +
          color +
          '" color="' +
          color +
          '">' +
          visible +
          "</g>"
      },
    })
    issues += collisions(boxes, ink, 960, block.height).overlaps.length
    // A clean, informative frame always outranks a collision. Empty frames
    // come last. Prefer the later frame when the information is unchanged.
    if (t >= tape.duration * 0.15) score *= 1.04
    const rank = score > 0 ? 1 - 1 / (1 + score) - issues : -Infinity
    if (rank >= best) {
      best = rank
      poster =
        '<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540" viewBox="0 0 960 540" data-time="' +
        t +
        '" data-issues="' +
        issues +
        '"><title>' +
        escape(tape.title) +
        '</title><rect width="960" height="540" fill="' +
        paper +
        '"/><g transform="' +
        translate(x, y) +
        " scale(" +
        zoom +
        ')" stroke-linecap="round" stroke-linejoin="round">' +
        body +
        "</g></svg>"
    }
  }
  return poster
}
