import { type XY, scale, sub, unit, mix, add } from "../math.js"
import { type Item, type Color, path, model, dotAt, tex, label } from "../tape.js"
import {
  type Graph,
  type Edge,
  bfs,
  networkFlow,
  spanningTree,
  vertexColors,
  commutativeDiagram,
} from "./graphs.js"
export type GraphSteps =
  | { kind: "bfs"; source?: number; directed?: boolean }
  | { kind: "flow"; capacities: number[]; source?: number; sink?: number }
  | { kind: "tree"; weights: number[] }
  | { kind: "path"; vertices: number[] }
  | { kind: "color"; edges?: number[]; vertices?: number[]; palette?: Color[] }
/** Draw structural edges first, then a timeline of algorithm events. Vertex positions are logical pixels. */
export function graphAnimation(
  g: Graph,
  positions: XY[],
  steps: GraphSteps,
  start = 0,
  interval = 0.6,
) {
  if (g.n !== positions.length || interval <= 0) throw RangeError("Invalid layout or interval")
  const items: Item[] = [],
    enabled = steps.kind === "flow" || (steps.kind === "bfs" && steps.directed)
  const at = (i: number) => start + i * interval
  const reveal = (i: number) => [{ kind: "create" as const, start: at(i), duration: interval }]
  const edge = ([i, j]: Edge, color: Color, width: number, delay?: number) => {
    const a = positions[i],
      b = positions[j],
      gap = scale(unit(sub(b, a)), 10)
    return path([add(a, gap), sub(b, gap)], {
      color,
      width,
      arrow: !!enabled,
      effects: delay === undefined ? [] : reveal(delay),
    })
  }
  for (const e of g.edges) items.push(edge(e, "muted", 1.8))
  for (const p of positions) items.push(dotAt(p, { color: "muted", radius: 7 }))
  const colors: Color[] = ["cyan", "amber", "coral", "emerald", "violet"]
  if (steps.kind === "color") {
    const palette = steps.palette ?? colors,
      marks = steps.vertices ?? vertexColors(g)
    if (!palette.length) throw RangeError("Empty palette")
    steps.edges?.forEach((c, i) => items.push(edge(g.edges[i], palette[c % palette.length], 3, i)))
    marks.forEach((c, i) =>
      items.push(
        dotAt(positions[i], { color: palette[c % palette.length], radius: 9, effects: reveal(i) }),
      ),
    )
  } else if (steps.kind === "flow") {
    g.edges.forEach(([a, b], i) =>
      items.push(label(mix(positions[a], positions[b], 0.5), String(steps.capacities[i]))),
    )
    let time = start
    for (const s of networkFlow(g, steps.capacities, steps.source, steps.sink).steps) {
      const points = s.path.map((i) => positions[i]),
        duration = interval * (points.length - 1)
      items.push(
        model(
          {
            type: "walk",
            points,
            scale: 5 + Math.log1p(s.amount),
            center: [0, 0],
            timing: { start: time, duration, ease: "linear" },
            trail: true,
            color: "amber",
          },
          {
            effects: [
              { kind: "create", duration: 0, start: time },
              { kind: "fade", duration: interval, start: time + duration },
            ],
          },
        ),
      )
      time += duration
    }
  } else {
    const edges =
      steps.kind === "bfs"
        ? bfs(g, steps.source, steps.directed).tree
        : steps.kind === "tree"
          ? spanningTree(g, steps.weights)
          : steps.vertices.slice(1).map((v, i): Edge => [steps.vertices[i], v])
    edges.forEach((e, i) =>
      items.push(
        edge(e, "cyan", 3, i),
        dotAt(positions[e[1]], {
          color: "amber",
          radius: 8,
          glow: true,
          effects: reveal(i + 0.65),
        }),
      ),
    )
  }
  return items
}
export function diagramItems(
  diagram: ReturnType<typeof commutativeDiagram>,
  origin: XY = [280, 150],
  spacing: XY = [320, 205],
  padding = 47,
) {
  const project = ([x, y]: XY): XY => add(origin, [x * spacing[0], y * spacing[1]])
  const items: Item[] = diagram.nodes.map((n) => tex(n.tex, project(n.p)))
  for (const { from, to, tex: value } of diagram.arrows) {
    const a = project(from),
      b = project(to),
      v = scale(unit(sub(b, a)), padding)
    items.push(path([add(a, v), sub(b, v)], { arrow: true, color: "cyan" }))
    if (value)
      items.push(
        label(mix(a, b, 0.5), value, {
          color: "amber",
          normal: Math.abs(v[0]) > Math.abs(v[1]) ? [0, -1] : [1, 0],
        }),
      )
  }
  return items
}
