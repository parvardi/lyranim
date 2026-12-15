import {
  type XY,
  sub,
  unit,
  perp,
  mix,
  dist,
  scale,
  add,
  arc,
  seq,
  samples,
  count,
} from "../math.js"
import { path, tex, type Primitive } from "../tape.js"
import { type Context, box, formula } from "./extension.js"
import { Cursor, options, split, type Options } from "./syntax.js"
import { pathStyle } from "./paths.js"

// The component frame follows the direction of travel even on a slanted wire.
export function dipole(
  a: XY,
  b: XY,
  o: Options,
  v: Record<string, XY>,
  emit: (p: Primitive) => void,
) {
  const key = [...o.keys()].find((k) =>
    /^(?:R|resistor|C|capacitor|L|inductor|V|I|D|diode|switch|closing switch|battery|short)$/.test(
      k,
    ),
  )
  if (!key) return false
  const u = unit(sub(b, a)),
    n = perp(u),
    m = mix(a, b, 0.5)
  const size = Math.min(0.55, dist(a, b) * 0.32)
  const p = (x: number, y = 0) => add(m, scale(add(scale(u, x), scale(n, y)), size))
  const style = pathStyle(o)
  const line = (...pts: XY[]) => emit(path(pts, style))
  const tag = o.get("name")
  if (tag) v[tag] = m
  const label = o.get(key) || o.get("l") || o.get("l_") || o.get("l^")
  if (label)
    emit(
      tex(label.replace(/^\$|\$$/g, ""), p(0, o.has("l_") ? -1.35 : 1.35), {
        size: 22,
        color: "cyan",
        prefer: "avoid",
      }),
    )
  const k = key === "inductor" ? "L" : key === "closing switch" ? "S" : key[0].toUpperCase()
  const gap = k === "C" || k === "B" ? 0.16 : k === "D" ? 0.5 : 1
  line(a, p(-gap))
  line(p(gap), b)
  if (k === "R") line(...seq(9, (i) => p(i / 4 - 1, i === 0 || i === 8 ? 0 : i % 2 ? 0.34 : -0.34)))
  else if (k === "C" || k === "B") {
    line(p(-gap, -0.62), p(-gap, 0.62))
    const h = k === "C" ? 0.62 : 0.3
    line(p(gap, -h), p(gap, h))
  } else if (k === "L") {
    for (let j = 0; j < 4; j++)
      line(...samples(16, (t) => p(-1 + (t + j) / 2, 0.56 * Math.sin(t * Math.PI))))
  } else if (k === "D") {
    line(p(-0.5, -0.5), p(-0.5, 0.5), p(0.5), p(-0.5, -0.5))
    line(p(0.5, -0.55), p(0.5, 0.55))
  } else if (k === "V" || k === "I") {
    line(...arc(m, size))
    if (k === "I") emit(path([p(-0.56), p(0.56)], { arrow: true }))
    else {
      for (const x of [-0.55, 0.55]) line(p(x, -0.16), p(x, 0.16))
      line(p(0.39), p(0.71))
    }
  } else line(p(-1), key === "short" ? p(1) : p(0.85, 0.78))
  return true
}

export function quantum(d: Context) {
  const { c, emit, coords, num } = d
  if (!c.eat("\\begin{quantikz}")) return
  const o = options(c.options()),
    rows = split(c.until("\\end{quantikz}"), "\\\\")
      .filter(Boolean)
      .map((s) => split(s, "&"))
  const width = Math.max(...rows.map((r) => r.length)),
    space = (key: string, x: number) => num(split(o.get(key + " sep") ?? String(x))[0])
  const dx = space("column", 1.8),
    dy = space("row", 1.6)
  if (!rows.length || rows.length * width > 512 || Math.min(dx, dy) <= 0)
    throw Error("Invalid gate array")
  const cells = rows.map((row, i) =>
    row.map((s, j) => {
      const at: XY = [j * dx, -i * dy]
      coords["Q" + (i + 1) + "-" + (j + 1)] = at
      const cmd = new Cursor(s)
      const op = cmd.take(/^\\[A-Za-z]+/).slice(1)
      cmd.options()
      const arg = cmd.skip().rest.startsWith("{") ? cmd.group() : ""
      if (cmd.skip().rest) throw Error("Unexpected gate suffix")
      const pad = /^(gate|meter|lstick|rstick)$/.test(op) ? 0.41 : op === "targ" ? 0.23 : 0
      return { at, op, arg, pad }
    }),
  )
  const line = (p: XY, q: XY) => emit(path([p, q], { width: 2 }))
  cells.forEach((row, i) =>
    row.forEach(({ at, op, arg, pad }, j) => {
      const [x, y] = at
      if (j) {
        const prior = row[j - 1]
        line([prior.at[0] + prior.pad, y], [x - pad, y])
      }
      if (!op || op === "qw") return
      if (op === "gate" || op === "meter") box(d, at, pad, 0.37, { color: "cyan" })
      if (/^(lstick|rstick|gate)$/.test(op))
        formula(d, at, arg.replace(/\\ket\{([^{}]*)\}/g, "|$1\\rangle"))
      else if (op === "meter") {
        emit(path(arc([x, y - 0.17], 0.24, 0, Math.PI)))
        line([x, y - 0.17], [x + 0.16, y + 0.17])
      } else if (op === "ctrl" || op === "octrl" || op === "swap") {
        const delta = +arg
        count(Math.abs(delta), 64)
        const dest = cells[i + delta]?.[j]
        if (!dest) throw Error("Missing gate target")
        line(at, [x, dest.at[1] + Math.sign(delta) * dest.pad])
        if (op !== "swap")
          emit(path(arc(at, 0.09), { fill: op === "ctrl" ? "ink" : "paper", closed: true }))
      } else if (op === "targ") {
        emit(path(arc(at, pad), { closed: true }))
        for (const v of [
          [pad, 0],
          [0, pad],
        ] as XY[])
          line(sub(at, v), add(at, v))
      } else if (op !== "targX") throw Error("Unsupported quantum gate " + op)
      if (op === "swap" || op === "targX")
        for (const sign of [-1, 1]) line([x - 0.15, y - sign * 0.15], [x + 0.15, y + sign * 0.15])
    }),
  )
}
