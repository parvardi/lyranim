import {
  type XY,
  type XYZ,
  type Bounds,
  type Color,
  type Item,
  type Path,
  type Slider,
  type LyranimTapeV1,
  type Timing,
  path,
  ring,
  dotAt,
  tex,
  text,
  label,
  model,
  connect,
  TAU,
  cis,
  add,
  sub,
  scale,
  unit,
  dist,
  mix,
  arc,
  seq,
  samples,
  hexMix,
  plot,
  implicit,
  polar,
  polarAxes,
  vectorField,
  streamplot,
  contours,
  phaseColor,
  square,
  fordCircles,
  invertCircle,
  invertPoint,
  Circle,
  diskGeodesic,
  hyperbolicTessellation,
  reciprocal,
  ThreeDStage,
  type SphericalTriangle,
  ramsey,
  bfs,
  layeredDAG,
  tree,
  networkFlow,
  matrix,
  criticalStrip,
  ValueTracker,
  alwaysRedraw,
  scene,
  cubicPerovskite,
  hobbySpline,
  flattenCubics,
  CalcChainBoard,
  ProofGoalCard,
  compileTikz,
  pdeField,
  round,
} from "../index.js"
export const showcase: LyranimTapeV1[] = []
const duration = 10
const timing: Timing = { start: 0.15, duration: 9.65, ease: [0, 0.04, 0.96, 1] }
const draw = (start = 0.25, duration = 4): Pick<Path, "effects"> => ({
  effects: [{ kind: "create", start, duration, ease: "smooth" }],
})
const write = (start = 0.4, duration = 0.7): Pick<Path, "effects"> => ({
  effects: [{ kind: "write", start, duration, ease: "rushFrom" }],
})
// Enter a short label as one unit, including signs, digits and denominators.
const appear = (start: number) => ({ ...write(start, 0.32), reveal: "scale" as const })
const pen = (points: XY[], color: Color = "cyan", width = 3.2, opts: Partial<Path> = {}) =>
  path(points, { color, width, ...opts })
const pin = (p: XY, color: Color = "amber", radius = 5.5) => dotAt(p, { color, radius, glow: true })
const walk = (points: XY[], color: Color = "amber", trail = false, start = 0.4, duration = 9.2) =>
  model(
    {
      type: "walk",
      center: [0, 0],
      scale: 5.3,
      timing: { start, duration, ease: "linear" },
      points,
      trail,
      rim: (color === "ink" && trail) || undefined,
      color,
    },
    draw(start, 0.25),
  )
const control = (name: string, min = 0, max = 1, step = 0.01, label?: string): Slider => ({
  name,
  min,
  max,
  value: min,
  step,
  label,
})
const mono = (value: string, x: number, y: number, color: Color = "muted", size = 13) =>
  text(value, [x, y], { family: "mono", color, size, tracking: 1.5, align: "left", weight: 500 })
function plate(group: string, title: string, items: Item[], sliders: Slider[] = [], warm = false) {
  const n = showcase.length + 1,
    number = String(n).padStart(2, "0")
  const header: Item[] = [
    mono(number, 42, 45, "cyan", 16),
    pen(
      [
        [81, 33],
        [81, 57],
      ],
      "major",
      1.5,
    ),
    text(title, [102, 44], { family: "serif", size: 32, align: "left" }),
    text(group.toUpperCase(), [915, 46], {
      family: "mono",
      size: 13,
      color: "muted",
      tracking: 2,
      align: "right",
    }),
  ]
  const blocks = [{ id: "plate-" + number, start: 0, height: 540, items: [...header, ...items] }]
  const tape: LyranimTapeV1 = {
    version: 1,
    title,
    duration,
    sliders,
    blocks,
    theme: warm ? "warm-monograph" : "obsidian-cinema",
    metadata: { group, number },
  }
  showcase.push(tape)
}
function note(
  formula: string,
  lines: string[],
  key: string,
  detail: string,
  size = 31,
  color: Color = "cyan",
): Item[] {
  return [
    tex(formula, [742, 180], { color, size, ...write(0.05, 0.91) }),
    ...lines.map((v, i) =>
      text(v, [590, 277 + i * 30], {
        family: "serif",
        size: 22,
        align: "left",
        ...write(0.21 + i * 0.16, 0.44),
      }),
    ),
    pen(
      [
        [590, 390],
        [905, 390],
      ],
      "major",
      1.2,
    ),
    { ...mono(key.toUpperCase(), 590, 419, "amber", 13), ...write(3.05, 0.58) },
    tex(detail, [590, 472], { size: 24, align: "left", ...write(3.32, 0.63) }),
  ]
}
const map =
  (c: XY, s: number, sy = s) =>
  ([x, y]: XY): XY => [c[0] + s * x, c[1] - sy * y]
