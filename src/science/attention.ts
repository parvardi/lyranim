import { type XY, count, clamp, finite, lerp, hexMix } from "../math.js"
import { type Cubic, ArcLengthLUT } from "../geometry/arc-length.js"
import { type Primitive, type Color, path, dotAt, text, tex, themes } from "../tape.js"

type Matrix = number[][]
export type AttentionOptions = { temperature?: number; causal?: boolean; mask?: boolean[][] }
export type AttentionModel = AttentionOptions & {
  type: "attention"
  queries: Matrix
  keys: Matrix
  values: Matrix
}
export type TensorStage = { label?: string; values: Matrix | Matrix[] }
type Routing = { routes?: Matrix[]; gap?: number }
export type TensorModel = Routing & { type: "tensor"; stages: TensorStage[] }

function width(a: Matrix, max = 65536) {
  if (
    !Array.isArray(a) ||
    !a.length ||
    a.length > max ||
    !a[0]?.length ||
    a[0].length > max ||
    !a.every(
      (row) => Array.isArray(row) && row.length === a[0].length && row.every(Number.isFinite),
    )
  )
    throw RangeError("Expected a finite rectangular matrix")
  return a[0].length
}
/** Subtract the largest finite score before exponentiating. A fully masked
 * row would have denominator zero, so reject it rather than fabricating data. */
export function softmax(scores: number[], temperature = 1) {
  const a = scores.reduce((a, b) => Math.max(a, b), -Infinity)
  finite(a, temperature)
  if (temperature <= 0) throw RangeError("Invalid temperature")
  const weights = scores.map((v) => Math.exp((v - a) / temperature))
  const sum = weights.reduce((a, b) => a + b, 0)
  return weights.map((v) => v / sum)
}
function attention(Q: Matrix, K: Matrix, { mask, causal, temperature }: AttentionOptions) {
  const d = width(Q)
  if (
    width(K) !== d ||
    Q.length * K.length > 4194304 ||
    (causal !== undefined && typeof causal !== "boolean") ||
    (mask !== undefined &&
      (!Array.isArray(mask) ||
        mask.length !== Q.length ||
        !mask.every(
          (row) =>
            Array.isArray(row) &&
            row.length === K.length &&
            row.every((v) => typeof v === "boolean"),
        )))
  )
    throw RangeError("Invalid attention dimensions or mask")
  const scores = Q.map((q, i) =>
    K.map((key, j) => {
      if ((causal && j > i) || (mask && !mask[i][j])) return -Infinity
      const v = q.reduce((a, b, j) => a + b * key[j], 0) / Math.sqrt(d)
      finite(v)
      return v
    }),
  )
  return { scores, weights: scores.map((row) => softmax(row, temperature)) }
}
export function attentionMatrix(Q: Matrix, K: Matrix, options: AttentionOptions = {}) {
  return attention(Q, K, options).weights
}
export function scaledDotProductAttention(
  Q: Matrix,
  K: Matrix,
  V: Matrix,
  options: AttentionOptions = {},
) {
  width(V)
  if (V.length !== K.length) throw RangeError("One value per key required")
  const { weights, scores } = attention(Q, K, options)
  const output = weights.map((row) =>
    V[0].map((_, j) => row.reduce((sum, w, i) => sum + w * V[i][j], 0)),
  )
  return { weights, scores, output }
}

