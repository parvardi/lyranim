import { type XY, finite, count } from "../math.js"
import {
  type Color,
  type Effect,
  type Primitive,
  type ProofReason,
  type SourceSpan,
  type TextItem,
  path,
  tex,
  text,
} from "../tape.js"
import { diffTex } from "../tex/morph-v2.js"

type Anchor = { reason?: ProofReason; sourceSpan?: SourceSpan }
type Panel = { at?: XY; width?: number; size?: number; lineHeight?: number; duration?: number }
export type Hypothesis = string | { name: string; tex: string }
export type GoalState = Anchor & {
  at: number
  tactic: string
  hypotheses?: Hypothesis[]
  goal: string | null
  summary?: string
  remaining?: number
  highlight?: string[]
}
export type CalculationStep = Anchor & {
  at: number
  relation: "=" | "≤" | "\\le" | "\\leq" | "<" | "≡" | "\\equiv" | "≥" | "\\ge" | ">"
  tex: string
  by?: string
  bound?: boolean
}
function validate(times: number[]) {
  count(times.length, 2048)
  times.forEach((t, i) => {
    if (!Number.isFinite(t) || t < 0 || (i && t <= times[i - 1]))
      throw RangeError("Proof steps must have increasing nonnegative times")
  })
}
const anchor = ({ reason, sourceSpan }: Anchor) => ({ reason, sourceSpan })
function reveal(start: number, duration = 0.38, end?: number): Effect[] {
  const effects: Effect[] =
    start > 0
      ? [
          {
            kind: "write",
            start,
            duration: Math.min(duration, (end ?? Infinity) - start),
            ease: "smooth",
          },
        ]
      : []
  if (end !== undefined) effects.push({ kind: "fade", start: end, duration: 0 })
  return effects
}
function panel(opts: Panel, x0: number, y0: number, w0: number) {
  const {
    at: [x, y] = [x0, y0],
    width = w0,
    size = 22,
    lineHeight = 2 * size,
    duration = 0.38,
  } = opts
  finite(x, y, width, size, lineHeight, duration)
  if (Math.min(width, size, lineHeight) <= 0 || duration < 0)
    throw RangeError("Invalid proof panel")
  return { x, y, width, size, lineHeight, duration }
}

/** One-based inclusive Lean line numbers, UTF-16 offsets with exclusive end.
 * The source is inert text. Preserve CRLF offsets when selecting a statement. */
export function leanAnchor(
  source: string,
  start: number,
  end = start,
  title = "Lean source",
): Anchor {
  const lines = source.split("\n")
  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 1 ||
    end < start ||
    end > lines.length
  )
    throw RangeError("Invalid Lean source range")
  const lean = lines
    .slice(start - 1, end)
    .join("\n")
    .replace(/\r$/, "")
  const offset = lines.slice(0, start - 1).reduce((n, s) => n + s.length + 1, 0)
  return {
    sourceSpan: { start: offset, end: offset + lean.length },
    reason: { title, lines: { start, end }, lean },
  }
}
function rewrite(from: string, to: string, highlight?: string[]) {
  try {
    const diff = diffTex(from, to)
    const used = new Set<number>()
    return diff.to.tokens
      .filter((v, i) => {
        if (highlight) return highlight.includes(v.key)
        const prev = diff.indices[i]
        if (prev < 0 || used.has(prev)) return true
        used.add(prev)
        return false
      })
      .map((v) => v.id)
  } catch {
    // Custom macros may only be available when a tape is mounted.
    return []
  }
}

