import { type XY, arc, TAU, finite, count, add, scale, sub, unit } from "../math.js"
import { validId, validPoint } from "../guards.js"
import { type Primitive, type Redraw, tex, path } from "../tape.js"

export type Steps = { start?: number; interval?: number; slider?: string }
export type TableOptions = Steps & { center?: XY; cell?: XY }
export type Table = (string | number | null)[][]
export type Tree = { id: string; at: XY; parent?: string; label?: string }[]
/** Optional shorthand for an editable JSON redraw. parseTape expands it to
 * independent frames so every renderer sees the same v1 primitives. */
export type StepSource = (TableOptions & { tables: Table[] }) | (Steps & { trees: Tree[] })
export type TreeDiff = {
  added: string[]
  removed: string[]
  reparented: string[]
  moved: string[]
  updated: string[]
}

// A timed sequence holds every snapshot for one full interval, including
// the last. A slider explicitly selects the nearest snapshot instead.
export function stepIndex(n: number, phase: number, manual = false) {
  return manual ? Math.round(phase * (n - 1)) : Math.min(n - 1, Math.floor(phase * n + 1e-10))
}

function steps<T>(
  list: T[],
  options: Steps | undefined,
  draw: (current: T, previous: T) => Primitive[],
): Redraw {
  const n = count(list.length, 1024)
  const { start = 0, interval = 1, slider } = options ?? {}
  finite(start, interval, interval * n)
  if (start < 0 || interval <= 0 || (slider !== undefined && !validId(slider)))
    throw RangeError("Invalid interval or slider")
  return {
    kind: "redraw",
    discrete: true,
    frames: list.map((v, i) => draw(v, list[i - 1] ?? v)),
    range: [0, n - 1],
    timing: { start, duration: n * interval, ease: "linear" },
    ...(slider ? { slider } : {}),
  }
}

/** Rectangular snapshots in row-major order. Empty cells use null.
 * A second border marks changed cells, including newly emptied cells. */
export function DPTable(tables: Table[], options?: TableOptions) {
  const { center = [480, 270], cell = [92, 74] } = options ?? {}
  if (!validPoint(center) || !validPoint(cell)) throw RangeError("Invalid table")
  const [x, y] = center,
    [w, h] = cell
  const rows = count(tables[0]?.length, 128),
    cols = count(tables[0][0].length, 128)
  if (w <= 12 || h <= 12 || rows * cols * tables.length > 100000) throw RangeError("Invalid table")
  const at = (j: number, i: number): XY => [x + (j - cols / 2) * w, y + (i - rows / 2) * h]
  return steps(tables, options, (table, old) => {
    if (table.length !== rows) throw RangeError("Table height changed")
    const out: Primitive[] = []
    const line = (a: XY, b: XY) => out.push(path([a, b], { color: "muted", width: 1.5 }))
    for (let i = 0; i <= rows; i++) line(at(0, i), at(cols, i))
    for (let j = 0; j <= cols; j++) line(at(j, 0), at(j, rows))
    table.forEach((row, i) => {
      if (row.length !== cols) throw RangeError("Ragged table")
      row.forEach((v, j) => {
        const changed = v !== old[i][j]
        if (changed) {
          const [l, t] = at(j, i),
            [r, b] = at(j + 1, i + 1)
          out.push(
            path(
              [
                [l + 5, t + 5],
                [r - 5, t + 5],
                [r - 5, b - 5],
                [l + 5, b - 5],
              ],
              { closed: true, width: 3, color: "amber" },
            ),
          )
        }
        if (v !== null) {
          if (typeof v !== "string" && !Number.isFinite(v)) throw RangeError("Invalid cell")
          out.push(
            tex(String(v), at(j + 0.5, i + 0.5), { size: 32, color: changed ? "amber" : "ink" }),
          )
        }
      })
    })
    return out
  })
}

function index(nodes: Tree) {
  if (nodes.length > 1024) throw RangeError("Tree too large")
  const map = new Map(nodes.map((n) => [n.id, n]))
  const invalid = () => {
    throw RangeError("Expected a rooted tree")
  }
  if (
    nodes.length &&
    (nodes.length !== map.size || nodes.filter((n) => n.parent === undefined).length !== 1)
  )
    invalid()
  const seen = new Set<string>()
  for (const n of nodes) {
    if (
      !n.id ||
      typeof n.id !== "string" ||
      (n.label !== undefined && typeof n.label !== "string") ||
      !validPoint(n.at)
    )
      invalid()
    let p: Tree[number] | undefined = n
    const trail = new Set<string>()
    while (p && !seen.has(p.id)) {
      if (trail.has(p.id)) invalid()
      trail.add(p.id)
      if (p.parent === undefined) break
      p = map.get(p.parent)
      if (!p) invalid()
    }
    for (const id of trail) seen.add(id)
  }
  return map
}

/** Stable node IDs distinguish a move, a relabel and a change of parent. */
export function diffTree(before: Tree, after: Tree): TreeDiff {
  const a = index(before),
    b = index(after)
  const changes = (test: (n: Tree[number], p: Tree[number]) => boolean) =>
    after.filter((n) => a.has(n.id) && test(n, a.get(n.id)!)).map((n) => n.id)
  return {
    added: [...b.keys()].filter((k) => !a.has(k)),
    removed: [...a.keys()].filter((k) => !b.has(k)),
    moved: changes((n, p) => n.at[0] !== p.at[0] || n.at[1] !== p.at[1]),
    reparented: changes((n, p) => n.parent !== p.parent),
    updated: changes((n, p) => n.label !== p.label),
  }
}

/** Each step shows the new tree. A double rim marks an edit. The former
 * parents of deleted children are marked too. Edges dock outside the rims. */
export function TreeStepDiff(trees: Tree[], options?: Steps) {
  if (trees.reduce((n, t) => n + t.length, 0) > 20000) throw RangeError("Tree sequence too large")
  return steps(trees, options, (tree, old) => {
    const delta = diffTree(old, tree)
    const changed = new Set(Object.values(delta).flat())
    for (const n of old) if (delta.removed.includes(n.id) && n.parent) changed.add(n.parent)
    const at = new Map(tree.map((n) => [n.id, n.at]))
    const out: Primitive[] = []
    for (const { id, parent, at: p, label } of tree) {
      const active = changed.has(id),
        color = active ? "amber" : "cyan"
      if (parent) {
        const q = at.get(parent)!,
          v = scale(unit(sub(q, p)), 34)
        out.push(path([add(p, v), sub(q, v)], { color, width: active ? 4 : 2 }))
      }
      const rim = (r: number) =>
        path(
          arc(p, r, 0, TAU, 20).map(([x, y]): XY => [Math.round(x), Math.round(y)]),
          { closed: true, color },
        )
      out.push(rim(28), tex(label ?? id, p, { size: 30 }))
      if (active) out.push(rim(34))
    }
    return out
  })
}
