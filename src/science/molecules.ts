import {
  type XYZ,
  type XY,
  add,
  scale,
  sub,
  norm,
  unit,
  perp,
  cis,
  TAU,
  seq,
  finite,
} from "../math.js"
import { type Color, type Primitive, path, resolve } from "../tape.js"
import { type Camera, ThreeDStage, orbitCamera, occlusion } from "../spatial3d/index.js"
import { add3, scale3, dot3 } from "../geometry/index.js"
import { minus, observer, at3 } from "../spatial3d/visibility.js"
import {
  type Structure,
  type Atom,
  type Bond,
  type LatticeBasis,
  reciprocalBasis,
  fractionalToCartesian,
  cellEdges,
  millerPlane,
  covalentRadius,
  crystalUnitCell,
} from "./crystals.js"

export type MoleculeOptions = {
  camera?: Partial<Camera>
  origin?: XYZ
  cell?: boolean
  plane?: XYZ
  level?: number
  radii?: Record<string, number>
  colors?: Record<string, Color>
  ballScale?: number
}
export type MoleculeModel = MoleculeOptions & {
  type: "crystal" | "molecule"
  structure: Structure
  end?: Partial<Camera>
}
const xyz = (p: XYZ) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite)
export function validateStructure({ atoms, bonds, basis }: Structure, opts: MoleculeOptions = {}) {
  if (
    !Array.isArray(atoms) ||
    !atoms.length ||
    atoms.length > 100000 ||
    atoms.some(
      (a) =>
        !xyz(a.position) ||
        typeof a.element !== "string" ||
        !/^[A-Z][a-z]?$/.test(a.element) ||
        (a.occupancy !== undefined &&
          (!Number.isFinite(a.occupancy) || a.occupancy < 0 || a.occupancy > 1)),
    ) ||
    !Array.isArray(bonds) ||
    bonds.length > 250000 ||
    bonds.some(
      (p) =>
        !Array.isArray(p) ||
        p.length !== 2 ||
        p[0] === p[1] ||
        p.some((i) => !Number.isInteger(i) || i < 0 || i >= atoms.length),
    )
  )
    throw RangeError("Invalid atoms or bonds")
  if (basis) {
    if (!Array.isArray(basis) || basis.length !== 3 || !basis.every(xyz))
      throw RangeError("Invalid lattice basis")
    reciprocalBasis(basis)
  }
  if ((opts.cell || opts.plane) && !basis) throw RangeError("A unit cell is required")
  if (opts.plane !== undefined) {
    if (!xyz(opts.plane)) throw RangeError("Invalid Miller plane")
    millerPlane(basis!, opts.plane, opts.level)
  }
  if (
    (opts.origin !== undefined && !xyz(opts.origin)) ||
    [opts.ballScale ?? 1, ...Object.values(opts.radii ?? {})].some(
      (r) => !Number.isFinite(r) || r <= 0,
    )
  )
    throw RangeError("Invalid molecular parameters")
  for (const c of Object.values(opts.colors ?? {})) resolve("obsidian-cinema", c)
}

/** Ideal cubic ABO3 geometry. The default 4 Å cell is illustrative. */
export function cubicPerovskite(a = 4, A = "Ca", B = "Ti", X = "O") {
  return crystalUnitCell(
    {
      lengths: [a, a, a],
      sites: [
        { element: A, fractional: [0, 0, 0] },
        { element: B, fractional: [0.5, 0.5, 0.5] },
        ...seq(3, (i) => {
          const fractional: XYZ = [0.5, 0.5, 0.5]
          fractional[i] = 0
          return { element: X, fractional }
        }),
      ],
    },
    { cutoff: a * 0.51 },
  )
}