/** Expand a sequence of tactic states into individually selectable primitives. */
export function ProofGoalCard(
  states: GoalState[],
  options: Panel & { solvedText?: string } = {},
): Primitive[] {
  validate(states.map((s) => s.at))
  const { x, y, width: w, size, lineHeight: h, duration } = panel(options, 80, 80, 400)
  const rows = states.map((s) =>
    (s.hypotheses ?? []).map((v) => (typeof v === "string" ? v : v.name + " : " + v.tex)),
  )
  const max = Math.max(1, ...rows.map((a) => a.length))
  const top = y + 1.4 * h,
    rule = top + (max - 0.35) * h,
    goalY = rule + 0.84 * h
  const out: Primitive[] = [
    path(
      [
        [x, y],
        [x + w, y],
        [x + w, goalY + 0.88 * h],
        [x, goalY + 0.88 * h],
      ],
      { closed: true, color: "major", width: 1.35, fill: "minor", fillOpacity: 0.36 },
    ),
    path(
      [
        [x + 18, rule],
        [x + w - 18, rule],
      ],
      { color: "major", width: 1.4 },
    ),
  ]
  let current: TextItem | undefined
  states.forEach((s, i) => {
    const next = states[i + 1]?.at,
      remaining = s.remaining ?? (s.goal === null ? 0 : 1)
    if (!Number.isInteger(remaining) || remaining < 0 || !remaining !== (s.goal === null))
      throw RangeError("Inconsistent pending goal count")
    const effects = reveal(s.at, duration, next)
    const status = remaining === 1 ? "1 GOAL" : remaining + " GOALS"
    out.push(
      text(status, [x + 20, y + 0.59 * h], {
        size: 13,
        weight: 650,
        tracking: 1.2,
        color: remaining ? "muted" : "emerald",
        align: "left",
        effects: reveal(s.at, 0, next),
        sourceSpan: s.sourceSpan,
      }),
      text(s.tactic, [x + w - 20, y + 0.59 * h], {
        size: 15,
        family: "mono",
        color: "amber",
        align: "right",
        effects: reveal(s.at, 0, next),
        ...anchor(s),
      }),
    )
    rows[i].forEach((v, j) => {
      const added = i > 0 && !rows[i - 1].includes(v)
      const py = top + j * h
      if (added)
        out.push(
          path(
            [
              [x + 13, py - 0.28 * h],
              [x + 13, py + 0.28 * h],
            ],
            { color: "emerald", width: 3, effects },
          ),
        )
      out.push(
        tex(v, [x + 26, py], {
          size,
          align: "left",
          reveal: "scale",
          color: added ? "emerald" : "ink",
          sourceSpan: s.sourceSpan,
          effects: added || i === 0 ? effects : reveal(s.at, 0, next),
        }),
      )
    })
    if (s.goal === null) {
      current?.effects!.push({ kind: "fade", start: s.at, duration: 0 })
      current = undefined
      if (s.summary)
        out.push(
          tex(s.summary, [x + w / 2, top + ((max - 1) * h) / 2], {
            reveal: "scale",
            size,
            effects,
            sourceSpan: s.sourceSpan,
          }),
        )
      out.push(
        text(options.solvedText ?? "No goals remaining", [x + 22, goalY], {
          reveal: "scale",
          size: size * 0.92,
          color: "emerald",
          align: "left",
          weight: 600,
          effects,
          sourceSpan: s.sourceSpan,
        }),
      )
      return
    }
    if (!s.goal.trim()) throw RangeError("Empty goal")
    const value = "\\vdash\\; " + s.goal
    if (!current) {
      current = tex(value, [x + 22, goalY], {
        size,
        align: "left",
        effects: reveal(s.at, duration, next).filter((e) => e.kind !== "fade"),
        sourceSpan: s.sourceSpan,
      })
      out.push(current)
    } else {
      const prev = "\\vdash\\; " + states[i - 1].goal
      if (prev !== value || s.sourceSpan)
        current.effects!.push({
          kind: "match",
          start: s.at,
          duration: prev === value ? 0 : Math.min(duration, (next ?? Infinity) - s.at),
          ease: "smooth",
          pathArc: 0.3,
          unmatched: "scale",
          tex: value,
          sourceSpan: s.sourceSpan,
          highlight: rewrite(prev, value, s.highlight),
        })
    }
  })
  return out
}

const relationSymbols: Record<string, string> = { "≤": "\\le", "≡": "\\equiv", "≥": "\\ge" }
/** Make aligned proof steps with clickable reasons and side conditions. */
export function CalcChainBoard(
  initial: string,
  steps: CalculationStep[],
  options: Panel & Anchor & { start?: number } = {},
): Primitive[] {
  validate(steps.map((s) => s.at))
  const { x, y, width: w, size, lineHeight: h, duration } = panel(options, 60, 105, 510)
  const start = options.start ?? 0
  if (!initial.trim() || start > steps[0].at || start < 0)
    throw RangeError("Invalid initial calculation")
  const col = x + size * 1.75
  const out: Primitive[] = [
    tex(initial, [col, y], {
      size,
      align: "left",
      reveal: "scale",
      effects: reveal(start, duration),
      ...anchor(options),
    }),
  ]
  steps.forEach((s, i) => {
    const py = y + (i + 1) * h,
      effects = reveal(s.at, duration)
    const common = { size, effects, sourceSpan: s.sourceSpan, reveal: "scale" as const }
    const rel = relationSymbols[s.relation] ?? s.relation
    if (!["=", "\\le", "\\leq", "<", "\\equiv", "\\ge", ">"].includes(rel) || !s.tex.trim())
      throw RangeError("Invalid calculation step")
    out.push(
      tex(rel, [x + size * 0.77, py], { ...common, color: "cyan" }),
      tex(s.tex, [col, py], { ...common, align: "left", reason: s.by ? undefined : s.reason }),
    )
    if (s.by)
      out.push(
        text(s.by, [x + w - 10, py], {
          reveal: "scale",
          size: 15,
          align: "right",
          color: "amber",
          weight: 550,
          effects,
          ...anchor(s),
        }),
      )
    if (s.bound) {
      const pad = 0.43 * h
      for (const dir of [-1, 1])
        out.push(
          path(
            [
              [x + 4, py + dir * pad],
              [x + w, py + dir * pad],
            ],
            { color: "emerald", width: 1.7, effects: reveal(s.at + duration * 0.36, duration) },
          ),
        )
    }
  })
  return out
}

