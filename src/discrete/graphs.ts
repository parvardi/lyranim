import {
  type XY,
  type XYZ,
  type Bounds,
  TAU,
  seq,
  samples,
  add,
  scale,
  sub,
  mix,
  dot,
  norm,
  unit,
  cis,
  lerp,
  count,
} from "../math.js"
import { add3, scale3, cross3, dot3, unit3 } from "../geometry/index.js"
export type Matrix2 = [XY, XY]
export type Matrix3 = [XYZ, XYZ, XYZ]
export function ApplyMatrix(m: Matrix2, p: XY, t?: number): XY
export function ApplyMatrix(m: Matrix3, p: XYZ, t?: number): XYZ
export function ApplyMatrix(m: Matrix2 | Matrix3, p: XY | XYZ, t = 1) {
  if (m.length !== p.length) throw RangeError("Dimension mismatch")
  return m.map((row, i) =>
    lerp(
      p[i],
      row.reduce((s, x, j) => s + x * p[j], 0),
      t,
    ),
  )
}
export const determinant = ([[a, b], [c, d]]: Matrix2) => a * d - b * c
export function eigenvectors(m: Matrix2) {
  const [[a, b], [c, d]] = m,
    D = (a - d) ** 2 + 4 * b * c
  if (D < 0) return []
  if (!D && !b && !c)
    return [
      { value: a, vector: [1, 0] as XY },
      { value: a, vector: [0, 1] as XY },
    ]
  return (D ? [1, -1] : [1]).map((sign) => {
    const value = (a + d + sign * Math.sqrt(D)) / 2,
      v: XY = [b, value - a],
      w: XY = [value - d, c]
    return { value, vector: unit(norm(v) > norm(w) ? v : w) }
  })
}
export function NonlinearWarpGrid(
  f: (p: XY) => XY,
  t: number,
  [x, X, y, Y]: Bounds = [-2, 2, -2, 2],
  n = 8,
  steps = 48,
) {
  return seq(2 * (count(n, 500) + 1), (i) =>
    samples(steps, (s) => {
      const u = (i % (n + 1)) / n,
        p: XY = [lerp(x, X, i <= n ? u : s), lerp(y, Y, i <= n ? s : u)]
      return mix(p, f(p), t)
    }),
  )
}
function linearGrid2D(m: Matrix2, t: number, bounds?: Bounds, n = 8) {
  const transform = (p: XY) => ApplyMatrix(m, p, t),
    u = transform([1, 0]),
    v = transform([0, 1])
  return {
    lines: NonlinearWarpGrid(transform, 1, bounds, n, 1),
    basis: [u, v],
    polygon: [[0, 0], u, add(u, v), v, [0, 0]] as XY[],
    area: determinant([u, v]),
    eigen: eigenvectors(m).map((e) => ({ ...e, tip: transform(e.vector) })),
  }
}
const axes3: Matrix3 = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
]
export const determinant3 = ([a, b, c]: Matrix3) => dot3(a, cross3(b, c))

/** Solve the real invariant lines of a 3x3 map. Work in units of the largest entry.
 * Centering the matrix removes the quadratic term in its characteristic polynomial. */
export function eigenvectors3(m: Matrix3) {
  const scale = Math.max(...m.flat().map(Math.abs)) || 1
  const A = m.map((v) => scale3(v, 1 / scale)) as Matrix3
  const center = (A[0][0] + A[1][1] + A[2][2]) / 3
  const shifted = (x: number) => A.map((v, i) => add3(v, scale3(axes3[i], -x))) as Matrix3
  const B = shifted(center)
  const p = -B.reduce((sum, row, i) => sum + row.reduce((v, x, j) => v + x * B[j][i], 0), 0) / 6
  const q = determinant3(B) / 2
  const delta = p ** 3 + q * q
  const epsilon = 64 * Number.EPSILON * (Math.abs(p ** 3) + q * q)
  let roots: number[]
  if (delta > epsilon) {
    const u = Math.cbrt(q + (q < 0 ? -1 : 1) * Math.sqrt(delta))
    roots = [u - p / u]
  } else if (delta < -epsilon) {
    const a = Math.acos(Math.max(-1, Math.min(1, q / Math.sqrt(-(p ** 3)))))
    roots = [0, 1, 2].map((i) => 2 * Math.sqrt(-p) * Math.cos((a + TAU * i) / 3))
  } else {
    const u = Math.cbrt(q)
    roots = Math.abs(u) < 1e-13 ? [0] : [2 * u, -u]
  }
  return roots
    .sort((a, b) => b - a)
    .flatMap((root) => {
      const value = root + center
      // Modified Gram-Schmidt on the row space handles repeated and defective eigenvalues.
      const rows = shifted(value)
      const basis: XYZ[] = []
      const perpendicular = (v: XYZ) => basis.reduce((x, u) => add3(x, scale3(u, -dot3(u, x))), v)
      const pivot = (vectors: XYZ[]) =>
        vectors.map(perpendicular).sort((a, b) => dot3(b, b) - dot3(a, a))[0]
      while (basis.length < 2) {
        const v = pivot(rows)
        if (Math.hypot(...v) <= 1e-9) break
        basis.push(unit3(v))
      }
      const rank = basis.length
      while (basis.length < 3) basis.push(unit3(pivot(axes3)))
      const kernel = basis.slice(rank)
      return kernel.map((vector) => ({ value: value * scale, vector }))
    })
}

