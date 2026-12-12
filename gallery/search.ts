import type { LyranimTapeV1 } from "../src/index.js"

// Include the construction and subject as well as the words in the title.
// Use study numbers so a reordering can't silently attach tags to a different tile.
const topics: Record<string, string> = {
  "01": "derivative differential quotient slope limit",
  "02": "Riemann areas quadrature rectangles partition",
  "03": "singularities rational asymptotes discontinuity",
  "04": "intersection elliptic equation roots factorization implicit",
  "05": "rhodonea sinusoid radians",
  "06": "vector field phase portrait RK4 ODE streamlines",
  "07": "electric potential level sets",
  "08": "z squared conformal map grid homotopy",
  "09": "reciprocal inversion pole conformal map homotopy",
  "10": "argument winding domain coloring colour",
  "11": "eta zeta series critical strip complex plane",
  "12": "Ford circles fractions rational",
  "13": "triangle orthocenter circumcenter Euler midpoints feet altitude",
  "14": "inverse reciprocal transformation",
  "15": "Poincare tiling tessellation honeycomb geodesic 5 4",
  "16": "Girard excess sphere lune great circle trigonometry",
  "17": "determinant matrix eigenvectors lattice",
  "18": "BFS traversal layer distance tree",
  "19": "network capacity cut graph",
  "20": "Ramsey party theorem friends strangers graph",
  "21": "3D surface hyperbolic paraboloid",
  "22": "3D toroidal flux magnetic field knot",
  "23": "3D crystal unit cell",
  "24": "equation algebra morph split clone cancellation TransformMatchingTex",
  "25": "3D great circles triangle centroid concurrency occlusion hidden lines",
  "26": "Poincare disk heptagon tiling tessellation honeycomb 7 3 isometry",
  "27": "Fourier series epicycles phasors DFT complex plane",
  "28": "equation algebra morph fraction AST substitution TransformMatchingTex",
  "29": "tikz cd tikzcd commutative diagram chase exact sequence morphism",
  "30": "3D Riemann sphere complex plane north pole",
  "31": "3D RK45 ODE chaos butterfly Dormand Prince",
  "32": "3D Miller indices 110 lattice unit cell crystal plane bonds",
  "33": "AI transformer QKV query key value softmax matrix tensor routing",
  "34": "olympiad inequality Lean tactics CalcChainBoard ProofGoalCard",
  "35": "wave equation superposition interference PDE",
  "36": "path optical morph bezier arc length spline winding",
}

const plain = (value: string) =>
  value.normalize("NFKD").toLowerCase().replace(/\p{M}/gu, "").replace(/π/g, "pi")

export function studyKeywords(tape: LyranimTapeV1) {
  const { number, group } = tape.metadata!
  return plain([number, group, tape.title, topics[String(number)]].join(" ")).replace(
    /[^a-z0-9]+/g,
    " ",
  )
}

export function matches(query: string) {
  const terms = plain(query)
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
  return (keywords: string) =>
    terms.every((t) => (t.length > 2 ? keywords.includes(t) : keywords.split(" ").includes(t)))
}
