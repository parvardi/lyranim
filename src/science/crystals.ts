import { type XYZ, count, finite, seq, mod } from "../math.js"
import { add3, scale3, dot3, cross3, unit3 } from "../geometry/index.js"
import { minus, at3, norm2 } from "../spatial3d/visibility.js"

export type LatticeBasis = [XYZ, XYZ, XYZ]
export type Site = { element: string; label?: string; occupancy?: number; fractional: XYZ }
export type Atom = Omit<Site, "fractional"> & { position: XYZ; fractional?: XYZ }
export type Bond = [number, number]
export type Structure = {
  atoms: Atom[]
  bonds: Bond[]
  basis?: LatticeBasis
  bondSource?: "explicit" | "estimated" | "none"
  name?: string
}

export function latticeBasis([a, b, c]: XYZ, angles: XYZ = [90, 90, 90]): LatticeBasis {
  finite(a, b, c, ...angles)
  if (Math.min(a, b, c) <= 0 || angles.some((v) => v <= 0 || v >= 180))
    throw RangeError("Invalid unit cell")
  const [alpha, beta, gamma] = angles.map((v) => (v * Math.PI) / 180)
  const x = Math.cos(beta),
    y = (Math.cos(alpha) - x * Math.cos(gamma)) / Math.sin(gamma)
  const z = 1 - x * x - y * y
  if (z <= 1e-14) throw RangeError("Impossible lattice angles")
  return [
    [a, 0, 0],
    [b * Math.cos(gamma), b * Math.sin(gamma), 0],
    [c * x, c * y, c * Math.sqrt(z)],
  ]
}
export function reciprocalBasis([a, b, c]: LatticeBasis): LatticeBasis {
  const volume = dot3(a, cross3(b, c))
  if (
    !Number.isFinite(volume) ||
    Math.abs(volume) < 1e-12 * Math.sqrt(norm2(a) * norm2(b) * norm2(c)) ||
    !volume
  )
    throw RangeError("Degenerate lattice")
  return [
    scale3(cross3(b, c), 1 / volume),
    scale3(cross3(c, a), 1 / volume),
    scale3(cross3(a, b), 1 / volume),
  ]
}
export function fractionalToCartesian([a, b, c]: LatticeBasis, [x, y, z]: XYZ) {
  return add3(add3(scale3(a, x), scale3(b, y)), scale3(c, z))
}
export function cartesianToFractional(basis: LatticeBasis, p: XYZ): XYZ {
  return reciprocalBasis(basis).map((v) => dot3(v, p)) as XYZ
}
const corners = seq(8, (i): XYZ => [i & 1, (i >> 1) & 1, i >> 2])
export function cellEdges(basis: LatticeBasis) {
  const pts = corners.map((p) => fractionalToCartesian(basis, p)),
    edges: [XYZ, XYZ][] = []
  for (let i = 0; i < 8; i++)
    for (const v of [1, 2, 4]) if (!(i & v)) edges.push([pts[i], pts[i + v]])
  return edges
}
/** Intersect h·f = level with the unit cube in fractional coordinates.
 * The default chooses a member of the family nearest the cell center. */
export function millerPlane(basis: LatticeBasis, hkl: XYZ, level?: number) {
  if (!hkl.every(Number.isSafeInteger) || !hkl.some(Boolean))
    throw RangeError("Invalid Miller indices")
  const g = fractionalToCartesian(reciprocalBasis(basis), hkl),
    normal = unit3(g)
  const sum = hkl[0] + hkl[1] + hkl[2]
  const d = level ?? Math.sign(sum) * Math.round(Math.abs(sum) / 2)
  finite(d)
  const pts: XYZ[] = []
  const push = (p: XYZ) => {
    if (!pts.some((v) => norm2(minus(v, p)) < 1e-18)) pts.push(p)
  }
  for (const [a, b] of cellEdges(basis)) {
    const u = dot3(g, a) - d,
      v = dot3(g, b) - d
    if (Math.abs(u) < 1e-10) push(a)
    if (Math.abs(v) < 1e-10) push(b)
    if (u * v < 0) push(at3(a, minus(b, a), u / (u - v)))
  }
  if (pts.length < 3) throw RangeError("Plane misses the unit cell interior and faces")
  const center = scale3(pts.reduce(add3), 1 / pts.length)
  const x = unit3(minus(pts[0], center)),
    y = cross3(normal, x)
  const angle = (p: XYZ) => Math.atan2(dot3(y, minus(p, center)), dot3(x, minus(p, center)))
  const vertices = pts.sort((p, q) => angle(p) - angle(q))
  return { vertices, center, normal, level: d, spacing: 1 / Math.hypot(...g) }
}