export function nonlinearGrid3D(f: (p: XYZ) => XYZ, t: number, n = 4, steps = 32) {
  count(n, 64)
  count(steps, 4096)
  if (3 * (n + 1) ** 2 * (steps + 1) > 2000000) throw RangeError("Grid budget exceeded")
  return axes3.flatMap((a, k) =>
    seq(n + 1, (i) =>
      seq(n + 1, (j) => {
        const p = add3(
          scale3(axes3[(k + 1) % 3], i / n - 0.5),
          scale3(axes3[(k + 2) % 3], j / n - 0.5),
        )
        return samples(steps, (s) => {
          const v = add3(p, scale3(a, s - 0.5))
          return add3(scale3(v, 1 - t), scale3(f(v), t))
        })
      }),
    ).flat(),
  )
}
export function linearGrid3D(m: Matrix3, t: number, n = 4) {
  const basis = axes3.map((v) => ApplyMatrix(m, v, t)) as Matrix3
  return {
    basis,
    volume: determinant3(basis),
    eigen: eigenvectors3(m).map((e) => ({ ...e, tip: ApplyMatrix(m, e.vector, t) })),
    lines: nonlinearGrid3D((p) => ApplyMatrix(m, p), t, n, 1),
  }
}
export function LinearTransformGrid(
  m: Matrix2,
  t: number,
  bounds?: Bounds,
  n?: number,
): ReturnType<typeof linearGrid2D>
export function LinearTransformGrid(
  m: Matrix3,
  t: number,
  n?: number,
): ReturnType<typeof linearGrid3D>
export function LinearTransformGrid(
  m: Matrix2 | Matrix3,
  t: number,
  bounds?: Bounds | number,
  n?: number,
) {
  return m.length === 3
    ? linearGrid3D(m, t, typeof bounds === "number" ? bounds : undefined)
    : linearGrid2D(m, t, typeof bounds === "number" ? undefined : bounds, n)
}
export type Edge = [number, number]
export type Graph = { n: number; edges: Edge[] }
function adjacency({ n, edges }: Graph, directed = false) {
  const lists = seq(count(n, 10000), () => [] as number[])
  for (const [i, j] of edges) {
    if (!lists[i] || !lists[j]) throw RangeError("Invalid edge")
    lists[i].push(j)
    if (!directed) lists[j].push(i)
  }
  return lists
}
export const circular = (n: number) => seq(n, (i) => cis((TAU * i) / n - Math.PI / 2))
const row = (i: number, n: number) => (n === 1 ? 0 : (2 * i) / (n - 1) - 1)
export function bipartite(a: number, b: number): XY[] {
  return [...seq(a, (i) => [-1, row(i, a)] as XY), ...seq(b, (i) => [1, row(i, b)] as XY)]
}
export function bfs(g: Graph, source = 0, directed = false) {
  const lists = adjacency(g, directed),
    order = [source],
    distance = seq(g.n, () => Infinity),
    tree: Edge[] = []
  distance[source] = 0
  for (const v of order)
    for (const w of lists[v])
      if (distance[w] === Infinity) {
        distance[w] = distance[v] + 1
        order.push(w)
        tree.push([v, w])
      }
  return { order, distance, tree }
}
export function layeredDAG(g: Graph): XY[] {
  const lists = adjacency(g, true),
    degree = seq(g.n, () => 0),
    level = degree.slice()
  g.edges.forEach(([, j]) => degree[j]++)
  const queue = degree.flatMap((d, i) => (d ? [] : [i]))
  for (const i of queue)
    for (const j of lists[i]) {
      level[j] = Math.max(level[j], level[i] + 1)
      if (!--degree[j]) queue.push(j)
    }
  if (queue.length !== g.n) throw RangeError("Cycle in DAG")
  const rows = seq(Math.max(...level) + 1, () => [] as number[])
  queue.forEach((i) => rows[level[i]].push(i))
  return level.map((l, i) => [row(rows[l].indexOf(i), rows[l].length), row(l, rows.length)])
}
export const tree = (g: Graph, root = 0) => layeredDAG({ n: g.n, edges: bfs(g, root).tree })
/** Tutte embedding. Provide a cyclic outer face of a 3-connected planar graph. */
export function planar(g: Graph, outer: number[], iterations = 200) {
  const lists = adjacency(g),
    border = circular(outer.length)
  let p = seq(g.n, (i) => border[outer.indexOf(i)] ?? ([0, 0] as XY))
  for (let k = 0; k < count(iterations); k++)
    p = p.map((a, i) =>
      outer.includes(i) || !lists[i].length
        ? a
        : scale(
            lists[i].reduce((s, j) => add(s, p[j]), [0, 0] as XY),
            1 / lists[i].length,
          ),
    )
  return p
}
export function springLayout(g: Graph, iterations = 120) {
  const p = circular(g.n),
    k = Math.sqrt(4 / g.n)
  adjacency(g)
  for (let step = 0; step < count(iterations); step++) {
    const forces = p.map((a, i) =>
      p.reduce(
        (sum, b, j) =>
          i === j
            ? sum
            : add(sum, scale(sub(a, b), (k * k) / Math.max(1e-7, dot(sub(a, b), sub(a, b))))),
        [0, 0] as XY,
      ),
    )
    for (const [i, j] of g.edges) {
      const d = sub(p[i], p[j]),
        f = scale(d, norm(d) / k)
      forces[i] = sub(forces[i], f)
      forces[j] = add(forces[j], f)
    }
    forces.forEach((f, i) => {
      p[i] = add(
        p[i],
        scale(f, Math.min(1, (0.1 * (1 - step / iterations)) / Math.max(1e-8, norm(f)))),
      )
    })
  }
  const r = Math.max(...p.map(norm))
  return p.map((v) => scale(v, 1 / r))
}
export const layouts = { circular, bipartite, tree, layeredDAG, planar, spring: springLayout }
export function spanningTree(g: Graph, weights: number[]) {
  const ids = seq(g.n, (i) => i),
    edges: Edge[] = []
  g.edges
    .map((e, i) => ({ e, w: weights[i] }))
    .sort((a, b) => a.w - b.w)
    .forEach(({ e: [a, b] }) => {
      const x = ids[a],
        y = ids[b]
      if (x === y) return
      edges.push([a, b])
      ids.forEach((v, i) => {
        if (v === x) ids[i] = y
      })
    })
  return edges
}
export function networkFlow(g: Graph, capacities: number[], source = 0, sink = g.n - 1) {
  if (
    source === sink ||
    capacities.length !== g.edges.length ||
    capacities.some((c) => c < 0 || !Number.isFinite(c))
  )
    throw RangeError("Invalid flow network")
  const lists = adjacency(g),
    r = seq(count(g.n, 1024), () => seq(g.n, () => 0))
  g.edges.forEach(([a, b], i) => (r[a][b] += capacities[i]))
  const steps: { path: number[]; amount: number }[] = []
  let value = 0
  for (;;) {
    const q = [source],
      parent = seq(g.n, () => -1)
    parent[source] = source
    for (const a of q)
      for (const b of lists[a])
        if (parent[b] < 0 && r[a][b] > 0) {
          parent[b] = a
          q.push(b)
        }
    if (parent[sink] === -1) return { value, steps, residual: r }
    const path = [sink]
    let amount = Infinity
    for (let b = sink; b !== source; b = parent[b]) {
      amount = Math.min(amount, r[parent[b]][b])
      path.unshift(parent[b])
    }
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1],
        b = path[i]
      r[a][b] -= amount
      r[b][a] += amount
    }
    value += amount
    steps.push({ path, amount })
  }
}
export function highlightPath(path: number[], t: number) {
  const x = (path.length - 1) * t
  return path.slice(1).map((b, i) => ({ a: path[i], b, progress: Math.max(0, Math.min(x - i, 1)) }))
}
export function ramsey(
  n: number,
  color: (i: number, j: number) => number = (a, b) => (Math.min(b - a, n - b + a) === 1 ? 0 : 1),
) {
  const edges: Edge[] = [],
    colors: number[] = [],
    triangles: number[][] = []
  for (let i = 0; i < count(n, 128); i++)
    for (let j = i + 1; j < n; j++) {
      edges.push([i, j])
      const c = color(i, j)
      colors.push(c)
      for (let k = j + 1; k < n; k++)
        if (color(i, k) === c && color(j, k) === c) triangles.push([i, j, k])
    }
  return { n, edges, colors, triangles }
}
export function vertexColors(g: Graph) {
  const lists = adjacency(g),
    colors = seq(g.n, () => -1)
  lists.forEach((neighbors, i) => {
    let c = 0
    while (neighbors.some((j) => colors[j] === c)) c++
    colors[i] = c
  })
  return colors
}
export function matrix(rows: (number | string)[][]) {
  if (!rows.length || rows.some((r) => r.length !== rows[0].length))
    throw RangeError("Ragged matrix")
  return "\\begin{bmatrix}" + rows.map((r) => r.join("&")).join("\\\\") + "\\end{bmatrix}"
}
export const tensor = (slices: (number | string)[][][]) => slices.map(matrix).join("\\;\\big|\\;")
export function commutativeDiagram(labels: string[][], edges: [number, number, string][]) {
  const nodes = labels.flatMap((r, j) => r.map((tex, i) => ({ tex, p: [i, j] as XY })))
  return { nodes, arrows: edges.map(([a, b, tex]) => ({ tex, from: nodes[a].p, to: nodes[b].p })) }
}