export type CaseNode = Anchor & {
  tex: string
  at?: number
  closed?: boolean
  children?: CaseNode[]
}
type TreeOptions = Panel & { id?: string; start?: number; delay?: number }
export function CaseSplitTree(root: CaseNode, options: TreeOptions = {}): Primitive[] {
  const { x, y, width, size, lineHeight, duration } = panel(options, 60, 100, 840)
  const { id = "case" + Math.abs(Math.round(x * 10000 + y)), start = 0, delay = 0.75 } = options
  const gap = options.lineHeight ?? lineHeight * 2
  const weights = new Map<CaseNode, number>()
  let total = 0
  function visit(node: CaseNode, depth = 0): number {
    if (
      ++total > 512 ||
      depth > 32 ||
      !node.tex.trim() ||
      (node.children && !Array.isArray(node.children))
    )
      throw RangeError("Invalid case tree")
    const count = node.children?.reduce((s, v) => s + visit(v, depth + 1), 0) || 1
    weights.set(node, count)
    return count
  }
  const unit = width / visit(root)
  const out: Primitive[] = []
  let serial = 0
  function draw(n: CaseNode, left: number, depth: number, parent?: TextItem, previous = start) {
    const w = unit * weights.get(n)!,
      p: XY = [left + w / 2, y + depth * gap],
      key = id + "-" + serial++
    const begin = n.at ?? (parent ? previous + delay : start)
    if (!Number.isFinite(begin) || begin < previous) throw RangeError("Case revealed before parent")
    const color: Color = n.closed ? "emerald" : depth ? "cyan" : "ink"
    const label = tex(n.tex, p, {
      id: key,
      color,
      size,
      ...anchor(n),
      effects: reveal(begin, duration),
    })
    if (parent) {
      const [u, v] = parent.at,
        mid = (p[1] + v) / 2
      out.push(
        path([[parent.at, [u, mid], [p[0], mid], p]], {
          width: 1.65,
          color: n.closed ? "emerald" : "muted",
          arrow: true,
          tip: "stealth",
          dock: { from: parent.id, to: key, pad: 8 },
          effects: reveal(Math.max(previous, begin - duration), duration),
          sourceSpan: n.sourceSpan,
        }),
      )
    }
    out.push(label)
    for (const child of n.children ?? []) {
      draw(child, left, depth + 1, label, begin)
      left += unit * weights.get(child)!
    }
  }
  draw(root, x, 0)
  return out
}
export function InductionTree(
  config: { theorem: CaseNode; base: CaseNode; step: CaseNode; hypothesis?: CaseNode },
  options: TreeOptions = {},
) {
  const { theorem, base, step, hypothesis } = config
  return CaseSplitTree(
    {
      ...theorem,
      children: [
        base,
        hypothesis ? { ...step, children: [hypothesis, ...(step.children ?? [])] } : step,
      ],
    },
    options,
  )
}

export type Binder = Anchor & {
  kind: "forall" | "exists" | "unique"
  variable: string
  domain?: string
  at?: number
}
export function QuantifierScope(
  binders: Binder[],
  body: string,
  options: Panel & { start?: number; delay?: number; bodyWidth?: number } = {},
): Primitive[] {
  count(binders.length, 16)
  const { x, y, width, size, duration } = panel(options, 80, 160, 800)
  const { start = 0, delay = 0.65, bodyWidth = width * 0.4 } = options
  const pitch = (width - bodyWidth) / binders.length
  if (!(pitch > 0 && bodyWidth > 0 && body.trim()))
    throw RangeError("Invalid scope width or expression")
  const colors: Color[] = ["cyan", "amber", "emerald", "violet", "coral"]
  const out: Primitive[] = []
  let previous = start
  binders.forEach((b, i) => {
    const at = b.at ?? start + i * delay,
      color = colors[i % colors.length]
    if (at < previous || !Number.isFinite(at)) throw RangeError("Invalid quantifier timing")
    previous = at
    const op = { forall: "\\forall", exists: "\\exists", unique: "\\exists!" }[b.kind]
    const v = op + " " + b.variable + (b.domain ? "\\in " + b.domain : "") + ","
    const l = x + pitch * i,
      r = x + width,
      py = y + size * (0.88 + 0.56 * (binders.length - 1 - i))
    out.push(
      tex(v, [l + pitch / 2, y], { ...anchor(b), color, size, effects: reveal(at, duration) }),
      path(
        [
          [l + 3, py - 6],
          [l + 3, py],
          [r - 3, py],
          [r - 3, py - 6],
        ],
        { color, width: 1.7, effects: reveal(at, duration + 0.3), sourceSpan: b.sourceSpan },
      ),
    )
  })
  out.push(
    tex(body, [x + width - bodyWidth / 2, y], {
      size,
      effects: reveal(previous + delay, duration),
    }),
  )
  return out
}

