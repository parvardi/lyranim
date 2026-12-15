import { traceFrame, type LocusSpec } from "./locus.js"
export { Locus, InvariantMeter, type LocusSpec, type LocusOptions, type Meter } from "./locus.js"
import { type Constructive, constructiveFrame } from "./constructive.js"
export type { Constructive } from "./constructive.js"
import { type MoleculeModel, molecularFrame } from "./science/molecules.js"
import { type ProbabilityModel, probabilityFrame } from "./science/probability.js"
import { type AttentionModel, type TensorModel, routingFrame } from "./science/attention.js"
import { type SignalModel, signalFrame } from "./science/visuals.js"
import { type FourierModel, epicycleFrame } from "./science/fourier.js"
import { type ODEModel, phasePortrait } from "./science/phase.js"
import { type WorldModel, expandWorld } from "./spatial3d/constructions.js"
import { compileTikz } from "./tikz/index.js"
import { measured } from "./geometry/arc-length.js"
import { type XY, type Bounds, sub, scale, clamp, lerp, dist, hexMix, arc } from "./math.js"
import {
  type Primitive,
  type Timing,
  type Color,
  path,
  dotAt,
  ring,
  tex,
  label,
  text,
  progress,
} from "./tape.js"
import {
  circumcircle,
  orthocenter,
  centroid,
  ninePointCircle,
  perpendicularFoot,
  Line,
  midpoint,
} from "./geometry/index.js"
import {
  ThreeDStage,
  torus,
  heightField,
  orbitCamera,
  type Camera,
  type Face,
  crystalLattice,
  torusFlux,
  visibilityPaths,
  splitAtLevel,
  tangentPlane,
} from "./spatial3d/index.js"
import {
  ConformalGrid,
  expComplex,
  square,
  reciprocal,
  logComplex,
  phasors,
  phasorTrace,
} from "./complex/index.js"
import { LinearTransformGrid, NonlinearWarpGrid, type Matrix2 } from "./discrete/index.js"
import { riemann, type SumMode } from "./graphing/index.js"

export type Reactive = { center: XY; scale: number; timing: Timing; slider?: string; range?: XY }
// Only these fixed, private surfaces share lighting between poses. User
// meshes can be deformed or relit in place and always get fresh shading.
const shades = new WeakMap<Face, string>()
let ringMesh: Face[] | undefined,
  saddleMesh: Face[] | undefined,
  saddleHalves: ReturnType<typeof splitAtLevel> | undefined
export type Model = Reactive &
  (
    | Constructive
    | LocusSpec
    | MoleculeModel
    | ProbabilityModel
    | AttentionModel
    | TensorModel
    | SignalModel
    | FourierModel
    | ODEModel
    | WorldModel
    | {
        type: "triangle"
        staged?: boolean
        vertices: [XY, XY, XY]
        draggable?: boolean
        handles?: string[]
        bounds?: Bounds
      }
    | {
        type: "mesh"
        shape: "torus" | "saddle" | "wave" | "crystal" | Face[]
        camera?: Partial<Camera>
        end?: Partial<Camera>
        flux?: boolean
        tangent?: boolean
      }
    | {
        type: "sums"
        curve: "square" | "sine" | "bell"
        domain: XY
        method: SumMode
        stretch?: number
        readout?: XY
      }
    | {
        type: "conformal"
        map: "square" | "reciprocal" | "exp" | "log"
        domain: Bounds
        divisions?: number
        output?: Bounds
      }
    | { type: "linear"; matrix: Matrix2; warp?: number; domain?: Bounds }
    | {
        type: "phasors"
        sigma: number
        n: number
        alternating?: boolean
        trail?: boolean
        readout?: XY
      }
    | {
        type: "tikz"
        source: string
        draggable?: boolean
        animate?: boolean
        defaults?: Record<string, number>
      }
    | {
        type: "walk"
        points: XY[]
        rim?: boolean
        closed?: boolean
        color?: Color
        trail?: boolean
      }
  )
