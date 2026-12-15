import { type XY, mix, sub, add, scale, unit, count } from "../math.js"
import { path } from "../tape.js"
import { split, options, unwrap } from "./syntax.js"
import { formula, box, type Context } from "./extension.js"

export function variation(d: Context) {
  const { c, coords, num, emit } = d
  c.expect("\\tkzTabInit")
  const o = options(c.options()),
    heading = split(c.group()),
    keys = split(c.group())
  const step = num(o.get("espcl") ?? "3"),
    left = num(o.get("lgt") ?? "2"),
    gap = num(o.get("deltacl") ?? ".5")
  const width = left + 2 * gap + step * (keys.length - 1)
  const x = (i: number) => left + gap + i * step
  if (keys.length < 2 || heading.length * keys.length > 512 || Math.min(step, left, gap) <= 0)
    throw Error("Invalid table")
  const row = (i: number, y: number) => {
    ;[0, left, width].forEach((x, j) => (coords["T" + j + i] = [x, y]))
    keys.forEach((_, j) => (coords["N" + (j + 1) + i] = [x(j), y]))
    emit(
      path(
        [
          [0, y],
          [width, y],
        ],
        { color: "muted", width: 1.5 },
      ),
    )
  }
  let y = 0
  row(0, 0)
  heading.forEach((label, i) => {
    const [caption, size] = split(label, "/"),
      h = num(size),
      mid = y - h / 2
    if (!(h > 0)) throw Error("Invalid row height")
    formula(d, [left / 2, mid], caption)
    if (!i) keys.forEach((s, j) => formula(d, [x(j), mid], s, { color: "cyan" }))
    else {
      const command = c.take(/^\\tkzTab(?:Line|Var)\b/)
      if (!command) throw Error("Missing table row")
      c.options()
      const cells = split(c.group())
      const variation = command.endsWith("Var")
      if (cells.length !== (variation ? keys.length : keys.length * 2 - 1))
        throw Error("Wrong table width")
      let last: XY | undefined
      cells.forEach((s, j) => {
        const a = x(variation ? j : j / 2)
        const bar = (delta: number) =>
          emit(
            path(
              [
                [a + delta, y],
                [a + delta, y - h],
              ],
              { width: 1.5, color: "muted" },
            ),
          )
        if (!variation) {
          if (s === "d") {
            bar(-0.04)
            bar(0.04)
          } else if (s === "t") bar(0)
          else if (s)
            formula(d, [a, mid], s === "z" ? "0" : s, {
              color: s === "+" ? "emerald" : s === "-" ? "coral" : "ink",
            })
          return
        }
        const [kind, first = "", second = ""] = split(s, "/")
        if (!/^[+-](?:D[+-])?$/.test(kind)) throw Error("Unsupported variation " + kind)
        const val = (sign: string, k: number, value: string): XY => {
          const p: XY = [a + k, mid + (sign === "+" ? 1 : -1) * h * 0.28]
          formula(d, p, value)
          return p
        }
        const pair = kind.length > 1
        const q = val(kind[0], pair ? -0.35 : 0, first)
        if (last) {
          const inset = scale(unit(sub(q, last)), Math.min(0.5, step * 0.25))
          emit(path([add(last, inset), sub(q, inset)], { arrow: true, color: "cyan", width: 2.6 }))
        }
        if (pair) {
          bar(-0.04)
          bar(0.04)
        }
        last = pair ? val(kind[2], 0.35, second) : q
      })
    }
    y -= h
    row(i + 1, y)
  })
  for (const x of [0, left, width])
    emit(
      path(
        [
          [x, 0],
          [x, y],
        ],
        { width: 1.5, color: "muted" },
      ),
    )
}

// Tokenize short Young tableaux without breaking a control sequence or a braced entry.
export function tableau(d: Context) {
  const { c, coords } = d
  let rows: string[][]
  if (c.eat("\\begin{ytableau}")) {
    rows = split(c.until("\\end{ytableau}"), "\\\\")
      .filter(Boolean)
      .map((row) => split(row, "&"))
  } else {
    const n = c.take(/^\\(?:ytableaushort|young|yng)\b/)
    const cells = split(c.group(n === "\\ytableaushort" ? "{" : "("))
    rows = cells.map((s) =>
      n === "\\yng"
        ? Array<string>(count(+s, 100)).fill("")
        : Array.from(s.matchAll(/\\[a-zA-Z]+|\{[^{}]*\}|[^\s]/g), (m) => unwrap(m[0])),
    )
  }
  if (!rows.length || rows.length > 100 || rows.some((r) => !r.length) || rows.flat().length > 512)
    throw Error("Invalid tableau")
  const old = /^\\(?:young|yng)/.test(c.s.slice(d.span.start))
  const border = d.num(old ? ".3pt" : ".4pt")
  const w = old
    ? // youngtab sets the auto cell body to 1.6 times the height of a 10pt CM A.
      d.num("6.83331pt") * 1.6 + border
    : d.num(c.s.match(/\\ytableausetup\s*\{[^}]*boxsize\s*=\s*([\d.]+\w+)/)?.[1] ?? "15pt") + border
  coords.extent = [
    Math.max(...rows.map((row) => row.length)) * w + border,
    rows.length * w + (old ? 0 : border),
  ]
  rows.forEach((row, i) =>
    row.forEach((s, j) => {
      if (s === "\\none") return
      const p: XY = [j * w, -i * w]
      coords["cell" + (i + 1) + "-" + (j + 1)] = p
      box(d, p, w / 2, w / 2, { width: 1.5, color: "muted" })
      formula(d, p, s.replace(/^\*\([^)]*\)/, ""))
    }),
  )
  coords.center = mix(
    [0, 0],
    [(Math.max(...rows.map((r) => r.length)) - 1) * w, (1 - rows.length) * w],
    0.5,
  )
}
