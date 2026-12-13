import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { execFileSync } from "node:child_process"
import * as L from "lyranim"
import { browserSession } from "../scripts/browser.mjs"
const r = String.raw,
  coords = { A: [1, 2], B: [5, 2], P: [3, 4] },
  near = (a, b) => assert.ok(Math.abs(a - b) < 1e-7, a + " ≠ " + b)
const equal = (a, b) => near(L.dist(a, b), 0)
const fixed = { draggable: false, origin: [0, 0], scale: 1, animate: false }
const compile = (source, cfg = fixed) => L.compileTikz(source, cfg)
const items = (s) => compile(s).items
const example = (name) => readFileSync("examples/" + name + ".tex", "utf8")
const cases = {
  "expression precedence": () => near(L.pgfMath("8/2+3*4"), 16),
  "degrees and postfix radians": () => near(L.pgfMath("sin(30)+cos(pi r)"), -0.5),
  "nested functions": () => near(L.pgfMath("ln(exp(sqrt(16)))"), 4),
  "right associative exponent": () => near(L.pgfMath("2^3^2"), 512),
  "unary minus": () => near(L.pgfMath("-x^2", { x: 4 }), -16),
  "unit conversion": () => near(L.pgfMath("1in+20mm"), 4.54),
  "arbitrary call rejected": () => assert.throws(() => L.pgfMath("window.alert(4)")),
  "division by zero": () => assert.throws(() => L.pgfMath("1/0")),
  "projection outside side": () =>
    equal(L.tikzCoordinate("($(A)!(P)!(B)$)", { ...coords, P: [-2, 4] }), [-2, 2]),
  "rotated interpolation": () =>
    equal(L.tikzCoordinate("($(A)!t!90:(B)$)", coords, { t: 0.35 }), [1, 3.4]),
  "calc distance dimension": () => equal(L.tikzCoordinate("($(A)!10mm!(B)$)", coords), [2, 2]),
  "projection then midpoint": () =>
    equal(L.tikzCoordinate("($(A)!(P)!(B)!.5!(P)$)", coords), [3, 3]),
  "vector sum": () => equal(L.tikzCoordinate("($(A)+2*(P)-(B)$)", coords), [2, 8]),
  polar: () => equal(L.tikzCoordinate("(120:2)"), [-1, Math.sqrt(3)]),
  "orthogonal -|": () => equal(L.tikzCoordinate("(A -| P)", coords), [3, 2]),
  "orthogonal |-": () => equal(L.tikzCoordinate("(A |- P)", coords), [1, 4]),
  "unknown name": () => assert.throws(() => L.tikzCoordinate("(unknown)")),
  "simple relative versus incremental": () =>
    assert.deepEqual(items(r`\draw (1,1)--+(2,1)--+(0,1)--++(4,0)--++(1,1);`)[0].points, [
      [1, -1],
      [3, -2],
      [1, -2],
      [5, -1],
      [6, -2],
    ]),
  "scope shift and rotation": () =>
    equal(
      items(r`\begin{scope}[shift={(1,2)},rotate=90]\draw(0,0)--(2,0);\end{scope}`)[0].points[1],
      [1, -4],
    ),
  "scope style localization": () => {
    const x = items(
      r`\tikzset{wave/.style={dashed,blue}}\begin{scope}[wave/.style={red}]\draw[wave] (0,0)--(1,0);\end{scope}\draw[wave](2,0)--(3,0);`,
    )
    assert.equal(x[0].color, "coral")
    assert.equal(x[1].color, "cyan")
    assert.equal(x[1].dash, "7 6")
  },
  "style nesting": () =>
    assert.equal(
      items(
        r`\begin{tikzpicture}[a/.style={thick},b/.style={a,red}]\draw[b] (0,0)--(1,1);\end{tikzpicture}`,
      )[0].width,
      2.8,
    ),
  "multibind foreach": () =>
    assert.deepEqual(
      items(r`\foreach \i/\j/\k in {1/3/x,2/4/y}{\node at (\i,\j) {$\k$};}`).map((p) => [
        p.at,
        p.value,
      ]),
      [
        [[1, -3], "x"],
        [[2, -4], "y"],
      ],
    ),
  "decreasing range": () =>
    assert.equal(items(r`\foreach \n in {6,4,...,0}\draw (\n,0)--(\n,1);`).length, 4),
  "bounded range": () =>
    assert.throws(() => compile(r`\foreach \n in {0,...,999999}\draw(0,0)--(1,1);`)),
  "bounded styles": () =>
    assert.throws(() => compile(r`\tikzset{a/.style={a}}\draw[a](0,0)--(1,1);`)),
  "no file inclusion": () => assert.throws(() => compile(r`\input{foreign.tex};`)),
  "no unknown commands": () => assert.throws(() => compile(r`\unknown (0,0);`)),
  "path intersection": () =>
    equal(
      compile(
        r`\path[name path=u](0,0)--(4,2);\path[name path=v](2,0)--(2,4);\path[name intersections={of=u and v,by=X}];`,
      ).coordinates.X,
      [2, 1],
    ),
  "circle–circle intersections": () => {
    const p = compile(
      r`\path[name path=a](0,0) circle(5);\path[name path=b](6,0)circle[radius=5];\path[name intersections={of=a and b,by={X,Y}}];`,
    ).coordinates
    near(p.X[0], 3)
    near(Math.abs(p.Y[1]), 4)
    near(p.X[1] + p.Y[1], 0)
  },
  "circle–segment intersection": () => {
    const p = compile(
      r`\path[name path=l](-3,0)--(3,0);\path[name path=c](0,0) circle (2);\path[name intersections={of=l and c}];`,
    ).coordinates
    equal(p["intersection-1"], [-2, 0])
    equal(p["intersection-2"], [2, 0])
  },
  "tangent intersection counted once": () =>
    assert.equal(
      L.pathIntersections([L.Segment([-5, 1], [5, 1])], [L.Circle([0, 0], 1)]).length,
      1,
    ),
  "missing intersection": () =>
    assert.throws(() => compile(r`\path[name intersections={of=a and b,by=Q}];`)),
  "curves retain genuine cubic handles": () =>
    assert.deepEqual(items(r`\draw (1,1) .. controls (2,4) and (5,4) .. (6,1);`)[0].cubics[0], [
      [1, -1],
      [2, -4],
      [5, -4],
      [6, -1],
    ]),
  "computed arc endpoint": () =>
    equal(items(r`\draw (1,0) arc (0:90:1);`)[0].points.at(-1), [0, -1]),
  "filldraw rectangle": () =>
    assert.ok(items(r`\filldraw[red,fill=teal](1,1)rectangle(4,5);`)[0].closed),
  "dashed arrows from styles": () =>
    assert.equal(items(r`\draw[<->,dashed] (1,1)--(0,0);`)[0].arrow, "both"),
  "backward arrow starts at destination": () =>
    equal(items(r`\draw[<-] (1,1)--(2,2);`)[0].points[0], [2, -2]),
  "cubic bend": () =>
    assert.ok(items(r`\draw[->](0,0)to[bend left=25](3,0);`)[0].cubics[0][1][1] < 0),
  "mapsto bar": () =>
    assert.equal(
      L.arrowShapes(
        [
          [0, 0],
          [90, 0],
        ],
        2,
        "mapsto",
      ).length,
      2,
    ),
  "hooked stem": () =>
    assert.ok(
      L.arrowShapes(
        [
          [0, 0],
          [90, 0],
        ],
        2,
        "hook",
      )[1].points.length > 5,
    ),
  "double head": () =>
    assert.ok(
      L.arrowShapes(
        [
          [0, 0],
          [90, 0],
        ],
        2,
        "twohead",
      ).every((q) => q.filled),
    ),
  "stable arrowhead at dense curve tip": () => {
    const head = L.arrowShapes(
      L.samples(800, (t) => [t * 100, 0]),
      3,
    )[0]
    near(head.points[0][0], 90)
  },
  "dot radius docking": () =>
    equal(
      L.dockPath(
        {
          points: [
            [0, 0],
            [100, 0],
          ],
        },
        undefined,
        { at: [100, 0], radius: 12, w: 0, h: 0 },
        5,
      ).points.at(-1),
      [83, 0],
    ),
  "rectangular glyph docking": () =>
    equal(
      L.dockPath(
        {
          points: [
            [0, 0],
            [100, 0],
          ],
        },
        { at: [0, 0], w: 46, h: 22 },
        undefined,
        5,
      ).points[0],
      [28, 0],
    ),
  "progressive imported paths": () => {
    const t = L.fromTikz(r`\draw(0,0)--(1,1);\draw(0,0)--(-1,1);`)
    assert.ok(t.blocks[0].items[1].effects[0].start > 0)
  },
  "reactive projection after drag": () => {
    const t = L.fromTikz(example("projection"))
    const m = t.blocks[0].items[0].model,
      s = L.state()
    s.points.P = [420, 130]
    const [base, guide] = L.expandModel(m, 3, s)
    near(L.dot(L.sub(base.points[0], base.points[1]), L.sub(guide.points[0], guide.points[1])), 0)
    equal(guide.points[0], s.points.P)
  },
  "reactive scalar": () => {
    const t = L.fromTikz("% @slider x 0 10 1 3\n" + r`\draw (0,0)--(x,2);`, fixed)
    const s = L.state()
    s.params.x = 7
    equal(L.expandModel(t.blocks[0].items[0].model, 5, s)[0].points[1], [7, -2])
  },
  "cd quoted labels": () => assert.ok(items(example("chase")).some((p) => p.value === "\\delta")),
  "cd dashed snake is an S curve": () =>
    assert.equal(items(example("chase")).find((p) => p.dash).cubics.length, 2),
  "cd bend left": () =>
    assert.ok(
      items(r`\begin{tikzcd}A\arrow[r,bend left,"f"] & B\end{tikzcd}`).find(
        (p) => p.kind === "path",
      ).cubics,
    ),
  "cd diagonal": () =>
    assert.ok(
      items(r`\begin{tikzcd}A\arrow[dr,dashed,"\exists! h"] & B \\ C & D\end{tikzcd}`).find(
        (p) => p.dock?.to === "cd-2-2",
      ),
    ),
  "cd out of bounds": () =>
    assert.throws(() => compile(r`\begin{tikzcd}A\arrow[rr] & B\end{tikzcd}`)),
  "addplot smooth bell": () =>
    assert.ok(
      items(example("bell")).find((p) => p.kind === "path" && p.color === "cyan").points.length >
        32,
    ),
  "addplot discrete coordinates": () =>
    assert.equal(items(example("bell")).filter((p) => p.kind === "dot").length, 3),
  "addplot pole remains open": () => {
    const s = items(
      r`\begin{axis}[xmin=-1,xmax=1,ymin=-2,ymax=2]\addplot[blue,domain=-1:1]{1/x};\end{axis}`,
    )
    assert.equal(s.filter((x) => x.color === "cyan").length, 2)
  },
  "actual source ranges": () => {
    const s = example("chase"),
      mark = items(s).find((x) => x.value === "\\delta").sourceSpan
    assert.match(s.slice(mark.start, mark.end), /^\\arrow\[dll/)
  },
  "CLI import": () => {
    const data = execFileSync(process.execPath, [
      "scripts/lyranim.mjs",
      "from-tikz",
      "examples/chase.tex",
      "--duration",
      "6",
    ])
    assert.equal(L.parseTape(String(data)).duration, 6)
  },
}
for (const [key, fn] of Object.entries(cases)) test("TikZ • " + key, fn)
for (const [input, output] of [
  ["->,>=stealth", "stealth"],
  ["-latex", "latex"],
  ["|->", "mapsto"],
  ["hookrightarrow", "hook"],
  ["twoheadrightarrow", "twohead"],
])
  test("TikZ tip • " + input, () =>
    assert.equal(items("\\draw[" + input + "] (0,0)--(2,2);")[0].tip, output),
  )
for (const kind of ["brace", "coil", "zigzag", "snake"])
  test("TikZ decorator • " + kind, () => {
    const p = compile("\\draw[decorate,decoration={" + kind + ",amplitude=6pt}](0,0)--(4,0);")
      .items[0]
    assert.ok(p.points.length > 4)
    equal(p.points[0], [0, 0])
    equal(p.points.at(-1), [4, 0])
  })
test("TikZ browser • exact docking, drags, declarations and both themes", async () => {
  const session = await browserSession()
  try {
    for (const name of ["projection", "chase", "bell"]) {
      const t = L.fromTikz(example(name))
      const issues = await session.page.evaluate(async (t) => {
        const errors = []
        for (const theme of Object.keys(L.themes)) {
          await load(t, { theme })
          for (let i = 0; i <= 48; i++) {
            p.seek((i * t.duration) / 48)
            await document.fonts.ready
            const r = p.audit()
            errors.push(...r.broken, ...r.contrast, ...r.overlaps, ...r.clipped)
          }
        }
        return errors
      }, t)
      assert.deepEqual(issues, [], name)
      if (name === "projection") {
        const dot = session.page.locator('[data-drag="P"]')
        const p = await dot.boundingBox()
        await session.page.mouse.move(p.x + p.width / 2, p.y + p.height / 2)
        await session.page.mouse.down()
        await session.page.mouse.move(455, 143)
        await session.page.mouse.up()
        assert.deepEqual(await session.page.evaluate(() => p.state.points.P), [455, 143])
      }
    }
  } finally {
    await session.close()
  }
})

test("TikZ • original offsets inside nested loops, with comments, Unicode and variable lengths", () => {
  const s = r`% 🌀 (A1) appears in a comment first
  \begin{tikzpicture}
  \foreach \word/\number in {A/1,Long/25}{
    \coordinate (\word\number) at (\number,0);
    \begin{scope}
    \foreach \j in {1,2} {
      \draw (\word\number) -- (\number,\j);
      \node[right] at (\number,\j) {$\word_\j$};
    }
    \end{scope}
  }
  \end{tikzpicture}`
  const t = L.fromTikz(s)
  const expected = {
    dot: r`\coordinate (\word\number) at (\number,0);`,
    path: r`\draw (\word\number) -- (\number,\j);`,
    tex: r`\node[right] at (\number,\j) {$\word_\j$};`,
  }
  const state = L.state()
  for (const dragged of [false, true]) {
    if (dragged) state.points.Long25 = [363, 146]
    const primitives = L.expandModel(t.blocks[0].items[0].model, 3, state)
    assert.equal(primitives.length, 10)
    for (const item of primitives) {
      const { start, end } = item.sourceSpan
      assert.equal(s.slice(start, end), expected[item.kind])
    }
    if (dragged) equal(primitives.find((p) => p.id === "Long25").at, [363, 146])
  }
})
test("TikZ • numeric handles and single-statement loops retain their origin", () => {
  const s = r`\foreach \x in {1,2} \coordinate (\x) at (\x,0);`
  const result = compile(s, { draggable: true })
  assert.equal(result.items[0].id, "pt-1")
  for (const p of result.items)
    assert.equal(s.slice(p.sourceSpan.start, p.sourceSpan.end), r`\coordinate (\x) at (\x,0);`)
})
test("TikZ • every path and local transforms compose once under scope transformations", () => {
  const result = items(r`\begin{scope}[shift={(1,2)},scale=2,every path/.style={thick,blue}]
    \draw[rotate=90,red] (1,0) -- ++(1,0);
    \draw (1,0) -- ++(1,0);
  \end{scope}`)
  equal(result[0].points[0], [1, -4])
  equal(result[0].points[1], [1, -6])
  equal(result[1].points[0], [3, -2])
  equal(result[1].points[1], [5, -2])
  assert.deepEqual(
    result.map((x) => [x.width, x.color]),
    [
      [2.8, "coral"],
      [2.8, "cyan"],
    ],
  )
})
test("TikZ • explicit node style wins over every node", () => {
  const result = items(r`\tikzset{every node/.style={red,small}}
  \node[blue] at (2,2) {$a$}; \node at (5,5) {$b$};`)
  assert.deepEqual(
    result.map((x) => [x.size, x.color]),
    [
      [18, "cyan"],
      [18, "coral"],
    ],
  )
})
test("TikZ • unclosed scopes and empty expansion bombs are rejected", () => {
  assert.throws(() => items(r`\begin{scope}\draw(0,0)--(1,1);`), /scope/)
  assert.throws(
    () => items(r`\foreach \i in {1,...,500} {\foreach \j in {1,...,500} {}}`),
    /budget/,
  )
})
test("TikZ • PGF cartesian and polar arithmetic stays distinct from calc modifiers", () => {
  equal(L.tikzCoordinate("({2*(3+1)},{-3*(4+1)})"), [8, -15])
  equal(L.tikzCoordinate("(90:{2*(1+1)})"), [0, 4])
  equal(L.tikzCoordinate("($2 * (A) - (P)$)", coords), [-1, 0])
  equal(L.tikzCoordinate("($(A)!.35!90:(B)$)", coords), [1, 3.4])
})
for (const scale of [1e-8, 1, 1e5]) {
  test("TikZ • analytic line, ray and segment domains at scale " + scale, () => {
    const circle = L.Circle([0, 0], scale)
    const check = (line, xs) => {
      for (const [a, b] of [
        [line, circle],
        [circle, line],
      ]) {
        const hits = L.pathIntersections([a], [b])
        assert.equal(hits.length, xs.length)
        for (const [i, x] of xs.entries()) near(hits[i][0] / scale, x)
      }
    }
    check(L.Segment([0, 0], [scale / 2, 0]), [])
    check(L.Segment([0, 0], [scale, 0]), [1])
    check(L.Ray([0, 0], [scale / 2, 0]), [1])
    check(L.Ray([2 * scale, 0], [1.5 * scale, 0]), [1, -1])
    check(L.Line([2 * scale, 0], [1.5 * scale, 0]), [1, -1])
    check(L.Line([-scale, scale], [0, scale]), [0])
    check(L.Line([-scale, 1.01 * scale], [0, 1.01 * scale]), [])
  })
}

const dockA = { at: [0, 0], radius: 12, w: 0, h: 0 }
for (const dock of [dockA, { at: [0, 0], w: 24, h: 24 }]) {
  const shape = dock.radius ? "circle" : "box"
  test("Dock • tangent vertices do not count as exits from the " + shape, () => {
    const p = L.dockPath(
      {
        points: [
          [0, 0],
          [12, 0],
          [0, 0],
          [0, 54],
        ],
      },
      dock,
      undefined,
      0,
    )
    equal(p.points[0], [0, 12])
    const q = L.path([
      [
        [0, 0],
        [16, 0],
        [16, 0],
        [0, 0],
      ],
      L.lineCubic([0, 0], [0, 54]),
    ])
    const result = L.dockPath(q, dock, undefined, 0)
    assert.equal(result.cubics.length, 1)
    equal(result.cubics[0][0], [0, 12])
    equal(result.cubics[0][3], [0, 54])
  })
  test("Dock • find a subpixel excursion outside a " + shape + " in either direction", () => {
    const cubics = [
      [
        [0, 0],
        [16.00008, 0],
        [16.00008, 0],
        [0, 0],
      ],
      L.lineCubic([0, 0], [0, 54]),
    ]
    const p = L.dockPath(L.path(cubics), dock, undefined, 0)
    equal(p.points[0], [12, 0])
    assert.ok(p.cubics[0][1][0] > 12)
    const q = L.dockPath(
      L.path(cubics.reverse().map((curve) => curve.reverse())),
      undefined,
      dock,
      0,
    )
    for (const [i, curve] of q.cubics.reverse().entries())
      curve.reverse().forEach((point, j) => equal(point, p.cubics[i][j]))
  })
}
test("Dock • radial and rectangular cuts of a curved shaft follow the same cubic", () => {
  for (let i = 1; i <= 60; i++) {
    const curve = L.bend([0, 0], [300, 70], (i - 30) / 20)
    const q = L.dockPath(L.path([curve]), dockA, { at: [300, 70], w: 44, h: 32 }, 8)
    const [a, b] = [q.points[0], q.points.at(-1)]
    near(Math.hypot(...a), 20)
    near(Math.max(Math.abs(b[0] - 300) / 30, Math.abs(b[1] - 70) / 24), 1)
    const u = ([x, y]) => (300 * x + 70 * y) / (300 ** 2 + 70 ** 2)
    for (const t of [0, 0.25, 0.5, 0.75, 1])
      equal(L.cubicAt(q.cubics[0], t), L.cubicAt(curve, u(a) * (1 - t) + u(b) * t))
  }
})
test("Dock • short arrowheads stay inside a shrinking span", () => {
  for (const dx of [1e-6, 1, 5, 14, 20, 100])
    for (const both of [false, true])
      for (const tip of ["stealth", "latex", "twohead", "hook", "mapsto"]) {
        const heads = L.arrowShapes(
          [
            [0, 0],
            [dx, 0],
          ],
          2.1,
          tip,
          both,
        )
        for (const q of heads)
          for (const [x] of q.points) assert.ok(x >= -1e-10 && x <= dx + 1e-10, tip + " " + x)
        if (tip === "hook") {
          const hook = Math.max(...heads.at(-1).points.map(([x]) => x))
          assert.ok(hook < heads[0].points[0][0])
        }
        if (both) {
          const triangles = heads.filter((h) => h.filled)
          const mid = triangles.at(-1).points[0][0]
          assert.ok(triangles.slice(0, -1).every((h) => h.points[0][0] > mid))
        }
      }
})
test("Dock • a live TikZ arrow retracts through overlapping endpoint pads, then returns", async () => {
  const s = r`\coordinate (A) at (0,0);\coordinate (B) at (6,0);\draw[twoheadrightarrow,blue] (A)--(B);`
  const t = L.fromTikz(s, { origin: [160, 270], scale: 100, animate: false })
  const diagram = L.toTikzTex(t)
  assert.ok(diagram.includes("(173.5,270) -- (740.13,270)"))
  assert.ok(diagram.includes("(737.4,273.913) -- (746.5,270) -- (737.4,266.087)"))
  const state = L.state()
  state.points.B = [180, 270]
  assert.doesNotMatch(L.toTikzTex(t, 5000, { state }), /draw=lycyan/)
  const session = await browserSession()
  try {
    const result = await session.page.evaluate(async (t) => {
      await load(t)
      const series = []
      for (const x of [760, 190, 187, 180, 160, 150, 130, 760]) {
        p.state.points.B = [x, 270]
        p.seek(5)
        const paths = [...p.root.querySelectorAll("path[data-item]:not([data-drag])")]
        const el = paths[0]
        series.push([
          paths.length,
          ...(el
            ? [
                el.getPointAtLength(0).x,
                Number(el.getPointAtLength(el.getTotalLength()).x.toFixed(3)),
                Number(paths[1].getAttribute("d").split("L")[1].split(" ")[0]),
              ]
            : []),
          p.root.querySelectorAll("[data-drag]").length,
        ])
      }
      return series
    }, t)
    assert.deepEqual(result, [
      [3, 173.5, 740.13, 746.5, 2],
      [3, 173.5, 175.462, 176.5, 2],
      [0, 2],
      [0, 2],
      [0, 2],
      [0, 2],
      [3, 146.5, 144.538, 143.5, 2],
      [3, 173.5, 740.13, 746.5, 2],
    ])
    assert.deepEqual(session.errors, [])
  } finally {
    await session.close()
  }
})

const warped = "shift={(1,-2)},rotate=90,xscale=2,yscale=.75"
const anchorSet = r`\coordinate (A) at (1,2);
\coordinate (B) at (5,1);
\coordinate (P) at (2,-2);`
const localToPicture = (x, y) => [1 - 0.75 * y, 2 * x - 2]
for (const [reason, expression, local] of [
  [
    "length follows the local unit",
    "$(A)!5mm!(B)$",
    [1 + 2 / Math.sqrt(17), 2 - 0.5 / Math.sqrt(17)],
  ],
  ["projection uses the local metric", "$(A)!(P)!(B)$", [1 + 32 / 17, 2 - 8 / 17]],
  [
    "projection composes with interpolation",
    "$(A)!(P)!(B)!.25!(P)$",
    [0.75 * (1 + 32 / 17) + 0.5, 0.75 * (2 - 8 / 17) - 0.5],
  ],
  ["rotation precedes anisotropic scaling", "$(A)!0.35!90:(B)$", [1.35, 3.4]],
  ["a sum adds only one origin", "$(A)+2*(P)-(B)$", [0, -3]],
  ["a difference of anchors is a local vector", "$(B)-(A)$", [4, -1]],
  ["local vertical then horizontal", "A |- P", [1, -2]],
  ["local horizontal then vertical", "P -| B", [5, -2]],
  ["a polar displacement is a vector", "$(A)+(30:2)$", [1 + Math.sqrt(3), 3]],
  ["named anchors survive a scope", "A.center", [1, 2]],
]) {
  test("TikZ • transformed calc • " + reason, () => {
    const { coordinates } = compile(r`\begin{scope}[${warped}]
${anchorSet}
\coordinate (X) at (${expression});
\end{scope}
\coordinate (Y) at ($(X)+(2,1)$);`)
    const expected = localToPicture(...local)
    equal(coordinates.X, expected)
    equal(coordinates.Y, L.add(expected, [2, 1]))
  })
}
for (const [join, expected] of [
  [
    "|-",
    [
      [-0.5, 0],
      [0.25, 0],
      [0.25, -8],
    ],
  ],
  [
    "-|",
    [
      [-0.5, 0],
      [-0.5, -8],
      [0.25, -8],
    ],
  ],
  [
    "rectangle",
    [
      [-0.5, 0],
      [-0.5, -8],
      [0.25, -8],
      [0.25, 0],
    ],
  ],
]) {
  test("TikZ • local path axes • " + join, () => {
    const [p] = items(r`\draw[${warped}] (1,2) ${join} (5,1);`)
    assert.equal(p.points.length, expected.length)
    p.points.forEach((a, i) => equal(a, expected[i]))
    assert.equal(!!p.closed, join === "rectangle")
  })
}
test("TikZ • a dragged anchor inside two scopes has one screen-space override", () => {
  const source = r`\begin{scope}[shift={(1,-2)}]
 \begin{scope}[rotate=90,xscale=2,yscale=.75]
 ${anchorSet}
 \coordinate (I) at ($(A)!0.5!90:(B)$);
 \draw (A) -- (I);
 \end{scope}
 \end{scope}`
  const { items, coordinates } = compile(source, {
    ...fixed,
    draggable: true,
    scale: 40,
    origin: [200, 300],
    points: { A: [240, 140] },
  })
  equal(coordinates.A, localToPicture(3, 0))
  equal(coordinates.I, localToPicture(2.5, 1))
  equal(items[0].points[0], [240, 140])
  equal(items[0].points[1], [210, 180])
})
test("TikZ • a singular scope cannot recover an external anchor", () => {
  assert.throws(
    () =>
      compile(r`\coordinate (A) at (2,4);\begin{scope}[xscale=0]
 \coordinate (X) at ($(A)!1cm!(1,1)$);\end{scope}`),
    /Singular/,
  )
})
const orderSource = r`\path[name path=cross](-3,0)--(4,0);
\path[name path=wave](3,-1)--(2,1)--(1,-1)--(-2,1);`
for (const [sort, expected] of [
  ["wave", [2.5, 1.5, -0.5]],
  ["cross", [-0.5, 1.5, 2.5]],
]) {
  test("TikZ • order intersections along " + sort, () => {
    const { coordinates } = compile(
      orderSource + r`\path[name intersections={of=cross and wave,sort by=${sort},name=hit}];`,
    )
    assert.equal(Object.keys(coordinates).length, 3)
    expected.forEach((x, i) => equal(coordinates["hit-" + (1 + i)], [x, 0]))
  })
}
test("TikZ • order along a circle uses local angles including across the seam", () => {
  for (const reflect of [-1, 1]) {
    const { coordinates } =
      compile(r`\path[name path=c,rotate=90,yscale=${reflect}] (0,0) circle(2);
 \path[name path=axes] (0,-3)--(0,3) (-3,0)--(3,0);
 \path[name intersections={of=axes and c,sort by=c,by={A,B,C,D}}];`)
    equal(coordinates.A, [0, 2])
    equal(coordinates.B, [-2 * reflect, 0])
    equal(coordinates.C, [0, -2])
    equal(coordinates.D, [2 * reflect, 0])
  }
})
test("TikZ • a sorted corner intersection counts once", () => {
  const { coordinates } = compile(r`\path[name path=a](2,0)--(-2,0);
 \path[name path=b](-1,-1)--(-1,0)--(-1,1)--(1,1)--(1,-1);
 \path[name intersections={of=a and b,sort by=a}];`)
  assert.equal(Object.keys(coordinates).length, 2)
  equal(coordinates["intersection-1"], [1, 0])
  equal(coordinates["intersection-2"], [-1, 0])
})
test("TikZ • skewed unit axes of equal length do not define a circle", () => {
  const { coordinates } = compile(r`\path[name path=c,xscale=2,rotate=45](0,0)circle(1);
 \path[name path=l](-3,0)--(3,0);
 \path[name intersections={of=l and c,sort by=l,by={A,B}}];`)
  // A transformed ellipse uses the documented tessellation.
  assert.ok(L.dist(coordinates.A, [-2, 0]) < 0.001)
  assert.ok(L.dist(coordinates.B, [2, 0]) < 0.001)
})
test("TikZ • local name shadows its parent, global name survives a loop", () => {
  const { coordinates } = compile(r`\path[name path=base] (-5,0)--(5,0);
 \path[name path=bar] (0,-1)--(0,1);
 \foreach \i in {1,2}{
  \path[name path local=bar] (\i,-1)--(\i,1);
  \path[name intersections={of=base and bar,by=Y\i}];
  \path[name path global=last] (-\i,-1)--(-\i,1);
 }
 \path[name intersections={of=base and bar,by=Z}];
 \path[name intersections={of=base and last,by=L}];`)
  equal(coordinates.Y1, [1, 0])
  equal(coordinates.Y2, [2, 0])
  equal(coordinates.Z, [0, 0])
  equal(coordinates.L, [-2, 0])
})
test("TikZ • global path replacement supersedes a shadowed binding", () => {
  const { coordinates } = compile(
    orderSource +
      r`\begin{scope}
 \path[name path=wave](1,-1)--(1,1);
 \begin{scope}\path[name path global=wave](2,-1)--(2,1);\end{scope}
 \path[name intersections={of=cross and wave,by=A}];
 \end{scope}
 \path[name intersections={of=cross and wave,by=B}];`,
  )
  equal(coordinates.A, [2, 0])
  equal(coordinates.B, [2, 0])
})
test("TikZ • unknown, escaped or unrelated path names fail at the source statement", () => {
  for (const order of [
    "of=cross and wave,sort by=third",
    "of=cross and wave and wave",
    "of=wave",
    "of=wave and constructor",
    "of=wave and local",
  ]) {
    assert.throws(
      () =>
        compile(
          orderSource +
            r`\begin{scope}\path[name path=local](0,0)--(1,0);\end{scope}
 \path[name intersections={${order},by=K}];`,
        ),
      /TikZ statement at \d+.*Unknown named path/,
    )
  }
})
test("TikZ • path names cannot escape the null-prototype table", () => {
  const { coordinates } = compile(r`\path[name path=__proto__](-2,0)--(3,0);
 \begin{scope}
 \path[name path=constructor](2,-2)--(2,1);
 \path[name intersections={of=__proto__ and constructor,by=X}];
 \end{scope}`)
  equal(coordinates.X, [2, 0])
})

test("TikZ • a reversed arrow leaves the order of the named source path intact", () => {
  const t = compile(
    r`\draw[<-,name path=l](-3,0)--(3,0);\path[name path=c](0,0)circle (2);\path[name intersections={of=c and l,sort by=l,by={A,B}}];`,
  )
  equal(t.items[0].points[0], [3, 0])
  equal(t.coordinates.A, [-2, 0])
  equal(t.coordinates.B, [2, 0])
})
test("TikZ • position on a cubic follows the segment parameter, independently of the pen", () => {
  const { items, coordinates } = compile(r`\draw (0,0) .. controls (0,4) and (2,2) .. (3,0)
 coordinate[pos=.25] (D) node[pos=.75] (N) {$N$};`)
  equal(coordinates.D, [0.328125, 1.96875])
  const c = items.find((p) => p.kind === "path").cubics[0]
  equal(items.find((p) => p.kind === "tex").at, L.cubicAt(c, 0.75))
  assert.ok(L.dist(L.cubicAt(c, 0.25), new L.ArcLengthLUT([c]).pointAt(0.25)) > 0.3)
})
test("TikZ • multiple labels share a two-leg segment clock", () => {
  const { coordinates } = compile(r`\draw (0,0) |- coordinate[pos=.25] (D)
 coordinate[midway] (E) coordinate[pos=.75] (F) (3,1);`)
  equal(coordinates.D, [0, 0.5])
  equal(coordinates.E, [0, 1])
  equal(coordinates.F, [1.5, 1])
})
test("TikZ • in and out looseness set independent handle lengths", () => {
  const c = items(r`\draw (0,0) to[out=90,in=180,looseness=2,in looseness=.5] (3,4);`)[0].cubics[0]
  equal(c[1], [0, -0.3915 * 10])
  equal(c[2], [3 - 0.3915 * 2.5, -4])
})
test("TikZ • reflected scope applies to the local bend and its label", () => {
  const { items, coordinates } = compile(
    r`\draw[xscale=-2,yscale=.5](0,0) to[bend left=30] coordinate[midway] (M) (4,0);`,
  )
  const c = items[0].cubics[0]
  equal(c[1], [-2 * 0.3915 * 4 * Math.cos(Math.PI / 6), -0.3915])
  equal(coordinates.M, [-4, 0.75 * 0.3915])
})
test("TikZ • each edge has its own directed docking and ink", () => {
  const paths = compile(
    r`\coordinate (O) at (0,0); \coordinate (A) at (4,1);
 \coordinate (B) at (-1,-2); \path (O) edge[->,bend left=25,blue] (A) edge[<-,dashed,red] (B);`,
    { ...fixed, draggable: true },
  ).items.filter((p) => p.kind === "path")
  assert.equal(paths.length, 2)
  const [a, b] = paths
  assert.deepEqual(a.dock, { from: "O", to: "A", pad: 8 })
  assert.deepEqual(b.dock, { from: "B", to: "O", pad: 8 })
  assert.deepEqual([a.color, b.color, b.dash], ["cyan", "coral", "7 6"])
  assert.ok(a.cubics?.length && !b.cubics && a.arrow && b.arrow)
  equal(a.points[0], b.points.at(-1))
  equal(b.points[0], [-1, 2])
})
test("TikZ • branches retain the pen, line style and relative base of the parent", () => {
  const p = items(r`\draw[red] (1,1)--++(1,0) edge[dashed,blue,bend left] (3,2) --++(1,0);`)
  assert.equal(p.length, 2)
  assert.deepEqual(p[1].points, [
    [1, -1],
    [2, -1],
    [3, -1],
  ])
  assert.equal(p[1].color, "coral")
  assert.ok(!p[1].dash && !p[1].cubics)
  equal(p[0].points[0], [2, -1])
})