function axes(c: XY, s: number, bounds: Bounds, step = 0.5) {
  const [l, r, b, t] = bounds,
    f = map(c, s),
    out: Item[] = []
  for (let i = Math.ceil(l / step); i <= r / step; i++)
    out.push(
      pen(
        [f([i * step, b]), f([i * step, t])],
        !i ? "muted" : i % 2 ? "minor" : "major",
        !i ? 1.6 : 1,
      ),
    )
  for (let i = Math.ceil(b / step); i <= t / step; i++)
    out.push(
      pen(
        [f([l, i * step]), f([r, i * step])],
        !i ? "muted" : i % 2 ? "minor" : "major",
        !i ? 1.6 : 1,
      ),
    )
  return out
}
{
  const c: XY = [280, 412],
    s = 102,
    f = map(c, s),
    fn = (x: number) => 0.65 * x * x
  const h = new ValueTracker(2.3, "h")
  const dynamic = scene("Secant", function* () {
    yield alwaysRedraw(
      h,
      0.012,
      (k) => {
        const x = -0.64,
          y = x + k,
          p = f([x, fn(x)]),
          q = f([y, fn(y)]),
          slope = 0.65 * (x + y)
        const l = -1.91,
          r = 1.81
        return [
          pen([f([l, fn(x) + (l - x) * slope]), f([r, fn(x) + (r - x) * slope])], "amber", 2.7),
          pen([p, [q[0], p[1]], q], "emerald", 2, { dash: "6 6" }),
          dotAt(p, { color: "coral", radius: 9 }),
          pin(q, "amber", 4.25),
        ]
      },
      { duration: 9, steps: 48 },
    )
  })
  // Keep the secant inside the visible window as its slope turns negative.
  const track = dynamic.blocks[0].items[0]
  if (track.kind === "redraw")
    for (const frame of track.frames) {
      const line = frame[0] as Path,
        [a, b] = line.points
      if (b[1] > 493) line.points[1] = mix(a, b, (493 - a[1]) / (b[1] - a[1]))
    }
  plate(
    "Calculus",
    "From secant to tangent",
    [
      ...axes(c, s, [-2.2, 2.2, -0.8, 3.08]),
      pen(plot(fn, [-2.1, 2.1])[0].map(f), "cyan", 3.8),
      track,
      ...note(
        "f'(x)=\\lim_{h\\to 0}\\frac{f(x+h)-f(x)}{h}",
        [
          "Slide one point toward the other.",
          "The secant approaches the tangent",
          "at the fixed coral point.",
        ],
        "Parabola",
        "",
        24,
      ).slice(0, -1),
      tex("f(x)=0.65x^2", [590, 454], { align: "left", size: 22, ...write(3.32, 0.5) }),
      tex("f'(-0.64)=-0.832", [590, 492], { align: "left", size: 22, ...write(6.2, 0.62) }),
    ],
    [control("h", 0.012, 2.3, 0.001, "Point separation")],
  )
}
{
  const c: XY = [282, 454],
    f = map(c, 108, 305),
    domain: XY = [-2, 2],
    bell = (x: number) => Math.exp(-x * x)
  plate(
    "Calculus",
    "A sum becomes an integral",
    [
      pen(
        [
          [48, 454],
          [515, 454],
        ],
        "muted",
        1.8,
      ),
      model({
        type: "sums",
        center: c,
        scale: 108,
        stretch: 305 / 108,
        curve: "bell",
        readout: [282, 107],
        domain,
        method: "midpoint",
        timing,
        slider: "N",
        range: [3, 48],
      }),
      pen(plot(bell, domain, { tolerance: 0.0006 })[0].map(f), "amber", 3.4),
      ...[-2, -1, 0, 1, 2].map((x) =>
        tex(String(x), [282 + x * 108, 480], { size: 17, color: "muted" }),
      ),
      ...note(
        "\\int_{-2}^{2} e^{-x^2}\\,dx",
        [
          "Each rectangle samples the",
          "curve at its midpoint. Narrower",
          "slices capture more detail.",
        ],
        "Midpoint rule",
        "\\Delta x=4/N",
        36,
        "amber",
      ),
    ],
    [control("N", 3, 48, 1, "Rectangles")],
  )
}
{
  const c: XY = [279, 291],
    f = map(c, 86),
    bounds: Bounds = [-2.7, 2.7, -2.25, 2.25],
    branches = plot((x) => 1 / (x * x - 1), [-2.7, 2.7], { bounds, tolerance: 0.0008 })
  plate("Real analysis", "Two poles, three branches", [
    ...axes(c, 86, bounds),
    ...[-1, 1].flatMap((x) => [
      pen([f([x, -2.25]), f([x, 2.25])], "coral", 2, { dash: "7 7" }),
      tex("x=" + x, [f([x, 0])[0], 507], { color: "coral", size: 22 }),
    ]),
    ...branches.flatMap((p, i) => [
      pen(p.map(f), "cyan", 3.6, { ...draw(0.05 + i * 0.22, 3.1) }),
      walk(p.map(f), "amber", false, 3.4 + i * 0.31, 5.75),
    ]),
    ...note(
      "f(x)=\\frac{1}{x^2-1}",
      ["The denominator vanishes", "twice. Neither vertical line", "belongs to the graph."],
      "Excluded points",
      "x\\in\\{-1,1\\}",
    ),
  ])
}
{
  const c: XY = [233, 291],
    f = map(c, 92),
    bounds: Bounds = [-1.8, 3, -2.12, 2.12]
  const curves = implicit((x, y) => y * y - x ** 3 + x - 1, bounds, 84, 0, "cubic")
  plate(
    "Algebraic curves",
    "A line meets a cubic",
    [
      ...axes(c, 92, bounds),
      ...curves.map((p) => pen(p.map(f), "cyan", 3.5)),
      pen([f([-1.8, 1]), f([3, 1])], "coral", 2.5, {
        effects: [{ kind: "create", start: 0.6, duration: 5.76, ease: "linear" }],
      }),
      ...[-1, 0, 1].flatMap((x) => {
        const hit = 0.6 + (x + 1.8) * 1.2
        return [
          dotAt(f([x, 1]), { color: "amber", radius: 6, glow: true, ...draw(hit, 0.38) }),
          tex(String(x), [f([x, 0])[0], 506], { size: 20, color: "amber", ...appear(hit) }),
        ]
      }),
      ...note(
        "y^2=x^3-x+1",
        ["Set the height to one.", "The cubic factors, revealing", "all three intersections."],
        "Horizontal slice",
        "",
        30,
      ).slice(0, -1),
      tex("1=x^3-x+1", [590, 454], { align: "left", size: 22, ...write(3.45, 0.53) }),
      tex("x(x-1)(x+1)=0", [590, 493], { align: "left", size: 23, ...write(6.21, 0.69) }),
    ],
    [],
    true,
  )
}
{
  const c: XY = [277, 292],
    f = map(c, 190),
    r = polarAxes(1, 4, 12)
  const points = polar((t) => Math.cos(5 * t), [0, Math.PI], { tolerance: 0.00065 })[0].map(f)
  plate("Polar coordinates", "The five-petal rose", [
    ...r.rings.map((p) => pen(p.map(f), "major", 1.3)),
    ...r.spokes.map((x) => pen([c, f(x.end)], "major", 1)),
    pen(points, "violet", 1.8, { fill: "violet", fillOpacity: 0.09 }),
    walk(points, "amber", true),
    ...[0, 2, 4, 6, 8, 10].map((i) =>
      tex(r.spokes[i].tex, map(c, 220)(r.spokes[i].end), { color: "muted", size: 17 }),
    ),
    ...note(
      "r=\\cos(5\\theta)",
      [
        "A negative radius puts the",
        "tip on the opposite ray. Half",
        "a turn traces the whole rose.",
      ],
      "One traversal",
      "0\\leq\\theta\\leq\\pi",
      32,
      "violet",
    ),
  ])
}
{
  const c: XY = [274, 300],
    f = map(c, 81),
    bounds: Bounds = [-2.8, 2.8, -2.45, 2.45]
  const field = ([x, y]: XY): XY => [y - 0.13 * x, -x - 0.13 * y]
  const runs = streamplot(
    field,
    [
      [2.3, 0],
      [-2.3, 0],
      [0, 2.3],
      [0, -2.3],
    ],
    bounds,
    230,
    0.046,
  )
  plate("Dynamical systems", "Spiralling to equilibrium", [
    ...vectorField(field, bounds, 13, 11).map((v) =>
      pen(
        [f(v.a), f(v.b)],
        {
          dark: v.color as `#${string}`,
          light: hexMix("#003B59", "#733700", Math.tanh(v.speed)) as `#${string}`,
        },
        1.5,
        { arrow: true, opacity: 0.64 },
      ),
    ),
    ...runs.flatMap((r, i) => [
      pen(r.map(f), i % 2 ? "cyan" : "amber", 1.5, { opacity: 0.34 }),
      walk(r.map(f), i % 2 ? "cyan" : "amber", true),
    ]),
    pin(c, "coral", 4),
    ...note(
      "\\dot{\\mathbf x}=\\begin{bmatrix}-0.13&1\\\\-1&-0.13\\end{bmatrix}\\mathbf x",
      ["Rotation carries each path", "clockwise. Weak damping", "pulls it toward the origin."],
      "Eigenvalues",
      "\\lambda=-0.13\\pm i",
      23,
    ),
  ])
}
{
  const c: XY = [280, 300],
    f = map(c, 96),
    bounds: Bounds = [-2.4, 2.4, -2.05, 2.05]
  const potential = (x: number, y: number) =>
    Math.exp(-((x + 0.9) ** 2 + (y - 0.6) ** 2)) -
    0.9 * Math.exp(-((x - 0.85) ** 2 + (y + 0.58) ** 2))
  const colors = (v: number) => hexMix("#101d37", v > 0 ? "#ac5726" : "#16669d", Math.abs(v))
  const rows = samples(40, (y) =>
    samples(48, (x) => colors(potential(x * 4.8 - 2.4, 2.05 - y * 4.1))),
  )
  plate("Scalar fields", "Contours of a dipole", [
    { kind: "field", at: f([-2.4, 2.05]), width: 460.8, height: 393.6, rows },
    ...contours(
      potential,
      bounds,
      [-0.75, -0.55, -0.35, -0.15, 0, 0.15, 0.35, 0.55, 0.75],
      104,
    ).flatMap(({ level, curves }, i) =>
      curves.map((p) =>
        pen(
          p.map(f),
          // These lines always sit on the same dark field, including in print.
          level > 0 ? "#FFCA73" : level < 0 ? "#54DEFA" : "#F3F6FC",
          level ? 1.7 : 2.7,
          {
            effects: [
              { kind: "create", start: 0.025 + i * 0.56, duration: 3.72, ease: [0, 0.34, 0.9, 1] },
            ],
          },
        ),
      ),
    ),
    ...note(
      "V=e^{-r_+^2}-0.9e^{-r_-^2}",
      [
        "Each contour holds one value.",
        "The white curve separates",
        "positive and negative regions.",
      ],
      "Gaussian sources",
      "",
      25,
    ).slice(0, -1),
    tex("\\mathbf c_+=(-0.9,\\,0.6)", [590, 457], { align: "left", size: 21, ...write(3.5, 0.52) }),
    tex("\\mathbf c_-=(0.85,\\,-0.58)", [590, 492], {
      align: "left",
      size: 21,
      ...write(3.75, 0.52),
    }),
  ])
}
for (const inverse of [false, true]) {
  const c: XY = [275, 299],
    s = 110
  plate(
    "Complex analysis",
    inverse ? "Turning the plane inside out" : "Squaring the complex plane",
    [
      pen(
        [
          [-2, -1.85],
          [2, -1.85],
          [2, 1.85],
          [-2, 1.85],
        ].map((q) => map(c, s)(q as XY)),
        "major",
        1.2,
        { closed: true },
      ),
      model({
        type: "conformal",
        map: inverse ? "reciprocal" : "square",
        center: c,
        scale: s,
        domain: [-1.75, 1.75, -1.75, 1.75],
        output: [-2, 2, -1.85, 1.85],
        divisions: 16,
        timing,
        slider: "alpha",
      }),
      ring(c, s, { color: "paper", width: 4.5, dash: "7 7" }),
      ring(c, s, { color: "ink", width: 2.1, dash: "7 7" }),
      pen(
        [
          [661, 105],
          [708, 105],
        ],
        "ink",
        2.1,
        { dash: "7 7" },
      ),
      inverse ? ring(c, 6, { width: 2.4, color: "coral", fill: "paper" }) : pin(c, "coral", 4.7),
      ...(inverse
        ? [
            [0.4375, 0.4375],
            [-1.3125, 0.875],
          ]
        : [
            [0.875, 0.4375],
            [-0.875, -0.4375],
          ]
      ).map((value, i) => {
        const z = value as XY,
          image = inverse ? reciprocal(z) : square(z)
        return model({
          type: "walk",
          center: c,
          scale: i ? 6.5 : 10.5,
          rim: true,
          timing,
          slider: "alpha",
          color: i ? "violet" : "emerald",
          points: [z, image].map(map(c, s)),
        })
      }),
      ...note(
        inverse ? "f(z)=\\frac{1}{z},\\ z\\ne0" : "f(z)=z^2",
        inverse
          ? [
              "The big dot ends outside, the",
              "small one inside. The unit",
              "circle maps back to itself.",
            ]
          : [
              "The radius is squared and the",
              "angle doubles. The opposite",
              "dots land in the same place.",
            ],
        "Continuous deformation",
        "(1-\\alpha)z+\\alpha f(z)",
        37,
      ),
      tex("|z|=1", [766, 105], { size: 21 }),
    ],
    [control("alpha", 0, 1, 0.005, "Deformation")],
  )
}
{
  const c: XY = [277, 299],
    s = 104,
    f = map(c, s)
  const field = (z: XY) => sub(square(z), [1, 0])
  const rows = samples(72, (y) =>
    samples(80, (x) => phaseColor(field([4 * x - 2, 1.875 - 3.75 * y]))),
  )
  const p = arc([1, 0], 0.55).map(f)
  plate("Complex analysis", "Phase around a zero", [
    { kind: "field", at: f([-2, 1.875]), width: 416, height: 390, rows, opacity: 0.76 },
    ...[1, -1].map((x) => ring(f([x, 0]), 6, { color: "ink", fill: "paper", width: 2.2 })),
    pen(p, "paper", 6),
    pen(p, "ink", 1.8, { dash: "4 5" }),
    walk(p, "ink", true),
    ...note(
      "w=z^2-1",
      ["Hue records the argument.", "Walk around either simple zero", "and the hue turns once."],
      "Winding number",
      "\\frac{1}{2\\pi}\\Delta\\arg w=1",
      33,
    ),
  ])
}
{
  const c: XY = [219, 305],
    s = 137
  plate(
    "Number theory",
    "The rotating Dirichlet sum",
    [
      ...axes(c, s, [-1.24, 1.78, -1.35, 1.34], 0.5),
      ...criticalStrip([13.4, 14.8], [[0.5, 14.134725141734693]]).boundary.map((line, i) =>
        pen(
          line.map(([x, y]) => [481 + 57 * x, 493 - (y - 13.4) * 270]),
          i === 1 ? "emerald" : "muted",
          1.5,
          { dash: i === 1 ? undefined : "4 4" },
        ),
      ),
      tex("0", [481, 512], { color: "muted", size: 15 }),
      tex("1", [538, 512], { color: "muted", size: 15 }),
      ring([509.5, 493 - (14.134725141734693 - 13.4) * 270], 8, { color: "ink", width: 1.8 }),
      model({
        type: "walk",
        points: [
          [509.5, 493],
          [509.5, 115],
        ],
        center: [0, 0],
        scale: 5,
        timing,
        slider: "t",
        range: [13.4, 14.8],
        color: "coral",
      }),
      model({
        type: "phasors",
        center: c,
        scale: s,
        n: 34,
        sigma: 0.5,
        range: [13.4, 14.8],
        timing,
        slider: "t",
        alternating: true,
        trail: true,
        readout: [590, 472],
      }),
      pin(c, "emerald"),
      ...note(
        "\\eta_{34}(s)=\\sum_{n=1}^{34}\\frac{(-1)^{n-1}}{n^s}",
        ["The tip traces a coral path.", "At the marked zeta zero,", "the sum nearly closes."],
        "Critical line",
        "",
        25,
      ).slice(0, -1),
      tex("s=\\tfrac12+it", [832, 418], { color: "amber", size: 21, ...write(3.05, 0.58) }),
    ],
    [control("t", 13.4, 14.8, 0.001, "Height")],
  )
}
{
  const f = map([50, 441], 459)
  const disks = fordCircles(9).filter((x) => x.q > 1)
  const a: XY = [115, 206],
    b: XY = [176.2, 238.64]
  plate(
    "Number theory",
    "Neighbours in the Farey sequence",
    [
      mono("2× DETAIL", 65, 124),
      ring(a, 51, {
        color: "cyan",
        width: 2.5,
        fill: "cyan",
        fillOpacity: 0.08,
        ...draw(0.12, 1.72),
      }),
      ring(b, 18.36, {
        color: "amber",
        width: 2.5,
        fill: "amber",
        fillOpacity: 0.12,
        ...draw(0.85, 1.15),
      }),
      pen(
        [
          [55, 257],
          [206, 257],
        ],
        "muted",
        1.25,
      ),
      ...[a, b].map(([x], i) =>
        tex(i ? "2/5" : "1/3", [x, 280], { size: 19, color: i ? "amber" : "cyan" }),
      ),
      dotAt(mix(a, b, 51 / (51 + 18.36)), { color: "ink", radius: 4.2, ...draw(1.95, 0.38) }),
      mono("DETERMINANT", 359, 124),
      tex("\\begin{vmatrix}1&2\\\\3&5\\end{vmatrix}=-1", [413, 200], {
        size: 25,
        ...write(1.99, 0.9),
      }),
      pen(
        [
          [49, 441],
          [510, 441],
        ],
        "muted",
        1.6,
      ),
      ...[0, 1].map((i) =>
        pen(arc(f([i, 0.5]), 229.5, Math.PI / 2, (i ? 1 : -1) * 1.97), "muted", 1.8, {
          dash: "6 6",
        }),
      ),
      ...[0, 1].map((i) => tex(String(i), [50 + i * 459, 477], { size: 19 })),
      tex("1/2", f([0.5, 1 / 8]), { size: 22, color: "cyan", ...appear(1.95) }),
      ...[1, 2].map((p) =>
        tex(p + "/3", f([p / 3, 1 / 18]), { size: 16, color: "cyan", ...appear(2.75) }),
      ),
      ...disks.map(({ q, center, radius }) =>
        ring(f(center), radius * 459, {
          color: q <= 3 ? "cyan" : q % 2 ? "amber" : "emerald",
          width: 1.9,
          fill: q === 2 ? "cyan" : "amber",
          fillOpacity: 0.08,
          ...draw((q - 2) * 0.92, 2.5),
        }),
      ),
      ...disks
        .filter((d) => d.q === 4 || d.q === 5)
        .map(({ p, q, center }) =>
          tex("\\frac{" + p + "}{" + q + "}", [f(center)[0], 477], {
            size: 19,
            ...appear((q - 2) * 0.92 + 0.5),
          }),
        ),
      ...note(
        "r_{p/q}=\\frac{1}{2q^2}",
        [
          "Two reduced fractions give",
          "tangent circles exactly when",
          "their determinant is a unit.",
        ],
        "Tangency test",
        "|ps-qr|=1",
        32,
      ),
    ],
    [],
    true,
  )
}

