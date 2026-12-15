import { type XY, add, dist, mix, count, seq, clamp } from "../math.js"
import { lineIntersection, Segment, type Cubic, subCubic } from "../geometry/index.js"
import { path, type Path, type Color } from "../tape.js"
import type { Context } from "./extension.js"
import { options, unwrap } from "./syntax.js"

export function weave(d: Context) {
  const { c, num, coords, emit } = d
  if (c.eat("\\begin{knot}")) {
    const o = options(c.options()),
      strands: Path[] = []
    while (!c.eat("\\end{knot}")) {
      c.expect("\\strand")
      strands.push(...d.stroke(c.until(";")))
      if (strands.length > 64) throw Error("Too many strands")
    }
    if (!strands.length) throw Error("Missing strand")
    const flip = (o.get("flip crossing/.list") ?? o.get("flip crossing") ?? "")
      .split(",")
      .map(Number)
    const gap = 0.024 * num(o.get("clip width") ?? "3")
    if (!(gap > 0)) throw Error("Invalid crossing gap")
    const parts = strands.map((g) => {
      const p = g.closed ? [...g.points, g.points[0]] : g.points
      let length = 0
      return p.slice(1).flatMap((b, i) => {
        const a = p[i],
          s = length
        length += dist(a, b)
        return length > s ? [{ a, b, s, end: length }] : []
      })
    })
    const gaps = strands.map(() => [] as number[])
    let crossing = 0,
      work = 500000
    for (const [i, u] of parts.entries())
      for (const [j, v] of parts.entries()) {
        if (j < i) continue
        if ((work -= u.length * v.length) < 0) throw Error("Excessive knot")
        for (const [x, p] of u.entries())
          for (const [y, q] of v.entries()) {
            if (i === j && y <= x + 1) continue
            const hit = lineIntersection(Segment(p.a, p.b), Segment(q.a, q.b))
            if (!hit || dist(hit, p.b) < 1e-9 || dist(hit, q.b) < 1e-9) continue
            const [id, part] = flip.includes(++crossing) ? [i, p] : [j, q]
            gaps[id].push(part.s + dist(hit, part.a))
          }
      }
    parts.forEach((segments, i) => {
      const g = strands[i]
      if (!gaps[i].length) {
        emit(g)
        return
      }
      const cuts = gaps[i].sort((a, b) => a - b)
      let run: XY[] = [],
        k = 0
      const flush = () => {
        if (run.length > 1) emit({ ...g, points: run, cubics: undefined, closed: false })
        run = []
      }
      for (const { a, b, s, end } of segments) {
        let left = s
        const put = (t: number) => {
          const p = (v: number) => mix(a, b, clamp((v - s) / (end - s)))
          if (t > left) {
            if (!run.length) run.push(p(left))
            run.push(p(t))
          }
        }
        while (k < cuts.length && cuts[k] - gap < end) {
          put(cuts[k] - gap)
          flush()
          left = Math.max(left, cuts[k] + gap)
          if (left > end) break
          k++
        }
        put(end)
      }
      flush()
    })
    return
  }
  const old = c.eat("\\braid")
  if (!old && !c.eat("\\pic")) return
  const o = options(c.options().replaceAll("braid/", ""))
  const name = c.skip().rest.startsWith("(") ? c.group("(") : "braid"
  const at: XY = c.eat("at") ? d.at(c.group("(")) : [0, 0]
  const word = old ? c.until(";") : unwrap(c.group().replace(/^braid\s*=\s*/, ""))
  const letters = Array.from(word.matchAll(/(?:s|\\sigma)_\{?(\d+)\}?(\^\{?-?1\}?)?/g))
  if (!letters.length || letters.map((m) => m[0]).join("") !== word.replace(/\s+/g, ""))
    throw Error("Invalid braid word")
  const n = count(
    letters.reduce((a, m) => Math.max(a, +m[1] + 1), Number(o.get("number of strands") ?? 0)),
    64,
  )
  if (n * letters.length > 2048) throw Error("Braid too long")
  const step = num(o.get("width") ?? "1"),
    height = Math.abs(num(o.get("height") ?? "-1")),
    border = num(o.get("border height") ?? ".25")
  if (!(step > 0 && height > 0 && border >= 0)) throw Error("Invalid braid spacing")
  const point = (i: number, y: number) => add(at, [step * i, -y])
  const order = seq(n, (i) => i)
  const color = (i: number): Color => (["cyan", "amber", "violet", "emerald"] as const)[i % 4]
  const mark = (n: number, key: string, q: XY) => (coords[name + "-" + (n + 1) + "-" + key] = q)
  for (let i = 0; i < n; i++) {
    const a = mark(i, "s", point(i, 0)),
      b = mark(i, "0", point(i, border))
    if (border) emit(path([a, b], { color: color(i), width: 3 }))
  }
  letters.forEach((letter, j) => {
    const left = count(+letter[1]) - 1,
      right = left + 1
    const over =
      !!letter[2]?.includes("-") !== (o.get("crossing convention") === "under") ? right : left
    for (const [i, strand] of order.entries()) {
      const k = i === left ? right : i === right ? left : i
      const y = border + j * height
      const a = point(i, y),
        b = mark(strand, String(j + 1), point(k, y + height))
      const ink = { color: color(strand), width: 3 }
      if (k === i) emit(path([a, b], ink))
      else {
        const cubic: Cubic = [a, point(i, y + height / 2), point(k, y + height / 2), b]
        if (i === over) emit(path([cubic], ink))
        else
          for (const [s, t] of [
            [0, 0.43],
            [0.57, 1],
          ])
            emit(path([subCubic(cubic, s, t)], ink))
      }
    }
    ;[order[left], order[right]] = [order[right], order[left]]
  })
  order.forEach((j, i) => {
    const y = border + height * letters.length
    const b = mark(j, "e", point(i, y + border))
    if (border) emit(path([point(i, y), b], { color: color(j), width: 3 }))
  })
}
