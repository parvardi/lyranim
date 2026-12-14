import { test } from "node:test"
import assert from "node:assert/strict"
import * as L from "../dist/index.js"
import { LYRANIM_CAPABILITIES as C } from "../dist/capabilities/index.mjs"

const r = String.raw
const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) <= e, a + " ≠ " + b)
const same = (p, q, e = 1e-9) => near(L.dist(p, q), 0, e)
const fixed = { draggable: false, animate: false }
const coords = (s) => L.compileTikz(s, fixed).coordinates
// Deterministic pseudo-random numbers (mulberry32).
function rng(seed) {
  return () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const random = rng(20261214)
function triangle(box = [220, 140, 740, 400]) {
  for (;;) {
    const p = Array.from({ length: 3 }, () => [
      box[0] + random() * (box[2] - box[0]),
      box[1] + random() * (box[3] - box[1]),
    ])
    const area = Math.abs(L.cross(L.sub(p[1], p[0]), L.sub(p[2], p[0]))) / 2
    const sides = [L.dist(p[0], p[1]), L.dist(p[1], p[2]), L.dist(p[2], p[0])]
    // Well-shaped: every angle at least ~15°.
    if (area > 0.13 * Math.max(...sides) ** 2 && Math.min(...sides) > 90) return p
  }
}

test("TikZ 3D • tdplot_main_coords uses tikz-3dplot's display rotation", () => {
  for (const [t, f] of [
    [70, 110],
    [60, 120],
    [0, 0],
    [90, 0],
    [35, -40],
  ]) {
    const c = coords(
      r`\tdplotsetmaincoords{${t}}{${f}}\begin{tikzpicture}[tdplot_main_coords]` +
        r`\coordinate (X) at (1,0,0); \coordinate (Y) at (0,1,0); \coordinate (Z) at (0,0,1); \coordinate (P) at (1,-2,0.5);` +
        r`\end{tikzpicture}`,
    )
    const [th, ph] = [(t * Math.PI) / 180, (f * Math.PI) / 180]
    same(c.X, [Math.cos(ph), -Math.cos(th) * Math.sin(ph)])
    same(c.Y, [Math.sin(ph), Math.cos(th) * Math.cos(ph)])
    same(c.Z, [0, Math.sin(th)])
    same(c.P, L.add(L.sub(c.X, L.scale(c.Y, 2)), L.scale(c.Z, 0.5)))
  }
})

test("TikZ 3D • default z vector, scaled frames and θ = 90° side views", () => {
  same(coords(r`\coordinate (P) at (1,2,3);`).P, [1 - 3 * 0.385, 2 - 3 * 0.385])
  const c = coords(
    r`\tdplotsetmaincoords{90}{0}\begin{tikzpicture}[tdplot_main_coords,scale=2]` +
      r`\coordinate (P) at (1,5,1); \path (P) ++(0,0,1) coordinate (Q);\end{tikzpicture}`,
  )
  // The xy plane collapses to a line, but named points and relative moves still work.
  same(c.P, [2, 2])
  same(c.Q, [2, 4])
})

test("TikZ 3D • a circle in the tdplot xy plane is the projected ellipse", () => {
  const src = r`\tdplotsetmaincoords{70}{110}\begin{tikzpicture}[tdplot_main_coords]\draw (0,0,0) circle (1);\coordinate (X) at (1,0,0);\coordinate (Y) at (0,1,0);\end{tikzpicture}`
  const { items, origin, scale, coordinates: c } = L.compileTikz(src, fixed)
  const ring = items.find((x) => x.kind === "path")
  for (const p of ring.points) {
    const q = [(p[0] - origin[0]) / scale, (origin[1] - p[1]) / scale]
    // Solve q = u X + v Y. A point of the unit circle has u² + v² = 1.
    const d = L.cross(c.X, c.Y)
    near((L.cross(q, c.Y) / d) ** 2 + (L.cross(c.X, q) / d) ** 2, 1, 1e-9)
  }
})

test("TikZ 3D • rotated frame is the main rotation times the z-y-z Euler matrix", () => {
  const c = coords(
    r`\tdplotsetmaincoords{70}{110}\begin{tikzpicture}\coordinate (M) at (2,1);\tdplotsetrotatedcoords{0}{90}{0}\tdplotsetrotatedcoordsorigin{(M)}` +
      r`\coordinate[tdplot_rotated_coords] (R) at (0,0,0);` +
      r`\begin{scope}[tdplot_rotated_coords]\coordinate (Rz) at (0,0,1);\coordinate (Rx) at (1,0,0);\end{scope}` +
      r`\begin{scope}[tdplot_main_coords]\coordinate (Mx) at (1,0,0);\coordinate (Mz) at (0,0,1);\end{scope}\end{tikzpicture}`,
  )
  // β = 90° about y maps z to x and x to −z.
  same(L.sub(c.Rz, c.M), c.Mx)
  same(L.sub(c.Rx, c.M), L.scale(c.Mz, -1))
  assert.throws(
    () => coords(r`\draw[tdplot_main_coords] (0,0,0) -- (1,0,0);`),
    /tdplotsetmaincoords/,
  )
})

test("TikZ calc • nested barycentric, projection and rotation chains", () => {
  const c = coords(
    r`\coordinate (A) at (0,0); \coordinate (B) at (4,0); \coordinate (C) at (1,3);` +
      r`\coordinate (G) at (barycentric cs:A=1,B=1,C=1);` +
      r`\coordinate (W) at (barycentric cs:A=4,B=1,C=-1);` +
      r`\coordinate (P) at ($($(A)!.5!(B)$)!1/3!(C)$);` +
      r`\coordinate (R) at ($(A)!1!60:(B)$);` +
      r`\coordinate (F) at ($(A)!(C)!(B)$);` +
      r`\coordinate (Q) at ($($(A)!.5!(B)$)!(C)!90:(B)$);` +
      r`\coordinate (S) at ($(B)!.25!-90:($(C)!(A)!(B)$)$);`,
  )
  same(c.G, L.centroid([0, 0], [4, 0], [1, 3]))
  same(c.W, [(0 * 4 + 4 * 1 - 1 * 1) / 4, (0 + 0 - 3) / 4])
  same(c.P, L.mix([2, 0], [1, 3], 1 / 3))
  same(c.R, L.rotate([4, 0], Math.PI / 3))
  same(c.F, [1, 0])
  // The projection of C on the line through the midpoint at 90°.
  same(c.Q, [2, 3])
  const foot = L.perpendicularFoot([0, 0], L.Line([1, 3], [4, 0]))
  same(c.S, L.add([4, 0], L.rotate(L.scale(L.sub(foot, [4, 0]), 0.25), -Math.PI / 2)))
})

test("TikZ intersections • line-line, line-circle and circle-circle", () => {
  const c = coords(
    r`\coordinate (A) at (0,0); \coordinate (B) at (4,4); \coordinate (C) at (0,4); \coordinate (D) at (4,0);` +
      r`\coordinate (X) at (intersection of A--B and C--D);` +
      r`\coordinate (Y) at (intersection cs:first line={(A)--(C)},second line={(C)--(D)});` +
      r`\path[name path=k] (0,0) circle (2); \path[name path=l] (-3,1) -- (3,1); \path[name path=m] (2,0) circle (2);` +
      r`\path[name intersections={of=l and k,sort by=l,by={L1,L2}}];` +
      r`\path[name intersections={of=k and m,by={K1,K2}}];`,
  )
  same(c.X, [2, 2])
  assert.throws(
    () =>
      coords(
        r`\coordinate (A) at (0,0); \coordinate (B) at (1,0); \coordinate (C) at (0,1); \coordinate (D) at (1,1); \coordinate (X) at (intersection of A--B and C--D);`,
      ),
    /Parallel/,
  )
  same(c.Y, [0, 4])
  same(c.L1, [-Math.sqrt(3), 1])
  same(c.L2, [Math.sqrt(3), 1])
  for (const p of [c.K1, c.K2]) {
    near(L.dist(p, [0, 0]), 2, 1e-12)
    near(L.dist(p, [2, 0]), 2, 1e-12)
  }
})

test("TikZ decorations • over and under braces with raise and mirror", () => {
  const cfg = { ...fixed, origin: [100, 300], scale: 100 }
  const over = L.compileTikz(
    r`\draw[decorate,decoration={brace,amplitude=6pt}] (0,0) -- (2,0);`,
    cfg,
  ).items[0]
  const under = L.compileTikz(
    r`\draw[decorate,decoration={brace,mirror,amplitude=6pt,raise=4pt}] (0,0) -- (2,0) node[midway,below=8pt] {$n$};`,
    cfg,
  ).items
  const ys = (g) => g.points.map((p) => p[1])
  assert.ok(Math.max(...ys(over)) <= 300 + 1e-9 && Math.min(...ys(over)) < 290)
  const brace = under.find((x) => x.kind === "path")
  const raise = (4 / 72.27) * 96
  near(Math.min(...ys(brace)), 300 + raise, 1e-6)
  assert.ok(Math.max(...ys(brace)) > 310)
  assert.deepEqual(under.find((x) => x.kind === "tex").normal, [0, 1])
})

test("TikZ quotes • edge labels sit on the left, swap and placement keys", () => {
  const cfg = { ...fixed, origin: [100, 300], scale: 100 }
  const labels = L.compileTikz(
    r`\draw (0,0) to["$a$"] (2,0) to["$b$" swap] (2,2) to["$c$" ', near start] (0,2); \draw (0,0) edge["$d$" pos=.25] (0,2);`,
    cfg,
  ).items.filter((x) => x.kind === "tex")
  const by = Object.fromEntries(labels.map((x) => [x.value, x]))
  assert.deepEqual(by.a.normal, [0, -1])
  assert.deepEqual(by.b.normal, [1, 0])
  // Travelling left, swap puts the label on the right of travel: above.
  assert.deepEqual(by.c.normal, [0, -1])
  same(by.c.at, [250, 100])
  assert.deepEqual(by.d.normal, [-1, 0])
  same(by.d.at, [100, 250])
})

test("Olympiad • Euler line, nine-point circle, symmedian point and incentre", () => {
  for (let k = 0; k < 200; k++) {
    const [A, B, C] = triangle()
    const T = L.olympiadTriangle(A, B, C)
    // G divides OH in 1:2. N is the midpoint of OH.
    same(T.G, L.mix(T.O, T.H, 1 / 3), 1e-7)
    same(T.N, L.mix(T.O, T.H, 0.5), 1e-7)
    const nine = [
      L.midpoint(A, B),
      L.midpoint(B, C),
      L.midpoint(C, A),
      ...T.feet,
      ...[A, B, C].map((v) => L.midpoint(v, T.H)),
    ]
    for (const p of nine)
      near(L.power(p, T.ninePointCircle) / T.ninePointCircle.radius ** 2, 0, 1e-9)
    // Symmedian point: distances to the sides are proportional to the sides.
    const ratio = [
      [B, C],
      [C, A],
      [A, B],
    ].map(([p, q]) => L.dist(T.K, L.perpendicularFoot(T.K, L.Line(p, q))) / L.dist(p, q))
    near(ratio[0], ratio[1], 1e-9)
    near(ratio[1], ratio[2], 1e-9)
    // Incentre: equal distances to the three sides.
    for (const [p, q] of [
      [B, C],
      [C, A],
      [A, B],
    ])
      near(L.dist(T.I, L.perpendicularFoot(T.I, L.Line(p, q))), T.incircle.radius, 1e-7)
  }
})

test("Olympiad • radical centre and inversion of points, circles and lines", () => {
  const k = L.Circle([1, 2], 3)
  const p = L.Circle([0, 0], 2),
    q = L.Circle([5, 1], 3)
  const X = L.radicalCenter(k, p, q)
  near(L.power(X, k), L.power(X, p), 1e-9)
  near(L.power(X, p), L.power(X, q), 1e-9)
  assert.throws(() =>
    L.radicalCenter(L.Circle([0, 0], 1), L.Circle([1, 0], 2), L.Circle([3, 0], 1)),
  )
  for (const z of [
    [4, 5],
    [1, 2.5],
    [-3, 0.1],
  ])
    same(L.circleInversion(L.circleInversion(z, k), k), z, 1e-12)
  same(L.circleInversion([4, 2], k), [4, 2])
  // A line missing the centre becomes a circle through the centre.
  const line = L.Line([-5, 6], [7, 4])
  const image = L.circleInversion(line, k)
  assert.equal(image.kind, "circle")
  near(L.power(k.center, image), 0, 1e-9)
  for (let t = -3; t <= 3; t += 0.5)
    near(L.power(L.invertPoint(L.mix(line.a, line.b, t), k), image), 0, 1e-9)
  // A line through the centre is fixed and a circle through the centre becomes a line.
  assert.equal(L.circleInversion(L.Line([1, 2], [3, 3]), k).kind, "line")
  assert.equal(L.circleInversion(L.Circle([2, 2], 1), k).kind, "line")
})

test("Olympiad • cyclic drags stay concyclic, ordered and oriented", () => {
  const ring = L.Circle([480, 270], 180)
  let poly = L.cyclicPolygon(ring, [0.2, 1.4, 2.9, 4.1, 5.3])
  const area = (v) => v.reduce((s, p, i) => s + L.cross(p, v[(i + 1) % v.length]), 0)
  const sign = Math.sign(area(poly))
  for (let k = 0; k < 600; k++) {
    const i = Math.floor(random() * poly.length)
    poly = L.dragVertex(poly, i, [random() * 960, random() * 540], "cyclic", ring)
    for (const v of poly) near(L.power(v, ring) / ring.radius ** 2, 0, 1e-12)
    assert.equal(Math.sign(area(poly)), sign)
    // Strictly increasing angles around the centre: no vertex passes another.
    const turns = poly.map((v, j) => {
      const a = L.angle(L.sub(v, ring.center)),
        b = L.angle(L.sub(poly[(j + 1) % poly.length], ring.center))
      return L.mod(sign * (b - a), L.TAU)
    })
    near(
      turns.reduce((s, t) => s + t, 0),
      L.TAU,
      1e-9,
    )
    for (const t of turns) assert.ok(t > 0.019)
  }
  // A triangle dragged without a circle moves along its own circumcircle.
  const tri = [
    [300, 300],
    [600, 320],
    [420, 120],
  ]
  const k = L.circumcircle(...tri)
  const moved = L.dragVertex(tri, 2, [100, 100], "cyclic")
  near(L.power(moved[2], k) / k.radius ** 2, 0, 1e-12)
})

test("Olympiad • convex drags reject degeneracy and reflex corners", () => {
  const square = [
    [0, 0],
    [10, 0],
    [10, 10],
    [0, 10],
  ]
  assert.deepEqual(L.dragVertex(square, 2, [12, 12]), [
    [0, 0],
    [10, 0],
    [12, 12],
    [0, 10],
  ])
  assert.deepEqual(L.dragVertex(square, 2, [5, 5]), square)
  assert.deepEqual(L.dragVertex(square, 2, [5, 0]), square)
  assert.deepEqual(L.dragVertex(square.slice(0, 3), 2, [20, 0]), square.slice(0, 3))
  assert.throws(() =>
    L.dragVertex(
      [
        [0, 0],
        [1, 1],
        [2, 2],
      ],
      0,
      [0, 1],
    ),
  )
})

test("Olympiad • labels for every centre never overlap each other, markers or ink", () => {
  let checked = 0
  for (let k = 0; k < 700; k++) {
    const [A, B, C] = triangle()
    const T = L.olympiadTriangle(A, B, C)
    const points = { A, B, C, H: T.H, O: T.O, G: T.G, I: T.I, N: T.N, K: T.K }
    // Keep configurations whose centres are distinct and inside the frame.
    const values = Object.values(points)
    if (values.some((p) => p[0] < 40 || p[0] > 920 || p[1] < 40 || p[1] > 500)) continue
    if (values.some((p, i) => values.some((q, j) => j > i && L.dist(p, q) < 24))) continue
    const ink = [
      ...L.barriers([A, B, C], 2.4, true),
      ...L.barriers(L.arc(T.circumcircle.center, T.circumcircle.radius), 2.4, true),
    ]
    const boxes = L.olympiadLabels(points, ink)
    const markers = values.map((p) => ({ a: p, b: p, radius: 6 }))
    const { overlaps, clipped } = L.collisions(Object.values(boxes), [...ink, ...markers])
    assert.deepEqual([overlaps, clipped], [[], []], JSON.stringify(points))
    checked++
  }
  assert.ok(checked >= 40, "Too few admissible configurations: " + checked)
})

test("Olympiad • helpers are registered in the capability manifest", () => {
  const entry = C.geometryModes.find((e) => e.id === "euclidean:olympiad")
  for (const k of ["incenter", "orthocenter", "ninePointCircle", "radicalAxis"])
    assert.ok(
      C.geometryModes.some((e) => e.exports.includes(k)),
      k,
    )
  for (const k of [
    "symmedianPoint",
    "circleInversion",
    "cyclicPolygon",
    "dragVertex",
    "olympiadLabels",
    "olympiadTriangle",
  ])
    assert.ok(entry.exports.includes(k), k)
  const tool = C.mcpToolSchemas.find((t) => t.name === "lyranim_olympiad_triangle")
  assert.equal(tool.export, "olympiadTriangle")
})

test("Manuscript • problem, solution and tcolorbox context around figures", () => {
  const doc = r`\documentclass{article}
\usepackage{tcolorbox,tikz,tikz-3dplot}
\tcbuselibrary{theorems}
\newtcbtheorem[number within=section]{olymp}{Olympiad Problem}{colback=white}{op}
\newtcolorbox{hint}[1]{title=#1}
\newtheorem{problem}{Problem}
\begin{document}
\begin{problem}[IMO 2023/2]\label{prob:imo2}
Let $ABC$ be acute.
\begin{center}
\begin{tikzpicture}\draw (0,0)--(1,1);\end{tikzpicture}
\end{center}
\end{problem}
\begin{tcolorbox}[colback=white,title={Solution of \ref{prob:imo2}},label=sol:imo2]
Upper.
\tcblower
\begin{tikzpicture}\draw (0,0) circle (1);\end{tikzpicture}
\end{tcolorbox}
\begin{olymp}{Nine points}{nine}
\begin{tikzpicture}\draw (0,0)--(2,0);\end{tikzpicture}
\end{olymp}
\begin{hint}{Use inversion}
\tdplotsetmaincoords{70}{110}
\begin{tikzpicture}[tdplot_main_coords]\draw (0,0,0)--(0,0,2);\end{tikzpicture}
\end{hint}
\begin{problem}
\begin{tikzpicture}\draw (0,0)--(3,0);\end{tikzpicture}
\end{problem}
\begin{tikzpicture}\draw (0,0)--(4,0);\end{tikzpicture}
\end{document}`
  const { figures, diagnostics } = L.extractFigures(doc)
  assert.deepEqual(diagnostics, [])
  assert.deepEqual(
    figures.map((f) => f.title),
    [
      "Problem: IMO 2023/2",
      "Solution of \\ref{prob:imo2}",
      "Olympiad Problem: Nine points",
      "Hint: Use inversion",
      "Problem 2",
      "Figure 6",
    ],
  )
  assert.deepEqual(figures[0].context, {
    environment: "problem",
    display: "Problem",
    index: 1,
    title: "IMO 2023/2",
    label: "prob:imo2",
    lines: { start: 8, end: 13 },
  })
  assert.equal(figures[1].context.part, "lower")
  assert.equal(figures[1].context.label, "sol:imo2")
  assert.equal(figures[2].context.label, "op:nine")
  assert.equal(figures[4].context.index, 2)
  assert.equal(figures[5].context, undefined)
  // The camera set in the body is carried into the figure and compiles in 3D.
  assert.match(figures[3].source, /\\tdplotsetmaincoords\{70\}\{110\}/)
  const tape = L.fromTikz(figures[3].source, { animate: false })
  const seg = tape.blocks[0].items.find((x) => x.kind === "path").points
  // The z axis is vertical on the page.
  near(seg[0][0], seg.at(-1)[0], 1e-9)
  for (const f of figures) assert.ok(L.fromTikz(f.source).blocks[0].items.length, f.id)
})

test("Manuscript • context and camera scans stay linear on adversarial input", () => {
  const pictures =
    "\\tdplotsetmaincoords{70}{110}\\begin{tikzpicture}\\draw (0,0)--(1,0);\\end{tikzpicture}\n"
  const doc =
    "\\begin{document}\n" +
    "\\begin{problem}[".repeat(60000) +
    "\\tdplotsetmaincoords{1}{2}\\label{x}\\tcblower".repeat(20000) +
    pictures.repeat(400) +
    "\\end{document}"
  const t = performance.now()
  const { figures } = L.extractFigures(doc)
  const ms = performance.now() - t
  assert.equal(figures.length, 400)
  assert.equal(figures.at(-1).context.environment, "problem")
  assert.equal(figures.at(-1).context.index, 60000)
  assert.ok(figures.at(-1).source.includes("\\tdplotsetmaincoords{70}{110}"))
  assert.ok(ms < 30000, "extractFigures took " + ms + " ms")
})