{
  const vertices: [XY, XY, XY] = [
    [235, 134],
    [139, 347],
    [452, 403],
  ]
  plate("Euclidean geometry", "The nine-point circle", [
    tex("N=\\frac{O+H}{2}", [742, 128], { color: "cyan", size: 31, ...write(0.05, 0.85) }),
    text("Watch the three groups form.", [590, 199], {
      align: "left",
      family: "serif",
      size: 22,
    }),
    text("Drag a vertex to redraw them.", [590, 227], { align: "left", family: "serif", size: 22 }),
    ...["Side midpoints", "Feet of the altitudes", "Midpoints from vertices to H"].flatMap(
      (v, i) => {
        const y = 268 + i * 39,
          start = [0.16, 2.26, 4.3][i]
        return [
          dotAt([597, y], {
            radius: 5.5,
            color: (["emerald", "violet", "ink"] as const)[i],
            ...draw(start, 0.29),
          }),
          text(v, [618, y], { size: 21, align: "left", family: "serif", ...appear(start) }),
        ]
      },
    ),
    pen(
      [
        [590, 390],
        [905, 390],
      ],
      "major",
      1.2,
    ),
    { ...mono("RADIUS IN DRAWING UNITS", 590, 419, "amber"), ...write(6.27, 0.47) },
    model({
      type: "triangle",
      staged: true,
      timing,
      center: [672, 469],
      scale: 100,
      vertices,
      draggable: true,
      bounds: [100, 475, 128, 425],
    }),
  ])
}
{
  const c: XY = [277, 300],
    k = Circle(c, 140),
    q = Circle([393, 257], 54),
    image = invertCircle(q, k)
  if (image.kind !== "circle") throw Error("Inversion")
  const data = scene("Inversion", function* () {
    yield alwaysRedraw(
      new ValueTracker(0, "angle"),
      TAU,
      (t) => {
        const a = add(q.center, cis(t, q.radius)),
          b = invertPoint(a, k)
        return [
          pen([c, dist(a, c) > dist(b, c) ? a : b], "muted", 1.6, { dash: "5 6" }),
          pin(a, "cyan"),
          pin(b, "amber"),
        ]
      },
      { duration: 9.7, ease: "linear", steps: 96 },
    )
  })
  plate(
    "Euclidean geometry",
    "Inversion in a circle",
    [
      ring(c, k.radius, { color: "muted", width: 1.6, dash: "6 6" }),
      ring(q.center, q.radius, { color: "cyan", fill: "cyan", fillOpacity: 0.09 }),
      ring(image.center, image.radius, {
        color: "amber",
        width: 3,
        fill: "amber",
        fillOpacity: 0.08,
      }),
      tex("P\\in C", [662, 114], { color: "cyan", size: 22 }),
      tex("P'\\in C'", [822, 114], { color: "amber", size: 22 }),
      ...data.blocks[0].items,
      pin(c, "emerald"),
      label(c, "O", { normal: [-1, 0], gap: 12 }),
      label(add(q.center, cis(-2.6, q.radius)), "C", {
        color: "cyan",
        normal: [-1, -0.7],
        gap: 13,
      }),
      label(add(image.center, [0, -image.radius]), "C'", {
        color: "amber",
        normal: [0, -1],
        gap: 12,
      }),
      ...note(
        "OP\\cdot OP'=R^2",
        ["Both points lie on one ray.", "A circle missing the centre", "maps to another circle."],
        "Inversion radius",
        "R=1.4",
        30,
      ),
    ],
    [control("angle", 0, TAU, 0.01, "Angle")],
  )
}
{
  const c: XY = [277, 300],
    s = 200,
    f = map(c, s)
  const tiles: Item[] = []
  // Each copy shares one or two contiguous edges with its predecessors.
  // Paint the face once and start the pen at the end of that shared run.
  const disk = hyperbolicTessellation(5, 4, 2, -Math.PI / 2)
  disk.tiles.forEach(({ neighbors, vertices, layer }, i) => {
    const color: Color = (["amber", "cyan", "violet"] as const)[layer]
    const seen = neighbors.map((n) => n >= 0 && n < i)
    const first = Math.max(
      0,
      seen.findIndex((hidden, j) => !hidden && seen[(j + 4) % 5]),
    )
    const segments = seq(5, (k) => {
      const j = (k + first) % 5
      return diskGeodesic(vertices[j], vertices[(j + 1) % 5], 0.07 / s).map(f)
    })
    const fresh = segments.slice(0, 5 - seen.filter(Boolean).length)
    const motion = draw(layer * 2.73, 2.69)
    tiles.push(
      pen(segments.flat(), color, 0, {
        closed: true,
        fill: color,
        fillOpacity: 0.14 - layer * 0.025,
        ...motion,
      }),
      pen(fresh.flat(), color, 2.9 - layer * 0.51, { ...motion }),
    )
  })
  plate("Hyperbolic geometry", "Reflections in the disk", [
    ring(c, s, { color: "muted", width: 2 }),
    ...tiles,
    ...note(
      "\\mathbb D=\\{z:|z|<1\\}",
      [
        "Reflect the pentagon across",
        "each edge. Its copies shrink",
        "in view but keep their area.",
      ],
      "Poincaré metric",
      "ds=\\frac{2\\,|dz|}{1-|z|^2}",
      30,
    ),
  ])
}
{
  const c: XY = [270, 300],
    s = 191,
    stage = new ThreeDStage({ theta: 0.65, phi: 0.55 }, c, s)
  const v: SphericalTriangle = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ]
  const tri = stage.sphericalTriangle(v)
  const globe: Item[] = []
  const gridLine = (p: XYZ[]) => {
    for (const { back, points } of stage.spherePath(p))
      globe.push(
        pen(points, "muted", 1.2, { opacity: back ? 0.29 : 0.57, dash: back ? "3 5" : undefined }),
      )
  }
  for (let i = 0; i < 10; i++) {
    const t = (i * TAU) / 10
    gridLine(
      samples(64, (u) => [
        Math.sin(Math.PI * u) * Math.cos(t),
        Math.sin(Math.PI * u) * Math.sin(t),
        Math.cos(Math.PI * u),
      ]),
    )
  }
  for (let i = -3; i <= 3; i++) {
    const a = i * 0.37
    gridLine(
      samples(128, (u) => [
        Math.cos(a) * Math.cos(TAU * u),
        Math.cos(a) * Math.sin(TAU * u),
        Math.sin(a),
      ]),
    )
  }
  plate("Spherical geometry", "A triangle with three right angles", [
    ring(c, s, { color: "cyan", width: 2, fill: "cyan", fillOpacity: 0.07 }),
    ...globe,
    pen(tri.shade, "amber", 0, { closed: true, fill: "amber", fillOpacity: 0.19 }),
    ...tri.arcs.map((a, i) =>
      pen(a.points, "amber", 3.3, { ...draw(i * 1.75, 3.5), dash: a.back ? "4 5" : undefined }),
    ),
    ...v.map((p) => pin(stage.project(p).p, "amber")),
    ...tri.wedges.map((p, i) =>
      pen(p, "ink", 2, { fill: "amber", fillOpacity: 0.4, ...draw(6 + i * 0.65, 1.15) }),
    ),
    ...note(
      "A+B+C=\\frac{3\\pi}{2}",
      [
        "Three quarter-circles enclose",
        "one eighth of the unit sphere.",
        "The excess equals its area.",
      ],
      "Spherical excess",
      "E=A+B+C-\\pi=\\frac{\\pi}{2}",
      31,
    ),
  ])
}
{
  const c: XY = [280, 299]
  plate(
    "Linear algebra",
    "The area multiplier",
    [
      ...axes(c, 61, [-3.6, 3.6, -3.2, 3.2], 1),
      model({
        type: "linear",
        matrix: [
          [1.5, 0.5],
          [0.5, 1],
        ],
        center: c,
        scale: 61,
        domain: [-1.8, 1.8, -1.8, 1.8],
        timing,
        slider: "alpha",
      }),
      ...note(
        "M=" +
          matrix([
            [1.5, 0.5],
            [0.5, 1],
          ]),
        ["The two basis vectors span", "a changing parallelogram.", "Violet lines stay invariant."],
        "Final area",
        "\\det M=1.25",
        31,
      ),
    ],
    [control("alpha", 0, 1, 0.005, "Matrix action")],
  )
}
{
  const g = {
    n: 12,
    edges: [
      [0, 1],
      [0, 2],
      [0, 3],
      [1, 4],
      [1, 5],
      [2, 6],
      [3, 7],
      [3, 8],
      [5, 9],
      [6, 10],
      [7, 11],
      [5, 6],
      [10, 11],
    ] as XY[],
  }
  const pts = tree(g).map(map([282, 298], 202, -163)),
    result = bfs(g),
    colors: Color[] = ["coral", "amber", "cyan", "emerald"]
  const arrival = (v: number) => (v === 0 ? 0.55 : 0.4 + 0.63 * (result.order.indexOf(v) - 1) + 1.4)
  plate("Graph algorithms", "Breadth-first search", [
    ...g.edges.map(([a, b]) => pen([pts[a], pts[b]], "muted", 2.6, { opacity: 0.7 })),
    ...result.tree.map(([a, b], i) =>
      pen([pts[a], pts[b]], "cyan", 3, { ...draw(0.4 + 0.63 * i, 1.4) }),
    ),
    ...pts.flatMap((p, i) => [
      dotAt(p, { color: "muted", radius: 11 }),
      dotAt(p, { color: "paper", radius: 8.5 }),
      dotAt(p, {
        color: colors[result.distance[i]],
        radius: 9,
        glow: true,
        ...draw(arrival(i) - 0.36, 0.53),
      }),
    ]),
    ...note(
      "d(v)=d(u)+1",
      ["Visit neighbours in layers.", "Every new edge records a", "shortest path from the root."],
      "Vertices by distance",
      "",
      30,
    ).slice(0, -1),
    ...colors.flatMap((color, i) => {
      const count = result.distance.filter((v) => v === i).length
      const x = 603 + 83 * i,
        opts = write(
          Math.max(
            3.4 + i * 0.4,
            ...result.order.filter((v) => result.distance[v] === i).map((v) => arrival(v) + 0.18),
          ),
          0.34,
        )
      return [
        ...(i ? [tex("\\to", [x - 42, 472], { size: 23, color: "muted", ...opts })] : []),
        tex(String(count), [x, 472], { color, size: 29, ...opts }),
      ]
    }),
  ])
}
{
  const g = {
    n: 6,
    edges: [
      [0, 1],
      [0, 2],
      [1, 3],
      [1, 4],
      [2, 4],
      [3, 5],
      [4, 5],
    ] as XY[],
  }
  const caps = [5, 3, 3, 2, 3, 3, 5],
    flow = networkFlow(g, caps)
  const pts = layeredDAG(g).map(([x, y]): XY => [278 + y * 218, 299 + x * 107])
  plate("Graph algorithms", "Finding a maximum flow", [
    ...g.edges.flatMap(([a, b], i) => {
      const dir = unit(sub(pts[b], pts[a]))
      return [
        pen(
          [add(pts[a], scale(dir, 13)), sub(pts[b], scale(dir, 13))],
          "muted",
          2 + caps[i] * 0.4,
          { arrow: true },
        ),
        label(mix(pts[a], pts[b], 0.5), String(caps[i]), {
          size: 20,
          color: "ink",
          normal: [0, -1],
          gap: 13,
        }),
      ]
    }),
    ...flow.steps.flatMap(({ path: p }, i) => {
      const route = p.map((j) => pts[j])
      const total = route.slice(1).reduce((s, b, j) => s + dist(route[j], b), 0)
      let start = 0.5 + 3 * i
      const pulse = walk(route, "amber", false, start, 3.1)
      const trails = route.slice(1).flatMap((b, j) => {
        const a = route[j],
          dir = unit(sub(b, a)),
          s = 3.1 / total
        const edge = pen([add(a, scale(dir, 13)), sub(b, scale(dir, 13))], "amber", 3.4, {
          effects: [
            {
              kind: "create",
              start: start + 13 * s,
              duration: (dist(a, b) - 26) * s,
              ease: "linear",
            },
          ],
        })
        start += dist(a, b) * s
        const head = pen([sub(b, scale(dir, 25)), sub(b, scale(dir, 13))], "amber", 3.4, {
          arrow: true,
          ...draw(start - 13 * s, 0),
        })
        return [edge, head]
      })
      return [...trails, pulse]
    }),
    ...pts.map((p, i) => pin(p, i === 0 ? "coral" : i === 5 ? "emerald" : "cyan", 10)),
    ...note(
      "0\\leq f_e\\leq c_e",
      [
        "Each pulse uses a path with",
        "spare capacity. All eight units",
        "can reach the green sink.",
      ],
      "Flow equals cut capacity",
      "3+2+3=8",
      31,
    ),
  ])
}
{
  const g = ramsey(6),
    pts = seq(g.n, (i) => add([275, 299], cis((i * TAU) / g.n - Math.PI / 2, 191)))
  const [a, b, d] = g.triangles[0]
  plate("Combinatorics", "Six points force a triangle", [
    ...g.edges.map(([a, b], i) =>
      pen([pts[a], pts[b]], g.colors[i] ? "cyan" : "coral", 2.8, { ...draw(i * 0.31, 1.8) }),
    ),
    pen([pts[a], pts[b], pts[d], pts[a]], "cyan", 4.5, {
      fill: "cyan",
      fillOpacity: 0.2,
      closed: true,
      ...draw(6, 2.6),
      glow: true,
    }),
    ...pts.map((p) => pin(p, "ink", 7)),
    ...note(
      "R(3,3)=6",
      [
        "Colour every edge red or blue.",
        "At least one triangle must",
        "have three edges of one colour.",
      ],
      "Complete graph",
      "|E(K_6)|=15",
      34,
    ),
  ])
}
for (const shape of ["saddle", "torus", "crystal"] as const) {
  const saddle = shape === "saddle",
    torus = shape === "torus"
  plate(
    saddle ? "Multivariable calculus" : torus ? "Mathematical physics" : "Solid state physics",
    saddle
      ? "A saddle at the origin"
      : torus
        ? "Winding around a torus"
        : "The simple cubic lattice",
    [
      model({
        type: "mesh",
        shape,
        center: [276, 300],
        scale: saddle ? 155 : torus ? 155 : 112,
        flux: torus,
        ...(saddle ? { tangent: true } : {}),
        timing,
        slider: "orbit",
        camera: { theta: 0.37, phi: saddle ? 0.46 : 0.56 },
        end: { theta: 4.48, phi: saddle ? 0.72 : torus ? 0.79 : 0.26 },
      }),
      ...(saddle
        ? note(
            "z=0.56(x^2-y^2)",
            [
              "Along one axis the graph rises.",
              "Along the other it falls.",
              "The gold plane is tangent.",
            ],
            "Hessian determinant",
            "\\det H(0,0)=-1.2544",
            29,
          )
        : torus
          ? note(
              "\\mathbf r(2t,5t)",
              [
                "A field line winds twice around",
                "the ring and five times around",
                "its tube before it closes.",
              ],
              "Coprime winding numbers",
              "\\gcd(2,5)=1",
              34,
              "amber",
            )
          : note(
              "\\mathbf r=a(i,j,k)",
              [
                "Six gold bonds connect the",
                "central site to its nearest",
                "neighbours, each a step away.",
              ],
              "Two cells per axis",
              "3^3=27\\ \\text{sites}",
              32,
            )),
    ],
    [control("orbit", 0, 1, 0.005, "Orbit")],
  )
}
{
  const eq = tex("x(y+z)", [480, 154], {
    size: 61,
    color: "cyan",
    effects: [
      { kind: "write", start: 0, duration: 0.84 },
      { kind: "match", start: 1.9, duration: 3.1, tex: "xy+xz", unmatched: "scale" },
    ],
  })
  plate("Algebra", "The distributive law", [
    eq,
    tex("\\htmlId{lhs}{x}(y+z)-xy", [480, 281], {
      size: 34,
      reveal: "scale",
      ...write(5.37, 0.43),
    }),
    tex("\\htmlId{rhs}{xy}+\\htmlId{keep}{xz}-\\htmlId{remove}{xy}", [480, 390], {
      size: 34,
      effects: [
        { kind: "write", start: 6.25, duration: 0.7 },
        { kind: "cancel", start: 7.35, duration: 1.05, ids: ["rhs", "remove"] },
      ],
    }),
    connect("lhs", "rhs", { color: "amber", ...draw(7.05, 1.25) }),
    ...[0, 1].map((j) =>
      tex(j ? "x\\cdot z" : "x\\cdot y", [360 + j * 240, 314], {
        size: 38,
        color: j ? "amber" : "emerald",
        reveal: "scale",
        effects: [
          { kind: "write", start: 0.2 + j * 0.24, duration: 0.5 },
          { kind: "write", start: 4.4, duration: 0.26, ease: [1, 1, 1, 0, 0, 0] },
        ],
      }),
    ),
    text("Multiply each term by x.", [480, 410], {
      reveal: "scale",
      family: "serif",
      size: 25,
      effects: [
        { kind: "write", start: 1.6, duration: 0.7 },
        { kind: "write", start: 4.32, duration: 0.32, ease: [1, 1, 1, 0, 0, 0] },
      ],
    }),
    text("What remains after subtracting xy?", [480, 360], {
      reveal: "scale",
      family: "serif",
      size: 25,
      color: "amber",
      effects: [
        { kind: "write", start: 4.52, duration: 0.26 },
        { kind: "write", start: 5.94, duration: 0.28, ease: [1, 1, 1, 0, 0, 0] },
      ],
    }),
    tex("\\underbrace{xy-xy}_{0}+xz=xz", [480, 485], {
      size: 23,
      color: "emerald",
      reveal: "scale",
      ...write(8.41, 0.46),
    }),
  ])
}