// Approximate single-bond radii in Å. The fallback is for illustration.
const radii: Record<string, number> = {
  H: 0.31,
  D: 0.31,
  C: 0.76,
  N: 0.71,
  O: 0.66,
  F: 0.57,
  B: 0.84,
  Li: 1.28,
  Na: 1.66,
  Mg: 1.41,
  Al: 1.21,
  Si: 1.11,
  P: 1.07,
  S: 1.05,
  Cl: 1.02,
  Ca: 1.76,
  Ti: 1.6,
  Fe: 1.32,
  Co: 1.26,
  Cu: 1.32,
  Zn: 1.22,
  Br: 1.2,
  Sr: 1.95,
  I: 1.39,
  Au: 1.36,
}
export function covalentRadius(element: string) {
  return Object.hasOwn(radii, element) ? radii[element] : 0.8
}
/** Only distinct Cartesian neighbors inside the supplied volume. */
export function estimateBonds(atoms: Atom[], cutoff?: number) {
  if (cutoff !== undefined && (!Number.isFinite(cutoff) || cutoff <= 0))
    throw RangeError("Invalid bond cutoff")
  const size = cutoff ?? 4.6,
    bins = new Map<string, number[]>(),
    bonds: Bond[] = []
  let pairs = 0
  atoms.forEach(({ element, position: p }, i) => {
    finite(...p)
    const [x, y, z] = p.map((v) => Math.floor(v / size))
    if (![x, y, z].every((v) => Math.abs(v) < 2 ** 50)) throw RangeError("Unresolvable bond scale")
    for (let a = x - 1; a <= x + 1; a++)
      for (let b = y - 1; b <= y + 1; b++)
        for (let c = z - 1; c <= z + 1; c++)
          for (const j of bins.get([a, b, c].join()) ?? []) {
            if (++pairs > 5000000 || bonds.length > 250000) throw RangeError("Dense bond search")
            const d = norm2(minus(p, atoms[j].position)),
              r = cutoff ?? 1.16 * (covalentRadius(element) + covalentRadius(atoms[j].element))
            if (d > 1e-12 && d <= r * r + 1e-10) bonds.push([j, i])
          }
    const key = [x, y, z].join()
    if (!bins.has(key)) bins.set(key, [])
    bins.get(key)!.push(i)
  })
  return bonds
}
export type BondOptions = { bonds?: "auto" | "none" | "explicit" | "estimate"; cutoff?: number }
export function structure(
  atoms: Atom[],
  basis: LatticeBasis | undefined,
  explicit: Bond[],
  options: BondOptions,
  name?: string,
): Structure {
  count(atoms.length, 100000)
  const { bonds = "auto", cutoff } = options
  const infer = bonds === "estimate" || (bonds === "auto" && !explicit.length)
  const pairs = infer ? estimateBonds(atoms, cutoff) : bonds === "none" ? [] : explicit
  return {
    atoms,
    basis,
    bonds: pairs,
    bondSource: infer ? "estimated" : pairs.length ? "explicit" : "none",
    name,
  }
}
export function unitFraction(p: XYZ): XYZ {
  return p.map((x) => (Math.abs(x - Math.round(x)) < 1e-8 ? 0 : mod(x, 1))) as XYZ
}
type CellInput = { lengths: XYZ; angles?: XYZ; sites: Site[] }
export function crystalUnitCell(
  input: CellInput | Structure,
  options: BondOptions & { boundary?: boolean } = {},
): Structure {
  const basis = "lengths" in input ? latticeBasis(input.lengths, input.angles) : input.basis
  if (!basis) throw RangeError("Missing lattice")
  const atoms: Atom[] = [],
    images: number[][] = []
  const sites: Site[] =
    "sites" in input
      ? input.sites
      : input.atoms.map((a) => ({
          ...a,
          fractional: a.fractional ?? cartesianToFractional(basis, a.position),
        }))
  count(sites.length, 100000)
  const seen = new Map<string, number>()
  sites.forEach((site, i) => {
    finite(...site.fractional)
    const f = unitFraction(site.fractional)
    const copies: XYZ[] = [f]
    if (options.boundary !== false)
      for (let j = 0; j < 3; j++)
        if (f[j] === 0)
          for (const q of copies.slice()) {
            const p: XYZ = [...q]
            p[j] = 1
            copies.push(p)
          }
    images[i] = copies.map((fractional) => {
      const key = [site.element, ...fractional.map((v) => Math.round(v * 1e8))].join()
      let index = seen.get(key)
      if (index === undefined) {
        index = atoms.length
        seen.set(key, index)
        atoms.push({ ...site, fractional, position: fractionalToCartesian(basis, fractional) })
      }
      return index
    })
  })
  const explicit: Bond[] = []
  if ("bonds" in input && input.bondSource !== "estimated")
    for (const [a, b] of input.bonds)
      for (const i of images[a])
        for (const j of images[b]) {
          const diff = minus(input.atoms[a].position, input.atoms[b].position)
          if (i !== j && norm2(minus(minus(atoms[i].position, atoms[j].position), diff)) < 1e-14)
            explicit.push([i, j])
        }
  return structure(atoms, basis, explicit, options, "name" in input ? input.name : undefined)
}
