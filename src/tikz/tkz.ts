import {
  type XY,
  add,
  sub,
  scale,
  unit,
  cross,
  norm,
  angle,
  perp,
  arc,
  dist,
  mix,
  mod,
  TAU,
} from "../math.js"
import {
  Circle,
  circleIntersections,
  Line,
  olympiadTriangle,
  perpendicularFoot,
  excircle,
} from "../geometry/index.js"
import { dotAt, path } from "../tape.js"
import { options, split } from "./syntax.js"
import { intersections, pathStyle } from "./paths.js"
import { type Context, formula } from "./extension.js"

// tkz-euclide operates on named PGF anchors in the enclosing frame.
// Keep result registers in the picture, including the order of secant
// intersections. The next GetPoint copies the coordinate, never an alias
// to mutable interpreter state.
export function euclid(d: Context) {
  const { c, coords: v, num, emit } = d
  const op = c.take(/^\\tkz(?!Tab)[a-zA-Z]+/).slice(4)
  if (!op) return
  const raw = c.options(),
    o = options(raw),
    has = (k: string) => o.has(k)
  const ink = pathStyle(o)
  const name = (s: string) => {
    if (!/^[\w.'-]{1,80}$/.test(s)) throw Error("Invalid point " + s)
    return s
  }
  const read = (s: string) => {
    const p = v[name(s)]
    if (!p) throw Error("Unknown point " + s)
    return p
  }
  const set = (key: string, p: XY) => {
    if (!p || !p.every(Number.isFinite)) throw Error("Undefined " + op)
    v[key] = p
  }
  const result = (p: XY, q?: XY) => {
    set("tkzPointResult", p)
    if (q) {
      set("tkzFirstPointResult", p)
      set("tkzSecondPointResult", q)
    }
  }
  const list = () => split(c.group("("))
  if (op === "DefPoint") {
    const s = c.group("(")
    d.base(name(c.group()), s)
    return
  }
  if (op === "DefPoints") {
    for (const e of split(c.group())) {
      const [x, y, id] = split(e, "/")
      if (!id) throw Error("Expected x/y/name")
      d.base(name(id), x + "," + y)
    }
    return
  }
  if (/^Get(?:(First|Second)?Point|Points)$/.test(op)) {
    for (const pos of op === "GetPoints" ? ["First", "Second"] : [op.slice(3, -5)])
      set(name(c.group()), read("tkz" + pos + "PointResult"))
    return
  }
  const pairs = /^(Draw|Mark)Segments$/.test(op)
    ? c
        .group("(")
        .split(/\s+(?=[\w'.-]+,)/)
        .map((s) => split(s))
    : null
  const names = pairs?.shift() ?? list()
  if (names.length > 512) throw Error("Excessive points")
  const circle = (ids: string[]) => {
    const a = read(ids[0])
    return Circle(
      a,
      has("R")
        ? num(ids[1])
        : ids.length === 3
          ? dist(read(ids[1]), read(ids[2]))
          : dist(a, read(ids[1])),
    )
  }
  const line = (ids: string[]) => Line(read(ids[0]), read(ids[1]))
  if (/^Inter(LL|LC|CC)$/.test(op)) {
    const other = list(),
      first = op === "InterCC" ? circle(names) : line(names),
      second = op === "InterLL" ? line(other) : circle(other)
    const hits = intersections([first], [second])
    if (!hits.length) throw Error("Empty " + op)
    if (op === "InterLL") return result(hits[0])
    if (hits.length === 1) hits.push(hits[0])
    const ref = o.get("common") || o.get("next to") || (has("near") ? names[0] : "")
    if (ref) {
      if (dist(hits[0], read(ref)) < dist(hits[1], read(ref)) === has("common")) hits.reverse()
    } else if (
      first.kind === "line" &&
      second.kind === "circle" &&
      cross(sub(hits[1], hits[0]), sub(second.center, hits[0])) < 0
    )
      hits.reverse()
    return result(hits[0], hits[1])
  }
  if (op === "DrawCircle") {
    const q = circle(names)
    emit(path(arc(q.center, q.radius), { ...ink, closed: true }))
    return
  }
  const pts = names.map(read),
    [a, b, e] = pts
  if (op === "DefMidPoint") return result(mix(a, b, 0.5))
  if (op === "DefTriangleCenter") {
    const t = olympiadTriangle(a, b, e)
    const key = raw || "circum"
    const points: Record<string, XY> = {
      ortho: t.H,
      orthic: t.H,
      centroid: t.G,
      median: t.G,
      circum: t.O,
      in: t.I,
      euler: t.N,
      symmedian: t.K,
      lemoine: t.K,
      grebe: t.K,
    }
    // tkz takes the excenter opposite its second argument.
    if (key === "ex") return result(excircle(b, a, e).center)
    if (key === "spieker") return result(mix(t.I, t.G, 1.5))
    if (key === "nagel") return result(mix(t.I, t.G, 3))
    if (key === "feuerbach") return result(add(t.I, scale(unit(sub(t.I, t.N)), t.incircle.radius)))
    if (key === "gergonne" || key === "mittenpunkt") {
      const sides = [dist(b, e), dist(e, a), dist(a, b)]
      const s = (sides[0] + sides[1] + sides[2]) / 2
      const [x, y, z] = sides.map((l) => (key === "gergonne" ? 1 / (s - l) : l * (s - l)))
      return result(scale(add(add(scale(a, x), scale(b, y)), scale(e, z)), 1 / (x + y + z)))
    }
    if (Object.hasOwn(points, key)) return result(points[key])
  } else if (op === "DefLine") {
    const k = num(o.get("K") ?? "1")
    const extent = (p: XY) => scale(has("normed") ? unit(p) : p, k)
    if (has("tangent at")) {
      const p = read(o.get("tangent at")!)
      return result(add(p, perp(unit(sub(p, a)))))
    }
    if (has("tangent from")) {
      const p = read(o.get("tangent from")!)
      const [u, v] = circleIntersections(circle(names), Circle(mix(a, p, 0.5), dist(a, p) / 2))
      if (!v) throw Error("Expected an exterior point")
      return result(v, u)
    }
    const vec = sub(b, a)
    if (!raw || has("mediator")) {
      const h = mix(a, b, 0.5),
        offset = extent(scale(perp(vec), Math.sqrt(3) / 2))
      return result(add(h, offset), sub(h, offset))
    }
    if (has("euler")) {
      const { H, N } = olympiadTriangle(a, b, e)
      return result(H, N)
    }
    for (const key of ["parallel", "perpendicular", "orthogonal"])
      if (has(key)) {
        const through = read(o.get(key)!.replace(/^through\s+/, ""))
        return result(add(through, extent(key === "parallel" ? vec : perp(vec))))
      }
    if (has("altitude")) return result(perpendicularFoot(b, Line(a, e)))
    if (has("bisector") || has("bisector out") || has("symmedian")) {
      const dir = scale(sub(scale(unit(sub(e, b)), norm(vec)), vec), 0.5)
      const center = mix(a, e, 0.5)
      const m = has("symmedian")
        ? sub(mix(center, perpendicularFoot(center, Line(b, add(b, dir))), 2), b)
        : has("bisector out")
          ? perp(dir)
          : dir
      return result(add(b, extent(m)))
    }
  } else if (op === "DrawPolygon" || op === "FillPolygon") {
    emit(path(pts, { ...pathStyle(o, op === "FillPolygon" ? "fill" : "draw"), closed: true }))
    return
  } else if (/^(Draw|Mark)Segments?$/.test(op)) {
    const group = (u: XY, v: XY) => {
      if (op.startsWith("Draw")) emit(path([u, v], ink))
      else {
        const mark = o.get("mark") ?? "|",
          x = unit(sub(v, u)),
          y = scale(perp(x), num(o.get("size") ?? "3pt"))
        if (!/^[|/]{1,5}$/.test(mark)) throw Error("Unsupported segment mark")
        for (let i = 0; i < mark.length; i++) {
          const m = add(
            mix(u, v, num(o.get("pos") ?? ".5")),
            scale(x, (i - (mark.length - 1) / 2) * 0.085),
          )
          const h = mark[i] === "/" ? add(y, scale(x, norm(y) / 2)) : y
          emit(path([sub(m, h), add(m, h)], ink))
        }
      }
    }
    group(a, b)
    for (const [x, y] of pairs ?? []) group(read(x), read(y))
    while (op.endsWith("s") && c.skip().rest.startsWith("(")) {
      const [u, v] = list().map(read)
      group(u, v)
    }
    return
  } else if (op === "MarkAngle" || op === "MarkRightAngle") {
    const r = num(o.get("size") ?? (op === "MarkAngle" ? "1" : ".4"))
    const u = scale(unit(sub(a, b)), r),
      w = scale(unit(sub(e, b)), r)
    emit(
      path(
        op === "MarkAngle"
          ? arc(b, r, angle(u), mod(angle(w) - angle(u), TAU))
          : [add(b, u), add(add(b, u), w), add(b, w)],
        ink,
      ),
    )
    return
  } else if (/^DrawPoints?$/.test(op)) {
    for (const at of pts) emit(dotAt(at, { radius: 4, color: ink.color }))
    return
  } else if (/^LabelPoints?$/.test(op)) {
    const key = raw || "below right"
    const normal: XY = [
      key.includes("left") ? -1 : key.includes("right") ? 1 : 0,
      key.includes("above") ? -1 : key.includes("below") ? 1 : 0,
    ]
    pts.forEach((at, i) =>
      formula(d, at, op === "LabelPoint" ? c.group() : names[i], {
        color: ink.color,
        prefer: "auto",
        normal: norm(normal) ? normal : undefined,
        gap: 12,
      }),
    )
    return
  }
  throw Error("Unsupported tkz command or options " + op + " " + raw)
}