// The golden great-circle arcs use the normalized unit-vector sum.
plate(
  "Spherical geometry",
  "Three medians on the sphere",
  [
    model({
      type: "sphere",
      construction: "medians",
      vertices: [
        [1, 0.6, -0.3],
        [-0.4, 1, -0.4],
        [0.14, -0.32, 1],
      ],
      center: [284, 294],
      scale: 209,
      camera: { phi: -0.125, theta: -0.25 },
      end: { theta: 0.42, phi: 0.54 },
      timing: { ...timing, ease: [0, 0.03, 0.1, 1, 1] },
      slider: "orbit",
    }),
    pen(
      [
        [612, 104],
        [661, 104],
      ],
      "amber",
      2.4,
      { dash: "5 5" },
    ),
    mono("BACK HEMISPHERE", 684, 104, "muted", 15),
    ...note(
      "G=\\frac{a+b+c}{\\|a+b+c\\|}",
      ["Join each vertex to the midpoint", "of the opposite arc. All three", "medians meet at G."],
      "Unit position vectors",
      "\\|a\\|=\\|b\\|=\\|c\\|=1",
      30,
      "amber",
    ),
  ],
  [control("orbit", 0, 1, 0.005, "Orbit")],
)

plate(
  "Hyperbolic geometry",
  "A Möbius walk",
  [
    model({
      type: "honeycomb",
      p: 7,
      q: 3,
      layers: 4,
      center: [284, 294],
      scale: 208,
      timing,
      target: [0.425, 0.12],
      rotation: 0.6,
      slider: "walk",
    }),
    ...note(
      "\\{7,3\\}",
      [
        "Three heptagons meet at each",
        "vertex. They look smaller near",
        "the rim but stay congruent.",
      ],
      "Isometry of the disk",
      "z\\mapsto e^{i\\theta}\\frac{z-a}{1-\\bar a z}",
      43,
      "amber",
    ),
  ],
  [control("walk", 0, 1, 0.005, "Walk")],
)