/** A bare string is TeX. Use {text} for a line of prose. */
export type StatementLine = string | { text: string } | { tex: string }
export type Statement = Anchor & {
  badge: string
  title: string
  givens: StatementLine[]
  definitions?: StatementLine[]
  hypothesis?: StatementLine
  goal: StatementLine
  /** Absolute times in the tape clock. Reserve y=0..96 once the flight ends. */
  pinAt?: number
  duration?: number
  qedSeal?: { at: number; label?: string }
}

/** Stage the claim, then translate and scale the same selectable nodes into the header. */
export function TheoremStage(s: Statement): Primitive[] {
  const { pinAt = 2.25, duration = 1, qedSeal } = s
  finite(pinAt, duration)
  const check = (v: string, max = 80) => {
    if (typeof v !== "string" || !v.trim() || [...v].length > max || /[\r\n]/.test(v))
      throw RangeError("Invalid statement line")
    return v
  }
  if (
    pinAt < 0 ||
    duration <= 0 ||
    !Array.isArray(s.givens) ||
    !s.givens.length ||
    (s.definitions !== undefined && !Array.isArray(s.definitions)) ||
    (qedSeal !== undefined && (!Number.isFinite(qedSeal?.at) || qedSeal.at < pinAt + duration))
  )
    throw RangeError("Invalid theorem stage")
  const rows: [string, StatementLine][] = []
  for (const v of s.givens) rows.push(["GIVEN", v])
  for (const v of s.definitions ?? []) rows.push(["DEFINE", v])
  if (s.hypothesis !== undefined) rows.push(["ASSUME", s.hypothesis])
  count(rows.length, 4)
  const fade: Effect[] = [{ kind: "fade", start: pinAt, duration: duration * 0.3, ease: "smooth" }]
  const flight = (to: XY, scale?: number): Effect[] => [
    {
      kind: "move",
      to,
      scale,
      start: pinAt + duration * 0.3,
      duration: duration * 0.7,
      ease: "smooth",
    },
  ]
  const left = {
    align: "left",
    reveal: "scale",
    fixedInFrame: true,
    sourceSpan: s.sourceSpan,
  } as const
  const title = check(s.title, 36)
  const out: Primitive[] = [
    text(check(s.badge, 24), [64, 69], {
      ...left,
      family: "mono",
      tracking: 1.6,
      color: "cyan",
      size: 18,
      weight: 600,
      effects: flight([44, 24], 0.8),
    }),
    text(title, [64, 125], {
      ...left,
      family: "serif",
      size: Math.min(46, Math.floor(1050 / [...title].length)),
      effects: flight([44, 57], 0.52),
    }),
    path(
      [
        [44, 490],
        [916, 490],
      ],
      { color: "major", width: 2, fixedInFrame: true, effects: flight([44, 90]) },
    ),
  ]
  rows.push(["PROVE", s.goal])
  rows.forEach(([caption, v], i) => {
    const goal = caption === "PROVE"
    const y = goal ? 410 : 270 + (i - (rows.length - 2) / 2) * 54
    if (
      typeof v !== "string" &&
      (!v || typeof v !== "object" || Object.keys(v).length !== 1 || !("text" in v || "tex" in v))
    )
      throw RangeError("Expected one statement line")
    const prose = typeof v === "object" && "text" in v
    const value = check(
      typeof v === "string" ? v : prose ? v.text : v.tex,
      prose ? (goal ? 35 : 50) : 512,
    )
    out.push(
      text(caption, [64, y], {
        ...left,
        family: "mono",
        size: 16,
        tracking: 1.6,
        color: goal ? "amber" : "muted",
        effects: fade,
      }),
      (prose ? text : tex)(value, [218, y], {
        ...left,
        size: goal ? 36 : 22,
        color: goal ? "amber" : "ink",
        effects: goal ? flight([460, 44], 0.64) : fade,
        reason: goal ? s.reason : undefined,
      }),
    )
  })
  if (qedSeal)
    out.push(
      text(check(qedSeal.label ?? "Q.E.D.", 7), [916, 44], {
        ...left,
        align: "right",
        family: "mono",
        size: 16,
        weight: 650,
        color: "emerald",
        effects: reveal(qedSeal.at, 0.5),
      }),
    )
  return out
}
export const ProblemStatement = TheoremStage
