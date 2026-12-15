import { type XY, add } from "../math.js"
import { path, tex, type Path, type Primitive, type SourceSpan, type TextItem } from "../tape.js"
import type { Cursor, Options } from "./syntax.js"

// Optional parsers see a cursor, numeric geometry and the current source
// span. They cannot invoke TeX, resolve files or install global handlers.
export type Context = {
  c: Cursor
  o: Options
  at: (s: string) => XY
  num: (s: string) => number
  coords: Record<string, XY>
  items: Primitive[]
  emit: (p: Primitive) => void
  span: SourceSpan
  stroke: (s: string) => Path[]
  base: (name: string, raw: string) => void
}
export type Dialect = (d: Context) => void
export const frame = (p: XY, w: number, h = w) =>
  [
    [-w, -h],
    [w, -h],
    [w, h],
    [-w, h],
  ].map((v) => add(p, v as XY))
export const box = (d: Context, at: XY, w: number, h = w, style: Partial<Path> = {}) =>
  d.emit(path(frame(at, w, h), { closed: true, ...style }))
export function formula(d: Context, at: XY, s: string, opts: Partial<TextItem> = {}) {
  const v = s
    .trim()
    .replace(/^\$([\s\S]*)\$/, "$1")
    .trim()
  if (v) d.emit(tex(v, at, { size: 22, ...opts }))
}