{
  // An original single-stroke outline, in mathematical coordinates.
  const knots: XY[] = [
    [-1, 0.25],
    [-0.67, 0.72],
    [0.04, 0.78],
    [0.94, 0.82],
    [0.94, 0.56],
    [0.47, 0.5],
    [0.34, -0.36],
    [0.63, -0.5],
    [0.78, -0.43],
    [0.63, -0.74],
    [0.29, -0.81],
    [0.02, -0.54],
    [0.16, 0.5],
    [-0.29, 0.5],
    [-0.59, -0.67],
    [-0.83, -0.82],
    [-0.95, -0.67],
    [-0.68, -0.24],
    [-0.52, 0.5],
    [-0.81, 0.37],
  ]
  const outline = flattenCubics(hobbySpline(knots, { cyclic: true, tension: 1.18 }), 0.001)
  plate(
    "Harmonic analysis",
    "Drawing π with circles",
    [
      model({
        type: "fourier",
        center: [288, 294],
        scale: 171,
        contours: [outline],
        harmonics: 48,
        samples: 512,
        circles: 9,
        guide: true,
        timing: { start: 0.15, duration: 9.6, ease: "linear" },
        slider: "phase",
      }),
      ...note(
        "z(t)=\\sum_k c_k e^{2\\pi i kt}",
        [
          "Each arm turns at an integer",
          "frequency. Their sum traces",
          "the outline of the letter π.",
        ],
        "Length of each arm",
        "r_k=|c_k|",
        28,
      ),
    ],
    [control("phase", 0, 1, 0.002, "Phase")],
  )
}