function tile(x: number, y: number, w: number, h: number, color: Color, alpha: number) {
  return path(
    [
      [x - w / 2, y - h / 2],
      [x + w / 2, y - h / 2],
      [x + w / 2, y + h / 2],
      [x - w / 2, y + h / 2],
    ],
    { closed: true, width: 0, fill: color, fillOpacity: alpha },
  )
}
function slices(s: TensorStage) {
  const a = s.values
  return (Array.isArray(a[0]?.[0]) ? a : [a]) as Matrix[]
}
function validateStages(stages: TensorStage[], { gap, routes }: Routing) {
  count(stages.length, 12)
  if (
    !Array.isArray(stages) ||
    stages.length < 2 ||
    (gap !== undefined && (!Number.isFinite(gap) || gap <= 0)) ||
    (routes !== undefined && (!Array.isArray(routes) || routes.length !== stages.length - 1))
  )
    throw RangeError("Invalid tensor stages")
  let n = 0,
    size = 0
  for (const [i, s] of stages.entries()) {
    const parts = slices(s)
    count(parts.length, 16)
    const [a] = parts,
      w = width(a, 48)
    if (
      parts.some((x) => width(x, 48) !== w || x.length !== a.length) ||
      (s.label !== undefined && (typeof s.label !== "string" || s.label.length > 120))
    )
      throw RangeError("Inconsistent slices or label")
    size += parts.length * w * a.length
    if (
      size > 4096 ||
      (routes && i > 0 && (width(routes[i - 1]) !== n || routes[i - 1].length !== a.length))
    )
      throw RangeError("Invalid tensor dimensions or routes")
    n = a.length
  }
}
export function validateRouting(m: AttentionModel | TensorModel) {
  if (m.type === "tensor") validateStages(m.stages, m)
  else {
    width(m.queries, 32)
    width(m.keys, 32)
    width(m.values, 32)
    scaledDotProductAttention(m.queries, m.keys, m.values, m)
  }
}
function rowY(y: number, i: number, n: number, pitch: number) {
  return y + (i - (n - 1) / 2) * pitch
}
type Options = Routing & { center?: XY; scale?: number; progress?: number }
type Focus = { highlight: (i: number) => number; columnWidth: number; heading: number }
function blend(a: "muted" | "cyan", k: number): Color {
  return { dark: mixTheme("obsidian-cinema"), light: mixTheme("warm-monograph") }
  function mixTheme(t: keyof typeof themes) {
    return hexMix(themes[t][a], themes[t].amber, k) as `#${string}`
  }
}
function flow(
  stages: TensorStage[],
  { center: [x, y] = [480, 270], scale: s = 36, gap = 4 * s, routes, progress = 1 }: Options,
  focus?: Focus,
) {
  const stacks = stages.map(slices)
  const widths = stacks.map(
    (a) => focus?.columnWidth ?? a[0][0].length * s * 0.65 + (a.length - 1) * s * 0.12,
  )
  const total = widths.reduce((a, b) => a + b, 0) + (widths.length - 1) * gap
  const out: Primitive[] = []
  let left = x - total / 2
  const max = Math.max(1e-15, ...stacks.flat(3).map(Math.abs))
  const heading = focus?.heading ?? y - (Math.max(...stacks.map((a) => a[0].length)) / 2 + 0.45) * s
  stacks.forEach((stack, i) => {
    const w = widths[i],
      shift = s * 0.12,
      dx = (w - shift * (stack.length - 1)) / stack[0][0].length
    if (stages[i].label)
      out.push(
        tex(stages[i].label!, [left + w / 2, heading - (stack.length - 1) * shift], {
          size: clamp(s * 0.4, 15, 23),
        }),
      )
    for (let z = stack.length - 1; z >= 0; z--) {
      const a = stack[z]
      a.forEach((row, j) =>
        row.forEach((v, k) => {
          const px = left + z * shift + (k + 0.5) * dx,
            py = rowY(y, j, a.length, s) - z * shift
          out.push(
            tile(px, py, dx * 0.88, s * 0.65, "paper", 1),
            tile(
              px,
              py,
              dx * 0.88,
              s * 0.65,
              v < 0 ? "coral" : "cyan",
              0.1 + (0.88 * Math.abs(v)) / max,
            ),
          )
        }),
      )
    }
    const b = stacks[i + 1]?.[0]
    if (b) {
      const origin = left + w + 0.13 * s,
        target = left + w + gap - 0.15 * s
      const t = clamp(progress * (stages.length - 1) - i)
      const scale = Math.max(1e-12, ...(routes?.[i].flat().map(Math.abs) ?? [1]))
      b.forEach((_, j) => {
        const active = focus?.highlight(j) ?? 1,
          weights = routes?.[i]?.[j]?.map(Math.abs)
        const peak = weights ? weights.indexOf(Math.max(...weights)) : j
        const arrowClearance = Math.min(0.15 * (target - origin), 9)
        const head: Primitive[] = [],
          signals: Primitive[] = []
        stack[0].forEach((_, k) => {
          const v = routes?.[i]?.[j][k] ?? +(j === k),
            weight = Math.abs(v) / scale
          if (!v) return
          const u = rowY(y, k, stack[0].length, s),
            r = rowY(y, j, b.length, s)
          const end = k === peak ? target : target - arrowClearance
          const curve: Cubic = [
            [origin, u],
            [lerp(origin, target, 0.47), u],
            [lerp(origin, target, 0.53), r],
            [end, r],
          ]
          const color = v < 0 ? "coral" : blend("muted", active)
          const line = path([curve], {
            color,
            opacity: lerp(0.12 + 0.18 * weight, 0.32 + 0.68 * weight, active),
            width: lerp(1.2, 1 + 3 * weight, active),
            arrow: k === peak,
            tip: "stealth",
          })
          if (k === peak) head.push(line)
          else out.push(line)
          if ((!focus || active > 0) && t > 0 && t < 1)
            signals.push(
              dotAt(new ArcLengthLUT(line).pointAt(t), {
                radius: 2 + 3 * weight,
                color,
                glow: true,
                opacity: active * Math.sin(Math.PI * t),
              }),
            )
        })
        out.push(...head, ...signals)
      })
    }
    left += w + gap
  })
  return out
}
export function tensorFlow(stages: TensorStage[], options: Options = {}) {
  validateStages(stages, options)
  return flow(stages, options)
}
type Live = (AttentionModel | TensorModel) & { center: XY; scale: number }
export function routingFrame(m: Live, k: number) {
  if (m.type === "tensor") return flow(m.stages, { ...m, progress: k })
  const { weights, scores, output } = scaledDotProductAttention(m.queries, m.keys, m.values, m)
  const out: Primitive[] = [],
    [x, y] = m.center,
    s = m.scale,
    n = weights.length,
    d = m.keys.length
  const t = clamp(k) * n,
    row = Math.min(n - 1, Math.floor(t)),
    phase = t - row
  const highlight = (i: number) => {
    const f =
      clamp((i === 0 ? 1 : t - i + 0.12) / 0.24) *
      clamp((i === n - 1 ? 1 : i + 1 - t + 0.12) / 0.24)
    return f * f * (3 - 2 * f)
  }
  const l = x - ((d + 4.55) * s) / 2,
    top = y - (Math.max(n, d) / 2 + 0.4) * s
  const size = clamp(0.39 * s, 14, 22)
  for (let i = 0; i < d; i++)
    out.push(tex("k_{" + (i + 1) + "}", [l + (i + 0.5) * s, top], { size, color: "muted" }))
  weights.forEach((a, i) => {
    const py = rowY(y, i, n, s)
    out.push(
      tex("q_{" + (i + 1) + "}", [l - 0.48 * s, py], {
        size,
        color: blend("muted", highlight(i)),
      }),
    )
    a.forEach((v, j) => {
      const px = l + (j + 0.5) * s
      const masked = scores[i][j] === -Infinity
      out.push(
        tile(
          px,
          py,
          s * 0.94,
          s * 0.86,
          blend("cyan", highlight(i)),
          masked ? 0.025 : 0.045 + 0.26 * Math.sqrt(v),
        ),
      )
      if (s >= 34)
        out.push(
          text(
            masked
              ? "–"
              : v < 0.005
                ? "<.01"
                : v > 0.995 && v < 1
                  ? ">.99"
                  : v.toFixed(2).replace(/^0/, ""),
            [px, py],
            {
              family: "mono",
              size: clamp(s * 0.31, 11, 18),
              color: masked ? "muted" : "ink",
            },
          ),
        )
    })
    if (highlight(i) > 0)
      out.push(
        path(
          [
            [l, py + 0.46 * s],
            [l + d * s, py + 0.46 * s],
          ],
          { color: "amber", width: 2.3, opacity: highlight(i) },
        ),
      )
  })
  const lanes = flow(
    [
      { label: "V", values: m.values },
      { label: "AV", values: output },
    ],
    {
      center: [l + (d + 2.8) * s, y],
      scale: s,
      routes: [weights],
      gap: 2.4 * s,
      progress: phase,
    },
    { highlight, columnWidth: 1.1 * s, heading: top },
  )
  return [...out, ...lanes]
}
