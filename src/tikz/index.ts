import { checkedOptions } from "../tex/typeset.js"
import { type XY, finite } from "../math.js"
import { type LyranimTapeV1, type ColorField, type Primitive, parseTape, model } from "../tape.js"
import { sliders } from "../adapters/lyran-ai-v6.js"
import { type TikzOptions, picture } from "./compiler.js"
import { compileAxis, compileCD } from "./environments.js"
import { Cursor, options } from "./syntax.js"
export { pgfMath, tikzCoordinate } from "./syntax.js"
export { pathIntersections } from "./paths.js"
export type { TikzOptions } from "./compiler.js"

export function compileTikz(
  source: string,
  config: TikzOptions = {},
): {
  fields?: ColorField[]
  items: Primitive[]
  coordinates: Record<string, XY>
  origin: XY
  scale: number
} {
  if (
    typeof source !== "string" ||
    source.length > (source.includes("\\pgfdeclarehorizontalshading") ? 4000000 : 250000) ||
    /\\(?:input|include|def|global|write|read|newcommand|catcode|csname|special|directlua|openout|usepackage)\b/.test(
      source.replace(/^[\s\S]*?(?=\\begin\{document\})/, ""),
    )
  )
    throw Error("Unsafe or excessive TikZ input")
  const vars = {
    ...Object.fromEntries(sliders(source).map((s) => [s.name, s.value])),
    ...config.params,
  }
  const code = source.replace(/(?<!\\)%[^\n]*|^[ \t]*#\s*@slider[^\n]*/gm, (m) =>
    " ".repeat(m.length),
  )
  const styles = new Map<string, string>()
  const prefix = code.indexOf("\\begin{tikzpicture}")
  if (prefix >= 0) {
    for (const m of code.slice(0, prefix).matchAll(/\\tikzset\s*/g)) {
      const c = new Cursor(code.slice(m.index! + m[0].length))
      options(c.group(), styles)
    }
  }
  const result = code.includes("\\begin{tikzcd}")
    ? compileCD(code, config)
    : code.includes("\\begin{axis}")
      ? compileAxis(code, vars)
      : picture(code, config, vars, styles)
  const { duration = 5, start = 0 } = config
  finite(duration, start)
  if (!(duration > 0 && start >= 0)) throw Error("Invalid TikZ timing")
  if (config.animate !== false) {
    const slots = [
      ...new Set(result.items.filter((p) => p.kind === "path").map((p) => p.sourceSpan?.start)),
    ]
    // A single construction needs a sustained reveal even when there
    // are no following paths to stagger against it.
    const span = slots.length < 2 ? duration * 0.6 : Math.min(1.5, duration * 0.38)
    let last = 0
    for (const p of result.items) {
      if (p.kind === "path") {
        const i = slots.indexOf(p.sourceSpan?.start)
        last = ((duration - span) * 0.86 * i) / Math.max(1, slots.length - 1)
        p.effects = [{ kind: "create", start: start + last, duration: span, ease: "smooth" }]
      } else if (p.kind === "tex" || p.kind === "text")
        p.effects = [
          {
            kind: "write",
            start: start + (p.id ? 0 : last + span * 0.16),
            duration: slots.length ? span * 0.6 : span,
            ease: "rushFrom",
          },
        ]
    }
  }
  return result
}
/** Convert TikZ to a portable v1 tape. Scalar controls and draggable base
 * coordinates retain their dependency graph as declarative TikZ data. */
export function fromTikz(source: string, options: TikzOptions = {}): LyranimTapeV1 {
  const { items, origin, scale, fields = [] } = compileTikz(source, options)
  const macros: Record<string, string> = Object.create(null)
  const header = source.slice(0, Math.max(0, source.indexOf("\\begin{document}")))
  for (const m of header.matchAll(/\\providecommand\s*/g)) {
    const c = new Cursor(header)
    c.i = m.index! + m[0].length
    const key = c.group()
    c.options()
    macros[key] = c.group()
  }
  checkedOptions("x", macros)
  const controls = sliders(source).map((s) => ({
    ...s,
    value: options.params?.[s.name] ?? s.value,
  }))
  const duration = options.duration ?? 5,
    start = options.start ?? 0
  // Comments bind to the next rendered statement unless an explicit
  // timestamp in seconds follows the closing parenthesis.
  const markers = [...source.matchAll(/^[ \t]*%[ \t]*@cue\(([^\n)]*)\)([^\n]*)/gm)]
  const sorted = markers.length
    ? items.filter((x) => x.sourceSpan).sort((a, b) => a.sourceSpan!.start - b.sourceSpan!.start)
    : []
  let at = 0
  const timeline = markers.map((m) => {
    while (at < sorted.length && sorted[at].sourceSpan!.start <= m.index!) at++
    const next = sorted[at]
    const time = m[2].trim()
      ? Number(m[2].trim())
      : (next?.effects?.[0]?.start ?? (next ? start : start + duration))
    return { id: m[1].trim(), time }
  })
  const live = controls.length || items.some((p) => p.kind === "dot" && p.draggable)
  const content = live
    ? [
        model({
          type: "tikz",
          source,
          center: origin,
          scale,
          animate: options.animate,
          draggable: options.draggable,
          timing: { start, duration },
          defaults: options.params,
        }),
      ]
    : items
  return parseTape({
    version: 1,
    theme: /\\definecolor\{lypaper\}\{HTML\}\{FAF8F3\}/i.test(source)
      ? "warm-monograph"
      : undefined,
    title: options.title ?? "TikZ diagram",
    duration: start + duration,
    ...(timeline.length ? { timeline } : {}),
    metadata: Object.keys(macros).length ? { continuity: { macros } } : undefined,
    sliders: controls,
    blocks: [
      {
        id: "tikz",
        start: 0,
        height: 540,
        items: fields.length ? [...fields, ...content] : content,
      },
    ],
  })
}

export { toTikzTex, toTikzTexMeasured } from "./export.js"
export { extractFigures, type ManuscriptFigure, type ManuscriptDiagnostic } from "./manuscript.js"