{
  const equation = tex("\\frac{a+b}{c}=d", [480, 232], {
    size: 64,
    effects: [
      { kind: "write", start: 0, duration: 1 },
      {
        kind: "match",
        start: 1.6,
        duration: 2.8,
        tex: "a+b=c\\cdot d",
        trail: true,
        unmatched: "scale",
      },
      {
        kind: "match",
        start: 5.45,
        duration: 2.8,
        unmatched: "scale",
        tex: "a=c\\cdot d-b",
        trail: true,
      },
    ],
  })
  plate("Algebra", "Solving for one term", [
    equation,
    tex("c\\ne 0", [480, 99], { size: 24, color: "amber" }),
    pen(
      [
        [168, 373],
        [792, 373],
      ],
      "major",
      1.4,
      draw(0.25, 1.3),
    ),
    ...[
      ["01", "Multiply both sides by c."],
      ["02", "Subtract b from both sides."],
    ].flatMap(([n, line], i) => [
      { ...mono(n, 168, 414 + i * 51, "cyan", 16), ...appear(0.18 + i * 4.1) },
      text(line, [220, 414 + i * 51], {
        family: "serif",
        align: "left",
        size: 25,
        ...appear(0.18 + i * 4.1),
      }),
    ]),
    tex("\\frac{a+b}{c}\\cdot c=dc", [785, 414], {
      align: "right",
      size: 22,
      color: "cyan",
      ...appear(0.22),
    }),
    tex("a+b-b=cd-b", [785, 465], {
      align: "right",
      size: 22,
      color: "cyan",
      ...appear(4.32),
    }),
  ])
}

