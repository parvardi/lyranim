import {
  type XY,
  add,
  sub,
  rotate,
  scale,
  mix,
  angle,
  cross,
  dot,
  perp,
  dist,
  TAU,
  finite,
  cis,
} from "../math.js"
import { type Cubic, type PathGeometry, lineCubic, flattenCubics } from "./arc-length.js"

/** Endpoint to center conversion per SVG 2 Appendix B. A cubic spans at
 * most 45 degrees, including after radii correction and axis rotation. */
function ellipse(
  p: XY,
  q: XY,
  rx: number,
  ry: number,
  deg: number,
  large: boolean,
  sweep: boolean,
): Cubic[] {
  if (!dist(p, q)) return []
  if (!rx || !ry) return [lineCubic(p, q)]
  rx = Math.abs(rx)
  ry = Math.abs(ry)
  const theta = (deg * TAU) / 360
  const [x, y] = rotate(scale(sub(p, q), 0.5), -theta)
  const size = Math.max(1, Math.hypot(x / rx, y / ry))
  rx *= size
  ry *= size
  const a: XY = [x / rx, y / ry],
    d = dot(a, a)
  const offset = scale(perp(a), (large === sweep ? 1 : -1) * Math.sqrt(Math.max(0, 1 / d - 1)))
  const map = ([x, y]: XY) => rotate([x * rx, y * ry], theta)
  const center = add(mix(p, q, 0.5), map(offset))
  const first = sub(a, offset),
    last = sub(scale(a, -1), offset),
    start = angle(first)
  let delta = Math.atan2(cross(first, last), dot(first, last))
  if (sweep && delta < 0) delta += TAU
  if (!sweep && delta > 0) delta -= TAU
  const n = Math.max(1, Math.ceil((Math.abs(delta) * 8) / TAU)),
    h = delta / n,
    v = (4 / 3) * Math.tan(h / 4)
  const out: Cubic[] = []
  for (let i = 0; i < n; i++) {
    const a = cis(start + h * i),
      b = cis(start + h * (i + 1))
    const l = i ? out[i - 1][3] : p,
      r = i === n - 1 ? q : add(center, map(b))
    out.push([l, add(l, map(scale(perp(a), v))), sub(r, map(scale(perp(b), v))), r])
  }
  return out
}

/** Read path data only. Each move starts a separate pen contour. */
export function parseSvgPath(d: string): PathGeometry[] {
  if (!d || d.length > 250000) throw RangeError("Invalid SVG path data")
  let i = 0,
    op = "",
    p: XY = [0, 0],
    start = p,
    previous = "",
    last = p,
    chain: Cubic[] = []
  const contours: PathGeometry[] = []
  const number = /[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y
  const skip = () => {
    while (i < d.length && /[\s,]/.test(d[i])) i++
  }
  function scalar() {
    skip()
    number.lastIndex = i
    const raw = number.exec(d)
    if (!raw || !(Math.abs(+raw[0]) <= 1e7)) throw Error("Expected finite SVG coordinate at " + i)
    i = number.lastIndex
    return +raw[0]
  }
  function flag() {
    skip()
    if (d[i] !== "0" && d[i] !== "1") throw Error("Invalid SVG arc flag")
    return d[i++] === "1"
  }
  function emit(closed = false) {
    if (!chain.length) return
    if (closed && dist(p, start) > 0) chain.push(lineCubic(p, start))
    const points = flattenCubics(chain)
    contours.push({ points, cubics: chain, closed })
    chain = []
  }
  while (i < d.length) {
    skip()
    if (i === d.length) break
    if (/[a-zA-Z]/.test(d[i])) op = d[i++]
    const key = op.toUpperCase(),
      relative = key !== op
    if (!op || (!previous && key !== "M")) throw Error("Expected SVG moveto")
    const abs = (q: XY) => (relative ? add(p, q) : q)
    const pt = () => abs([scalar(), scalar()])
    const reflect = () => sub(scale(p, 2), last)
    if (key === "M") {
      emit()
      p = start = pt()
      op = relative ? "l" : "L"
    } else if (key === "Z") {
      emit(true)
      p = start
      op = ""
    } else if (key === "L" || key === "H" || key === "V") {
      const q: XY =
        key === "L"
          ? pt()
          : key === "H"
            ? [abs([scalar(), 0])[0], p[1]]
            : [p[0], abs([0, scalar()])[1]]
      chain.push(lineCubic(p, q))
      p = q
    } else if (key === "C" || key === "S") {
      const a = key === "C" ? pt() : previous === "C" || previous === "S" ? reflect() : p
      const b = pt(),
        q = pt()
      chain.push([p, a, b, q])
      last = b
      p = q
    } else if (key === "Q" || key === "T") {
      const c = key === "Q" ? pt() : previous === "Q" || previous === "T" ? reflect() : p,
        q = pt()
      chain.push([p, mix(p, c, 2 / 3), mix(q, c, 2 / 3), q])
      last = c
      p = q
    } else if (key === "A") {
      const rx = scalar(),
        ry = scalar(),
        deg = scalar(),
        big = flag(),
        forward = flag(),
        q = pt()
      chain.push(...ellipse(p, q, rx, ry, deg, big, forward))
      p = q
    } else throw Error("Unsupported SVG command " + op)
    finite(...p)
    if (chain.length > 50000 || contours.length > 1024) throw RangeError("SVG path budget exceeded")
    previous = key
  }
  emit()
  if (!contours.length) throw Error("SVG path has no segments")
  return contours
}
