import { preparePaper } from "../player/styles.js"
import { type XY, count, dist } from "../math.js"
import { implicit } from "../graphing/curves.js"
import { ArcLengthLUT } from "../geometry/arc-length.js"
import { typeset } from "./typeset.js"

/** Sample the visible ink of a typeset formula once, at authoring time.
 * Returned rings are centred, y-up, with the longer extent normalized to 2.
 * This is an outline approximation, not a font or an executable tape. */
export async function glyphContours(
  source: string,
  options: { resolution?: number; macros?: Record<string, string> } = {},
): Promise<XY[][]> {
  const resolution = count(options.resolution ?? 384, 1024)
  if (resolution < 32) throw RangeError("Glyph resolution must be at least 32")
  const root = document.createElement("div"),
    el = document.createElement("span")
  root.className = "ly-frame"
  root.style.cssText = "position:fixed;visibility:hidden;overflow:visible;top:0;left:-10000px"
  el.className = "ly-type"
  el.style.cssText = "font-size:240px;left:0;top:0;width:max-content"
  preparePaper(root)
  root.append(el)
  document.body.append(root)
  try {
    typeset(el, source, options.macros)
    if (el.dataset.broken) throw Error(el.dataset.broken)
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    const words: Text[] = []
    while (walker.nextNode()) {
      const node = walker.currentNode as Text
      if (node.data.replace(/[\s\u200b]/g, "") && !node.parentElement?.closest("svg"))
        words.push(node)
    }
    const marks = words.map((node) => {
      const marker = document.createElement("span")
      marker.style.cssText = "display:inline-block;width:0;height:0;vertical-align:baseline"
      node.after(marker)
      return marker
    })
    el.getBoundingClientRect()
    await document.fonts.ready
    const box = el.getBoundingClientRect()
    const s = (resolution - 8) / Math.max(box.width, box.height)
    if (!Number.isFinite(s)) throw Error("No measurable glyph")
    const canvas = document.createElement("canvas")
    canvas.width = canvas.height = resolution
    const ctx = canvas.getContext("2d")!
    ctx.translate(resolution / 2, resolution / 2)
    ctx.scale(s, s)
    ctx.translate(-box.x - box.width / 2, -box.y - box.height / 2)
    words.forEach((node, i) => {
      const css = getComputedStyle(node.parentElement!)
      ctx.font = [css.fontStyle, css.fontWeight, css.fontSize, css.fontFamily].join(" ")
      const range = document.createRange()
      range.selectNodeContents(node)
      ctx.fillText(node.data, range.getBoundingClientRect().x, marks[i].getBoundingClientRect().top)
    })
    for (const rule of el.querySelectorAll(
      ".frac-line,.overline-line,.underline-line,.hline,.vline",
    )) {
      const r = rule.getBoundingClientRect()
      ctx.fillRect(r.x, r.y, r.width, r.height)
    }
    for (const part of el.querySelectorAll<SVGPathElement>("svg path")) {
      const m = part.getScreenCTM(),
        d = part.getAttribute("d")
      if (!m || !d) continue
      ctx.save()
      const clip = part.closest(".hide-tail")?.getBoundingClientRect()
      if (clip) {
        ctx.beginPath()
        ctx.rect(clip.x, clip.y, clip.width, clip.height)
        ctx.clip()
      }
      ctx.transform(m.a, m.b, m.c, m.d, m.e, m.f)
      ctx.fill(new Path2D(d))
      ctx.restore()
    }
    const data = ctx.getImageData(0, 0, resolution, resolution).data
    const n = resolution - 1
    const loops = implicit(
      (x, y) => data[4 * (Math.round(x) + Math.round(y) * resolution) + 3],
      [0, n, 0, n],
      n,
      127.5,
    )
    let l = Infinity,
      r = -Infinity,
      b = Infinity,
      t = -Infinity
    for (const line of loops) {
      if (dist(line[0], line.at(-1)!) > 1e-6)
        throw Error("Clipped glyph. Increase resolution or simplify the formula.")
      for (const [x, y] of line) {
        l = Math.min(l, x)
        r = Math.max(r, x)
        b = Math.min(b, y)
        t = Math.max(t, y)
      }
    }
    if (!loops.length) throw Error("No glyph ink")
    const size = Math.max(r - l, t - b)
    return loops
      .map((line) => ({ line, length: new ArcLengthLUT(line).length }))
      .sort((a, b) => b.length - a.length)
      .map(({ line }) => line.map(([x, y]): XY => [(2 * x - l - r) / size, (t + b - 2 * y) / size]))
  } finally {
    root.remove()
  }
}
export const texContours = glyphContours