{
  // The connecting morphism targets coker α, never the underlying object.
  const source = String.raw`\begin{tikzcd}[row sep=2.6cm]
    0 \arrow[r] & \ker\alpha \arrow[r] & \ker\beta \arrow[r] &
    \ker\gamma \arrow[dll, dashed, snake, orange, thick, "\delta"] & \\
    & \operatorname{coker}\alpha \arrow[r] & \operatorname{coker}\beta \arrow[r] &
    \operatorname{coker}\gamma \arrow[r] & 0
    \end{tikzcd}`
  const items = compileTikz(source, { origin: [480, 244], scale: 193, duration: 8.9 }).items
  const snake = items.find((v): v is Path => v.kind === "path" && v.color === "amber")!
  const chase = walk(snake.points.slice(6, -7), "amber", false, 7.45, 2.1)
  chase.effects!.push({ kind: "fade", start: 9.3, duration: 0.37 })
  for (const p of items) if (p.kind === "tex" && p.id) p.size = 28
  plate(
    "Homological algebra",
    "The snake lemma",
    [
      ...items,
      chase,
      tex("\\delta\\colon\\ker\\gamma\\longrightarrow\\operatorname{coker}\\alpha", [480, 427], {
        size: 28,
        color: "amber",
        ...write(3.4),
      }),
      text("A map of short exact sequences induces this six-term exact sequence.", [480, 484], {
        family: "serif",
        size: 23,
        ...write(6.1),
      }),
    ],
    [],
    true,
  )
}

plate(
  "Complex analysis",
  "Stereographic projection",
  [
    model({
      type: "stereographic",
      point: [1.54, 0.22],
      turns: 0.86,
      center: [282, 293],
      scale: 125,
      timing,
      camera: { phi: 0.43, theta: 0.68 },
      slider: "lift",
    }),
    ...note(
      "\\zeta=\\frac{x+iy}{1-z}",
      [
        "Follow the ray from the north",
        "pole through a point on the",
        "sphere to the equatorial plane.",
      ],
      "Omit the north pole",
      "S^2\\setminus\\{N\\}\\longrightarrow\\mathbb C",
      34,
      "amber",
    ),
  ],
  [control("lift", 0, 1, 0.005, "Projection")],
)

plate("Dynamical systems", "The Lorenz attractor", [
  model({
    type: "ode",
    system: "lorenz",
    initial: [5, 1, 1],
    horizon: 32,
    samples: 2304,
    center: [285, 295],
    scale: 8.4,
    bounds: [-27, 27, -2, 51],
    timing: { start: 0.08, duration: 9.8, ease: "linear" },
    guide: true,
    handle: "seed",
  }),
  ...note(
    "\\begin{aligned}\\dot x&=10(y-x)\\\\\\dot y&=x(28-z)-y\\\\\\dot z&=xy-\\tfrac83 z\\end{aligned}",
    ["The orbit switches between", "two lobes. Drag the red seed", "to change the initial state."],
    "Numerical solution",
    "(x,z)\\quad 0\\le t\\le 32",
    24,
  ),
])

plate(
  "Crystallography",
  "A plane through perovskite",
  [
    model({
      type: "crystal",
      structure: cubicPerovskite(),
      plane: [1, 1, 0],
      center: [286, 292],
      scale: 51.5,
      camera: { theta: -0.5, phi: 0.34, focal: 14, projection: "perspective" },
      end: { theta: 3.48, phi: 0.49 },
      timing,
      slider: "orbit",
    }),
    ...(["Ca", "Ti", "O"] as const).flatMap((key, i) => {
      const x = 603 + i * 108
      return [
        dotAt([x, 113], {
          radius: [8, 6.5, 5.25][i],
          color: (["cyan", "amber", "coral"] as const)[i],
        }),
        tex("\\mathrm{" + key + "}", [x + 17, 113], { size: 19, align: "left" }),
      ]
    }),
    ...note(
      "(110)\\quad x+y=1",
      [
        "In fractional coordinates the",
        "plane cuts two axes at one",
        "and runs parallel to the third.",
      ],
      "Ideal cubic model",
      "\\mathrm{CaTiO_3}\\qquad a=4\\,\\mathring{\\mathrm A}",
      29,
      "amber",
    ),
  ],
  [control("orbit", 0, 1, 0.005, "Orbit")],
)

{
  plate(
    "Machine learning",
    "Where attention flows",
    [
      model({
        type: "attention",
        center: [470, 261],
        scale: 59,
        timing: { start: 0.2, duration: 9.45, ease: "linear" },
        slider: "query",
        queries: [
          [1, 2, -0.2],
          [-1, 1, 2],
          [2, -1, 1],
          [1, 0.25, 1],
        ],
        keys: [
          [1, 1, 1],
          [2, 0.2, -1],
          [-1, 2, 1],
          [0, -1, 2],
        ],
        values: [
          [1, 0.6, -0.5],
          [-0.1, 1, 0.2],
          [0.7, -0.4, -1],
          [0.2, 0.7, 0.3],
        ],
      }),
      tex(
        "A=\\operatorname{softmax}\\!\\left(\\frac{QK^{\\mathsf T}}{\\sqrt{3}}\\right)",
        [272, 465],
        { size: 26, color: "cyan" },
      ),
      mono("+  POSITIVE", 531, 494, "cyan", 15),
      mono("−  NEGATIVE", 716, 494, "coral", 15),
      text("Each row mixes four value vectors.", [531, 443], {
        size: 21,
        align: "left",
        family: "serif",
        ...appear(1.3),
      }),
    ],
    [control("query", 0, 1, 0.005, "Query")],
  )
}