const palette: Record<string, Color> = {
  Ca: "cyan",
  Sr: "cyan",
  Ti: "amber",
  O: "coral",
  H: "ink",
  C: "muted",
  N: "violet",
  F: "emerald",
  Cl: "emerald",
  S: "amber",
}
type Ball = {
  at: XY
  horizontal: XY
  vertical: XY
  radius: number
  major: number
  depth: number
  position: XYZ
  atom: Atom
  index: number
  color: Color
}
function projectBall(
  stage: ThreeDStage,
  atom: Atom,
  index: number,
  origin: XYZ,
  opts: MoleculeOptions,
): Ball {
  const e = atom.element,
    p = minus(atom.position, origin)
  const r =
    (opts.radii && Object.hasOwn(opts.radii, e) ? opts.radii[e] : 0.12 + 0.14 * covalentRadius(e)) *
    (opts.ballScale ?? 1)
  const color =
    opts.colors && Object.hasOwn(opts.colors, e) ? opts.colors[e] : (palette[e] ?? "violet")
  const { p: q, depth } = stage.project(p),
    u = sub(q, stage.center)
  const { focal: f, projection } = stage.camera
  let at = q,
    major = r * stage.zoom,
    minor = major
  // Tangent cone of a sphere intersected with the image plane. Away from
  // the optical axis the projected center shifts and the silhouette stretches.
  if (projection === "perspective") {
    const d = f - depth,
      h = d * d - r * r
    if (h <= 0) throw RangeError("Camera intersects an atom")
    const lateral = (norm(u) * d) / (stage.zoom * f)
    at = add(stage.center, scale(u, (d * d) / h))
    minor = (stage.zoom * f * r) / Math.sqrt(h)
    major = minor * Math.sqrt(1 + (lateral * lateral) / h)
  }
  const direction: XY = projection === "perspective" && norm(u) > 1e-10 ? unit(u) : [1, 0]
  return {
    at,
    horizontal: scale(direction, major),
    vertical: scale(perp(direction), minor),
    radius: r,
    major,
    depth,
    position: p,
    atom,
    index,
    color,
  }
}
const circle = seq(48, (i) => cis((i * TAU) / 48))
function shade({ at, color, horizontal, vertical }: Ball) {
  return path(
    circle.map(([x, y]) => add(at, add(scale(horizontal, x), scale(vertical, y)))),
    { fill: color, width: 0, closed: true, ball: true },
  )
}
type ProjectOptions = MoleculeOptions & { center?: XY; scale?: number; orbit?: XY }
function project(s: Structure, opts: ProjectOptions) {
  const { atoms, bonds, basis } = s
  const stage = new ThreeDStage(opts.camera, opts.center, opts.scale ?? 60).orbit(
    ...(opts.orbit ?? [0, 0]),
  )
  const view = observer(stage)
  const origin =
    opts.origin ??
    (basis && opts.cell
      ? fractionalToCartesian(basis, [0.5, 0.5, 0.5])
      : scale3(atoms.map((a) => a.position).reduce(add3), 1 / atoms.length))
  const balls = atoms.map((a, i) => projectBall(stage, a, i, origin, opts))
  const order = balls.filter((p) => p.atom.occupancy !== 0).sort((a, b) => a.depth - b.depth)
  const blockers = order.map((p) => ({
    kind: "sphere" as const,
    center: p.position,
    radius: p.radius,
  }))
  const clip = order.length <= 96 ? occlusion(stage, blockers) : null
  const items: Primitive[] = []
  type Line = { points: XY[]; depth: number; pair: Bond }
  const lines: Line[] = []
  for (const pair of bonds) {
    const a = balls[pair[0]],
      b = balls[pair[1]]
    if (a.atom.occupancy === 0 || b.atom.occupancy === 0) continue
    const u = a.position,
      v = b.position
    const dx = minus(v, u)
    const blockers =
      clip ??
      occlusion(
        stage,
        [a, b].map((p) => ({ kind: "sphere", center: p.position, radius: p.radius })),
      )
    for (const span of blockers.split([u, v]))
      if (!span.back)
        lines.push({
          points: span.points,
          depth: stage.project(at3(u, dx, (span.from + span.to) / 2)).depth,
          pair,
        })
  }
  lines.sort((a, b) => a.depth - b.depth)
  if (opts.cell && basis) items.push(...wireframe(stage, basis, origin, clip))
  const section = opts.plane && millerPlane(basis!, opts.plane, opts.level)
  if (section) {
    const vs = section.vertices.map((p) => minus(p, origin))
    items.push(
      path(
        vs.map((p) => stage.project(p).p),
        { width: 0, fill: "emerald", fillOpacity: 0.25, closed: true },
      ),
    )
    items.push(
      ...vs.map((p, i) =>
        path(stage.vector(minus(vs[(i + 1) % vs.length], p), p), { color: "emerald", width: 2.25 }),
      ),
    )
  }
  // Large structures use an interleaved depth sort instead of O(atoms × bonds) clipping.
  const draw = (line: Line) => {
    const { focal: f, projection } = stage.camera
    const w = stage.zoom * 0.082 * (projection === "perspective" ? f / (f - line.depth) : 1)
    items.push(
      path(line.points, { width: w, color: "muted" }),
      path(line.points, { width: w * 0.38, color: "ink", opacity: 0.45 }),
    )
  }
  let next = 0
  for (const ball of order) {
    if (!clip) while (next < lines.length && lines[next].depth < ball.depth) draw(lines[next++])
    items.push(shade(ball))
  }
  for (; next < lines.length; next++) draw(lines[next])
  return { items, balls: order, bonds: lines, section, view }
}
function wireframe(
  stage: ThreeDStage,
  basis: LatticeBasis,
  origin: XYZ,
  clip: ReturnType<typeof occlusion> | null,
) {
  const view = observer(stage),
    axes = reciprocalBasis(basis)
  const out: Primitive[] = []
  for (const [a, b] of cellEdges(basis)) {
    const p = minus(a, origin),
      q = minus(b, origin)
    const toward = view.eye ? minus(view.eye, p) : view.direction
    const back = !axes.some(
      (v) => Math.abs(dot3(v, minus(a, b))) < 1e-9 && dot3(v, toward) * (dot3(v, a) - 0.5) > 1e-10,
    )
    const spans = clip?.split([p, q]) ?? [
      { back: false, points: [stage.project(p).p, stage.project(q).p] },
    ]
    for (const span of spans)
      if (!span.back)
        out.push(
          path(span.points, {
            width: back ? 1.15 : 1.6,
            color: "muted",
            opacity: back ? 0.47 : 0.82,
            dash: back ? "4 5" : undefined,
          }),
        )
  }
  return out
}
export function molecularProjection(s: Structure, options: ProjectOptions = {}) {
  validateStructure(s, options)
  finite(options.scale ?? 60)
  return project(s, options)
}
export function molecularFrame(
  m: MoleculeModel & { center: XY; scale: number },
  k: number,
  orbit: XY,
) {
  const camera = orbitCamera(m.camera ?? {}, m.end ?? { theta: (m.camera?.theta ?? 0.7) + 1.4 }, k)
  return project(m.structure, { ...m, orbit, camera, cell: m.cell ?? m.type === "crystal" }).items
}