export type State = {
  params: Record<string, number>
  points: Record<string, XY>
  orbit: XY
  orbits?: Record<string, XY>
}
export const state = (): State => ({
  params: Object.create(null),
  points: Object.create(null),
  orbit: [0, 0],
  orbits: Object.create(null),
})
export function modelValue(m: Model, t: number, params: Record<string, number>) {
  const [a, b] = m.range ?? [0, 1]
  return m.slider && Object.hasOwn(params, m.slider)
    ? params[m.slider]
    : lerp(a, b, progress(t, m.timing))
}
const tikzCache = new WeakMap<Model, { params: string; items: Primitive[] }>()
export function expandModel(
  m: Model,
  t: number,
  state: State,
  block?: { start: number; id: string },
): Primitive[] {
  const k = modelValue(m, t, state.params),
    c = m.center,
    s = m.scale
  const xy = ([x, y]: XY): XY => [c[0] + s * x, c[1] - s * y]
  const out: Primitive[] = []
  switch (m.type) {
    case "locus":
      return traceFrame(m, k)
    case "olympiad":
    case "inequality":
    case "lattice":
      return constructiveFrame(m, k, state.points)
    case "crystal":
    case "molecule":
      return molecularFrame(m, k, (block && state.orbits?.[block.id]) || state.orbit)
    case "attention":
    case "tensor":
      return routingFrame(m, k)
    case "density":
    case "markov":
      return probabilityFrame(m, k)
    case "signal":
      return signalFrame(m, k)
    case "fourier":
      return epicycleFrame(m, k)
    case "ode":
      return phasePortrait(m, k, state.points)
    case "sphere":
    case "honeycomb":
    case "tusi":
    case "stereographic":
      return expandWorld(m, c, s, k, (block && state.orbits?.[block.id]) || state.orbit)
    case "tikz": {
      const params = JSON.stringify([state.params, state.points])
      const cache = tikzCache.get(m)
      if (cache?.params === params) return cache.items
      const options = {
        origin: m.center,
        scale: m.scale,
        params: { ...m.defaults, ...state.params },
        points: state.points,
        draggable: m.draggable,
        animate: m.animate,
        start: m.timing.start,
        duration: m.timing.duration,
      }
      const { items } = compileTikz(m.source, options)
      tikzCache.set(m, { params, items })
      return items
    }
    case "triangle": {
      const origin = block?.start ?? 0
      const handles = m.handles ?? ["A", "B", "C"]
      const pts = m.vertices.map((p, i) => state.points[handles[i]] ?? p) as [XY, XY, XY]
      const [a, b, d] = pts
      const G = centroid(a, b, d)
      out.push(
        path(pts, { closed: true, color: "cyan", width: 2.5, fill: "cyan", fillOpacity: 0.055 }),
      )
      try {
        const H = orthocenter(...pts),
          O = circumcircle(...pts),
          N = ninePointCircle(...pts)
        if (O.radius < 2000) {
          const cue = (start: number, duration: number) => ({
            start: m.timing.start + start * m.timing.duration,
            duration: duration * m.timing.duration,
          })
          out.unshift(
            ring(O.center, O.radius, { color: "muted", opacity: 0.55, width: 1.4 }),
            ring(N.center, N.radius, {
              color: "amber",
              width: 2.5,
              glow: true,
              ...(m.staged && { effects: [{ kind: "create", ...cue(0.66, 0.3), ease: "linear" }] }),
            }),
          )
          for (let i = 0; i < 3; i++) {
            const P = pts[i],
              Q = pts[(i + 1) % 3],
              R = pts[(i + 2) % 3],
              foot = perpendicularFoot(P, Line(Q, R))
            const shift = 0.022 * i
            out.push(
              path([P, foot], {
                color: "muted",
                width: 1.4,
                dash: "5 6",
                opacity: 0.85,
                ...(m.staged && { effects: [{ kind: "create", ...cue(0.234 + shift, 0.132) }] }),
              }),
            )
            if (m.staged) {
              const travel = (a: XY, b: XY, color: Color, at: number) =>
                dotAt(a, {
                  color,
                  radius: 5.4,
                  effects: [
                    { kind: "create", ...cue(at + shift, 0.035) },
                    {
                      kind: "along",
                      route: { points: [a, midpoint(a, b)] },
                      ...cue(at + shift, 0.158),
                    },
                  ],
                })
              out.push(
                travel(Q, R, "emerald", 0.014),
                dotAt(foot, {
                  color: "violet",
                  radius: 5.4,
                  effects: [{ kind: "create", ...cue(0.358 + shift, 0.036) }],
                }),
                travel(P, H, "ink", 0.45),
              )
              continue
            }
            for (const p of [foot, midpoint(P, H), midpoint(Q, R)])
              out.push(
                dotAt(p, {
                  color: "amber",
                  radius: 4.2,
                  effects: [{ kind: "create", start: origin + 0.6 + 1.2 * i, duration: 0.8 }],
                }),
              )
            out.push(
              dotAt(Q, {
                effects: [
                  {
                    kind: "along",
                    route: { points: [Q, midpoint(Q, R)] },
                    ease: "linear",
                    start: origin + i * 1.7,
                    duration: 3.5,
                  },
                ],
                color: "emerald",
                radius: 4,
                glow: true,
              }),
            )
          }
          out.push(
            path([O.center, H], { color: "coral", width: 2 }),
            dotAt(H, { color: "coral", glow: true }),
            label(H, "H", { color: "coral" }),
            dotAt(O.center, { color: "emerald" }),
            label(O.center, "O", { color: "emerald" }),
            dotAt(N.center, { color: "amber", radius: 4 }),
            label(N.center, "N", { color: "amber" }),
          )
          out.push(
            tex((m.staged ? "r_{9}\\approx " : "r_{9} = ") + (N.radius / s).toFixed(3), c, {
              color: "amber",
              size: 24,
              ...(m.staged && { effects: [{ kind: "write", ...cue(0.7, 0) }] }),
            }),
          )
        }
      } catch {
        out.push(text("Collinear vertices", c, { color: "coral" }))
      }
      pts.forEach((p, i) =>
        out.push(
          dotAt(p, {
            id: handles[i],
            draggable: m.draggable,
            radius: 7,
            glow: true,
            color: "cyan",
          }),
          label(p, handles[i], { normal: sub(p, G), size: 21, gap: 12 }),
        ),
      )
      break
    }
    case "mesh": {
      const view = orbitCamera(m.camera ?? {}, m.end ?? { theta: 3.1 }, k)
      const orbit = (block && state.orbits?.[block.id]) || state.orbit
      const stage = new ThreeDStage(view, c, s).orbit(...orbit)
      if (m.shape === "crystal") {
        const cell = crystalLattice(undefined, 2)
        for (const bond of cell.bonds) {
          const near = bond.some((v) => v.every((x) => !x))
          out.push(
            path(
              bond.map((v) => stage.project(v).p),
              { color: near ? "amber" : "cyan", opacity: near ? 1 : 0.52, width: near ? 3.5 : 1.6 },
            ),
          )
        }
        for (const { p, depth } of cell.atoms
          .map((p) => stage.project(p))
          .sort((a, b) => a.depth - b.depth)) {
          const r = 9 + depth * 2
          out.push(
            path(arc(p, r, 0, Math.PI * 2, 32), {
              ball: true,
              closed: true,
              width: 0,
              fill: "cyan",
            }),
          )
        }
        break
      }
      const saddle = (x: number, y: number) => {
        const z = 0.56 * (x * x - y * y)
        return Math.abs(z) < 1e-14 ? 0 : z
      }
      const faces = Array.isArray(m.shape)
        ? m.shape
        : m.shape === "torus"
          ? (ringMesh ??= torus(1, 0.43, 44, 22))
          : m.shape === "saddle"
            ? (saddleMesh ??= heightField(saddle, [-1, 1, -1, 1], 24, 24, "#61c8ff"))
            : heightField(
                (x, y) =>
                  (0.65 * Math.cos(5 * Math.hypot(x, y) - 3 * k)) / (1 + 2 * (x * x + y * y)),
                [-1, 1, -1, 1],
                26,
                26,
                "#b396fa",
              )
      const layersOf = (faces: Face[]) =>
        stage
          .mesh(
            faces,
            m.shape === "torus",
            m.shape === "torus" || m.shape === "saddle" ? shades : undefined,
          )
          .map((f) =>
            path(f.points, {
              color: m.flux ? "#0F344B" : ((f.stroke ?? f.fill) as Color),
              width: m.flux ? 0.62 : 0.76,
              closed: true,
              fill: (m.flux ? hexMix(f.fill, "#073151", 0.28) : f.fill) as Color,
            }),
          )
      if (m.shape === "saddle" && m.tangent) {
        // A depth average cannot order intersecting facets. Split at the
        // tangent plane first, then paint each side from far to near.
        const { above, below } = (saddleHalves ??= splitAtLevel(faces, 0))
        const upper = Math.sin(stage.camera.phi) >= 0
        const sheet = tangentPlane(saddle, [0, 0], 0.59).vertices.map((v) => stage.project(v).p)
        out.push(...layersOf(upper ? below : above))
        out.push(
          path(sheet, {
            color: "amber",
            width: 2,
            closed: true,
            fill: { dark: "amber", light: "#FFB226" },
            fillOpacity: 0.45,
          }),
        )
        out.push(...layersOf(upper ? above : below))
        out.push(dotAt(c, { radius: 4.5, color: "amber", glow: true }))
        break
      }
      out.push(...layersOf(faces))
      if (m.flux) {
        // For coprime (2,5), adding π to the minor angle retraces the
        // same line. An extra traversal would obscure the dash pattern.
        const groups = torusFlux(stage, 1, 0.43, 2, 5)
        for (const g of groups)
          out.push(
            path(g.points, {
              color: "#071A30",
              width: g.back ? 3.25 : 6,
              opacity: g.back ? 0.52 : 0.92,
              dash: g.back ? "4 6" : undefined,
            }),
          )
        out.push(
          ...visibilityPaths(
            groups,
            { color: "#FFE19A", width: 3.1 },
            { dash: "4 6", width: 1.7, opacity: 0.78 },
          ),
        )
      }
      break
    }
    case "conformal": {
      const map = { square, reciprocal, exp: expComplex, log: logComplex }[m.map]
      for (const { vertical, lines } of new ConformalGrid(map, m.domain, m.divisions).warp(k, {
        bounds: m.output ?? m.domain,
        tolerance: 0.003,
      })) {
        for (const pts of lines)
          out.push(
            path(pts.map(xy), { color: vertical ? "cyan" : "amber", width: 1.65, opacity: 0.85 }),
          )
      }
      break
    }
    case "linear": {
      const g = LinearTransformGrid(m.matrix, k, m.domain)
      const lines = m.warp
        ? NonlinearWarpGrid(
            ([x, y]) => [x + 0.45 * Math.sin(y * m.warp!), y + 0.45 * Math.sin(x * m.warp!)],
            k,
            m.domain,
          )
        : g.lines
      for (const p of lines)
        out.push(path(p.map(xy), { color: "cyan", width: 1.45, opacity: 0.62 }))
      if (!m.warp) {
        out.push(
          path(g.polygon.map(xy), { color: "amber", width: 2, fill: "amber", fillOpacity: 0.23 }),
        )
        g.eigen.forEach((v) =>
          out.push(
            path([xy(scale(v.vector, -2)), xy(scale(v.vector, 2))], {
              color: "violet",
              dash: "6 5",
              width: 2,
            }),
          ),
        )
        g.basis.forEach((v, i) =>
          out.push(
            path([c, xy(v)], { color: "paper", width: 7, arrow: true }),
            path([c, xy(v)], { color: i ? "coral" : "emerald", width: 4.5, arrow: true }),
          ),
        )
      }
      break
    }
    case "sums": {
      const f = {
        square: (x: number) => x * x,
        sine: Math.sin,
        bell: (x: number) => Math.exp(-x * x),
      }[m.curve]
      const cells = riemann(f, m.domain, clamp(Math.round(k), 1, 512), m.method)
      const map = ([x, y]: XY) => xy([x, y * (m.stretch ?? 1)])
      for (const { points } of cells.cells)
        out.push(
          path(points.map(map), {
            color: "cyan",
            width: 1.35,
            fill: "cyan",
            fillOpacity: 0.18,
            closed: true,
          }),
        )
      if (m.readout)
        out.push(
          tex(
            "N=" +
              (cells.cells.length < 10 ? "\\hspace{0.5em}" : "") +
              cells.cells.length +
              ",\\quad S_N\\approx " +
              cells.sum.toFixed(5),
            m.readout,
            { size: 23, color: "cyan" },
          ),
        )
      break
    }
    case "phasors": {
      const chain = phasors([m.sigma, k], Math.min(4096, m.n), m.alternating)
      const pts = chain.map(xy)
      if (m.trail)
        for (const line of phasorTrace(m.sigma, [m.range?.[0] ?? 0, k], m.n, m.alternating, {
          tolerance: 0.25 / s,
        }))
          out.push(path(line.map(xy), { color: "coral", width: 2.5, opacity: 0.78 }))
      for (let i = 1; i < pts.length; i++)
        out.push(
          path([pts[i - 1], pts[i]], {
            color: i % 2 ? "amber" : "cyan",
            width: i <= 8 ? 2.1 : 1.45,
            opacity: i <= 8 ? 1 : 0.68,
            arrow: dist(pts[i - 1], pts[i]) > 40,
          }),
        )
      out.push(dotAt(pts.at(-1)!, { color: "coral", radius: 6, glow: true }))
      if (m.readout) {
        const name = (m.alternating ? "\\eta" : "S") + "_{" + m.n + "}"
        out.push(
          tex(
            "t=" +
              k.toFixed(3) +
              ",\\quad |" +
              name +
              "|=" +
              Math.hypot(...chain.at(-1)!).toFixed(3),
            m.readout,
            { size: 22, align: "left" },
          ),
        )
      }
      break
    }
    case "walk": {
      const metric = measured(m)
      const u = m.range ? (k - m.range[0]) / (m.range[1] - m.range[0] || 1) : k
      const p = metric.pointAt(u)
      if (m.trail) out.push(path(metric.draw(u), { color: m.color ?? "amber", width: 2.7 }))
      if (m.rim) out.push(dotAt(p, { color: "paper", radius: s + 2.1 }))
      out.push(dotAt(p, { color: m.color ?? "amber", radius: s, glow: true }))
    }
  }
  return out
}

export function canOrbit(m: Model) {
  return (
    m.type === "mesh" ||
    m.type === "molecule" ||
    m.type === "crystal" ||
    m.type === "sphere" ||
    m.type === "stereographic" ||
    (m.type === "tusi" && !!m.spatial)
  )
}