{
  const reason = {
    title: "Clear the denominators",
    body: "Both numbers are positive, so multiplying by their product preserves the order.",
    tex: "ab>0",
    lean: "have hab := mul_pos ha hb",
  }
  const hypotheses = ["a,b : \\mathbb R", "h_a : 0<a,\\quad h_b : 0<b"]
  const goal = "2\\le\\frac ab+\\frac ba"
  const withProduct = [...hypotheses, "h_{ab} : 0<ab"]
  const square = { title: "Complete the square", tex: "a^2+b^2-2ab=(a-b)^2" }
  plate(
    "Proof by calculation",
    "A sharp lower bound",
    [
      ...CalcChainBoard(
        "\\frac ab+\\frac ba",
        [
          { at: 2, relation: "=", tex: "\\frac{a^2+b^2}{ab}", by: "Common denominator", reason },
          {
            at: 4,
            relation: "=",
            tex: "\\frac{(a-b)^2+2ab}{ab}",
            by: "Complete the square",
            reason: square,
          },
          {
            at: 6,
            relation: "≥",
            tex: "\\frac{2ab}{ab}",
            by: "Square ≥ 0",
            reason: { title: "Nonnegativity", tex: "(a-b)^2\\ge0" },
          },
          { at: 8, relation: "=", tex: "2", by: "Cancel", reason, bound: true },
        ],
        { at: [56, 115], width: 425, size: 22, lineHeight: 74 },
      ),
      tex("a>0,\\quad b>0", [471, 115], { size: 21, align: "right", color: "cyan" }),
      ...ProofGoalCard(
        [
          { at: 0, tactic: "intro a b ha hb", hypotheses, goal },
          { at: 2, tactic: "have hab", hypotheses: withProduct, goal, reason },
          {
            at: 4,
            tactic: "field_simp",
            hypotheses: withProduct,
            goal: "2ab\\le a^2+b^2",
            highlight: ["2", "a", "b"],
            reason,
          },
          {
            at: 6,
            tactic: "rewrite as a square",
            hypotheses: withProduct,
            goal: "0\\le (a-b)^2",
            reason: square,
          },
          {
            at: 8.25,
            tactic: "exact sq_nonneg _",
            hypotheses: [],
            goal: null,
            summary: "(a-b)^2=0\\iff a=b",
          },
        ],
        { at: [540, 123], width: 362, size: 22, lineHeight: 52, duration: 0.65 },
      ),
      mono("ILLUSTRATIVE TACTIC STATES", 540, 492, "muted", 12),
    ],
    [],
    true,
  )
}

{
  // Both signs give nearly the same luminance at the same amplitude.
  const palette: [string, string, ...string[]] = [
    "#6BE4FF",
    "#2974AD",
    "#0B1320",
    "#996414",
    "#FFCD6F",
  ]
  const initial = seq(64, (y) =>
    seq(64, (x) => {
      const bump = (u: number) => Math.exp(-((x - u) ** 2 + (y - 32) ** 2) / 14)
      return Math.round((bump(23) - bump(41)) * 1e6) / 1e6
    }),
  )
  const clock = {
    timing: { start: 0, duration: 10, ease: "linear" as const },
    equation: "wave" as const,
    slider: "time",
    horizon: 2.3,
  }
  plate(
    "Wave mechanics",
    "Opposite pulses",
    [
      pdeField(
        {
          ...clock,
          initial,
          limits: [-0.28, 0.28],
          palette,
        },
        [65, 93],
        394,
        394,
      ),
      mono("TWO DIMENSIONS", 65, 509),
      tex("\\le -0.28", [252, 509], { color: "cyan", size: 18 }),
      { kind: "field", at: [298, 502], width: 81, height: 14, rows: [palette, palette] },
      tex("\\ge 0.28", [424, 509], { color: "amber", size: 18 }),
      mono("ONE DIMENSION", 532, 509),
      tex("u_{tt}=\\Delta u", [724, 126], { size: 38, color: "cyan" }),
      text("The pulses start at rest.", [724, 183], { family: "serif", size: 22 }),
      text("They cancel at the centre.", [724, 212], { family: "serif", size: 22 }),
      pen(
        [
          [532, 358],
          [916, 358],
        ],
        "major",
        1.4,
      ),
      model({
        ...clock,
        type: "signal",
        center: [724, 358],
        span: 384,
        scale: 113,
        shade: true,
        initial: [initial[32]],
      }),
    ],
    [control("time", 0, 1, 0.005, "Time")],
  )
}

{
  const curve = (lobes: number, angle: number, sign: number) => {
    const knots = seq(2 * lobes, (i) =>
      add([282, 291], cis(angle + (sign * i * Math.PI) / lobes, i % 2 ? 92 : 192)),
    )
    return path(hobbySpline(knots, { cyclic: true, tension: 1.13 }), { closed: true })
  }
  const a = curve(4, -Math.PI / 2, 1),
    b = curve(5, (7 * Math.PI) / 10, -1)
  plate("Motion geometry", "Matching closed curves", [
    { ...a, color: "muted", width: 1.75, opacity: 0.85, dash: "3 6" },
    { ...b, color: "amber", width: 1.9, opacity: 0.95, dash: "9 6" },
    {
      ...a,
      color: "cyan",
      width: 3.1,
      fill: "cyan",
      fillOpacity: 0.1,
      effects: [
        { kind: "create", start: 0, duration: 2.1, ease: "linear" },
        {
          kind: "morph",
          start: 2.13,
          duration: 7.35,
          ease: [0, 0.26, 0.89, 1],
          to: [{ points: b.points, cubics: b.cubics, closed: true }],
        },
      ],
    },
    pen(
      [
        [598, 104],
        [655, 104],
      ],
      "muted",
      2.2,
      { dash: "3 6" },
    ),
    mono("START", 672, 104, "muted", 15),
    pen(
      [
        [771, 104],
        [828, 104],
      ],
      "amber",
      2.2,
      { dash: "9 6" },
    ),
    mono("END", 845, 104, "amber", 15),
    ...note(
      "B_\\tau(s)=B(s+\\tau)",
      [
        "Match the winding direction.",
        "Then slide the starting point",
        "to minimize total squared travel.",
      ],
      "Minimum displacement",
      "\\min_{\\tau}\\int_0^1\\!\\|A(s)-B_\\tau(s)\\|^2\\,ds",
      30,
    ),
  ])
}

for (const t of showcase) {
  // Quantize final screen coordinates only. Math constructors retain full precision.
  for (const b of t.blocks)
    for (const p of b.items) {
      if (p.kind === "path" && !p.cubics) p.points = p.points.map(([x, y]) => [round(x), round(y)])
      if (p.kind === "model" && p.model.type === "walk")
        p.model.points = p.model.points.map(([x, y]) => [round(x), round(y)])
    }
}

/** A continuous lesson with independent slider namespaces and one absolute clock. */
export function classroomShowcase(): LyranimTapeV1 {
  const sliders: Slider[] = []
  let clock = 0
  const blocks = showcase.map((t, i) => {
    const b = structuredClone(t.blocks[0])
    const offset = clock
    b.start = offset
    clock += t.duration
    const prefix = "p" + i + "-"
    sliders.push(...(t.sliders ?? []).map((x) => ({ ...x, name: prefix + x.name, blockId: b.id })))
    for (const item of b.items) {
      if (item.effects) item.effects = item.effects.map((e) => ({ ...e, start: e.start + offset }))
      const m =
        item.kind === "model"
          ? item.model
          : item.kind === "redraw"
            ? item
            : item.kind === "field"
              ? item.evolution
              : null
      if (m) {
        // Several models can share one timing. Never mutate it through an alias.
        m.timing = { ...m.timing, start: m.timing.start + offset }
        if (m.slider) m.slider = prefix + m.slider
      }
    }
    return b
  })
  return {
    version: 1,
    title: "Lyranim • " + showcase.length + " studies",
    duration: clock,
    blocks,
    sliders,
  }
}
