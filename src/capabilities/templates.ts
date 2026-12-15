import { type XY, mix, round, arc } from "../math.js"
import { barriers, solveConfiguration } from "../layout/index.js"
import { DPTable, TreeStepDiff, type Tree, type StepSource } from "../discrete/steps.js"
import { TheoremStage } from "../proof/index.js"
import { Locus } from "../locus.js"
import { type Redraw, type Item, type Primitive, text, tex, path, dotAt } from "../tape.js"
import type { Constructive } from "../models.js"
import type { LyranimTapeV1 } from "../tape.js"
import type { StudioTemplate } from "./index.js"

// Each source opens on its own, without the showcase or a host application.
function board(
  title: string,
  formula: string,
  hint: string,
  spec: Constructive,
  scale = 171,
): StudioTemplate {
  const id = spec.type === "olympiad" ? spec.construction : spec.type
  const tape: LyranimTapeV1 = {
    version: 1,
    title,
    duration: 6,
    sliders: [{ name: "u", min: 0, max: 1, step: 0.02, value: 0 }],
    blocks: [
      {
        id,
        start: 0,
        height: 540,
        items: [
          {
            kind: "model",
            model: {
              ...spec,
              center: [306, id === "inequality" ? 366 : 280],
              scale,
              timing: { start: 0, duration: 6, ease: "linear" },
              slider: "u",
            },
          },
          { kind: "text", value: title, at: [730, 184], size: 28, family: "serif" },
          {
            kind: "tex",
            value: formula,
            at: [730, 258],
            size: id === "cyclic" ? 24 : 28,
            color: "amber",
          },
          { kind: "text", value: hint, at: [730, 340], size: 18, color: "muted" },
        ],
      },
    ],
  }
  return {
    id,
    title,
    lang: "tape",
    domain: id === "lattice" ? "linear" : id === "inequality" ? "calculus" : "geometry",
    source: JSON.stringify(tape),
  }
}
function tikz(
  id: string,
  title: string,
  source: string,
  domain: StudioTemplate["domain"] = "geometry",
): StudioTemplate {
  return { id, title, domain, lang: "tikz", source }
}

export function study(
  id: string,
  title: string,
  block: Omit<Partial<LyranimTapeV1["blocks"][number]>, "items"> & {
    items: (Item | { kind: "redraw"; steps: StepSource })[]
  },
  duration: number,
  domain: StudioTemplate["domain"] = "linear",
  sliders?: LyranimTapeV1["sliders"],
): StudioTemplate {
  const tape = {
    version: 1,
    title,
    duration,
    blocks: [{ id, start: 0, height: 540, ...block }],
    sliders,
  }
  return { id, title, lang: "tape", domain, source: JSON.stringify(tape) }
}

function labelled(): StudioTemplate {
  const [a, b, c]: XY[] = [
    [237, 91],
    [96, 420],
    [520, 364],
  ]
  const points: XY[] = [a, b, c, mix(b, c, 0.5), mix(c, a, 0.5), mix(a, b, 0.5), [853 / 3, 875 / 3]]
  const segments = [
    ...barriers([a, b, c], 3, true),
    ...points.slice(0, 3).map((p, i) => ({ a: p, b: points[3 + i], radius: 1.5 })),
  ]
  const solution = solveConfiguration({
    labels: points.map((anchor) => ({ anchor, w: 31, h: 38 })),
    ink: segments,
    fixed: [{ x: 565, y: 84, w: 365, h: 360 }],
  })
  if (solution.violations.length) throw Error("Unresolved median labels")
  const pos = (p: XY): XY => [round(p[0]), round(p[1])]
  const items: Primitive[] = [
    text("Triangle medians", [735, 165], { family: "serif", size: 33 }),
    tex("AG:GD=2:1", [735, 261], { size: 36, color: "amber" }),
    text("D is the midpoint of BC.", [735, 349], { size: 23 }),
    ...solution.ink.map(({ a, b }, i) =>
      path([pos(a), pos(b)], { color: i < 3 ? "cyan" : "muted", width: 3 }),
    ),
  ]
  solution.boxes.forEach(({ x, y, w, h }, i) =>
    items.push(
      dotAt(pos(solution.anchors[i]), { color: i === 6 ? "amber" : "cyan" }),
      tex("ABCDEFG"[i], pos([x + w / 2, y + h / 2]), {
        size: 30,
        color: i === 6 ? "amber" : "ink",
        effects: [{ kind: "write", duration: 0.45, start: 0.55 * i }],
      }),
    ),
  )
  return study("fit-labels", "Fitting seven point labels", { items }, 4.5, "geometry")
}
function chords(): StudioTemplate {
  const title = "Radius along a chord"
  const tape = Locus({
    title,
    points: [
      [-1, 0],
      [0, 1],
      [1, 0],
    ],
    label: "P",
    duration: 8,
    center: [286, 372],
    scale: 197,
    meter: { target: 1, tolerance: 0.1, at: [714, 273] },
  })
  tape.blocks[0].items.push(
    path(
      arc([286, 372], 197, -Math.PI, Math.PI, 32).map(([x, y]): XY => [
        Math.round(x),
        Math.round(y),
      ]),
      { width: 1.8, color: "muted", dash: "4 6" },
    ),
    dotAt([286, 372], { color: "muted" }),
    tex("O", [286, 411]),
    text(title, [714, 134], { family: "serif", size: 32 }),
    tex("\\Delta=OP-1", [714, 201], { size: 28 }),
    text("Drag P along the chords.", [714, 363], { size: 25 }),
  )
  return { id: "locus", title, domain: "geometry", lang: "tape", source: JSON.stringify(tape) }
}
function steps(id: string, title: string, data: StepSource, caption: Primitive) {
  // Check the snapshots at build time. Keep the table values / node IDs
  // editable in Studio instead of copying the strokes into each frame.
  const track: Redraw =
    "tables" in data ? DPTable(data.tables, data) : TreeStepDiff(data.trees, data)
  return study(
    id,
    title,
    {
      items: [
        { kind: "redraw", steps: data },
        text(title, [480, 74], { size: 36, family: "serif" }),
        caption,
      ],
    },
    track.timing.duration,
    "linear",
    [{ name: "step", min: 0, max: track.frames.length - 1, step: 1, value: 0 }],
  )
}
function routes() {
  const rows: (number | null)[][] = [
    [1, 1, 1, 1],
    [1, null, null, null],
    [1, null, null, null],
  ]
  const snapshots = [structuredClone(rows)]
  for (let i = 1; i < 3; i++)
    for (let j = 1; j < 4; j++) {
      rows[i][j] = rows[i - 1][j]! + rows[i][j - 1]!
      snapshots.push(structuredClone(rows))
    }
  return steps(
    "dp",
    "Counting grid paths",
    { tables: snapshots, slider: "step", cell: [111, 78] },
    tex("N_{i,j}=N_{i-1,j}+N_{i,j-1}", [480, 455], { size: 31, color: "cyan" }),
  )
}
function rotation() {
  const root: Tree = [
    { id: "2", at: [310, 160] },
    { id: "3", at: [480, 270], parent: "2" },
  ]
  const third: Tree[number] = { id: "4", parent: "3", at: [650, 380] }
  return steps(
    "tree-steps",
    "A left rotation",
    {
      trees: [
        root,
        [...root, third],
        [
          { id: "3", at: [480, 160] },
          { id: "2", at: [310, 306], parent: "3" },
          { ...third, at: [650, 306] },
        ],
      ],
      interval: 1.5,
      slider: "step",
    },
    text("Double rims mark a change.", [480, 465], { size: 24 }),
  )
}

function consecutive() {
  const title = "Consecutive factors"
  const step = (start: number) => [{ kind: "write" as const, start, duration: 0.7 }]
  return study(
    "theorem",
    title,
    {
      items: [
        ...TheoremStage({
          badge: "NUMBER THEORY",
          title,
          givens: ["n\\in\\mathbb{Z}"],
          goal: "2\\mid(n^2-n)",
          qedSeal: { at: 8.3 },
        }),
        tex("n^2-n=n(n-1)", [480, 176], { size: 42, effects: step(3.4) }),
        text("One of two consecutive integers is even.", [480, 286], {
          family: "serif",
          size: 32,
          effects: step(4.95),
        }),
        tex("2\\mid n(n-1)", [480, 396], { size: 42, color: "emerald", effects: step(6.9) }),
      ],
    },
    9.5,
    "proof",
  )
}

export const constructions: StudioTemplate[] = [
  consecutive(),
  chords(),
  labelled(),
  routes(),
  rotation(),
  study(
    "inset",
    "A moving magnifier",
    {
      loupe: {
        at: [745, 230],
        radius: 142,
        start: 0,
        center: [210, 300],
        zoom: 3,
        track: [{ center: [432, 250], zoom: 4, start: 0, duration: 4 }],
      },
      items: [
        {
          kind: "path",
          points: [
            [98, 300],
            [340, 300],
            [432, 250],
            [485, 310],
          ],
          color: "cyan",
          width: 3,
        },
        { kind: "dot", at: [432, 250], radius: 4, color: "amber" },
        { kind: "text", value: "Follow the corner", at: [290, 140], family: "serif", size: 34 },
        {
          kind: "tex",
          value: "3\\times\\;\\to\\;4\\times",
          at: [745, 438],
          color: "amber",
          size: 26,
        },
      ],
    },
    4,
    "geometry",
  ),
  study(
    "shear",
    "Area under a shear",
    {
      items: [
        {
          kind: "path",
          points: [
            [360, 170],
            [560, 170],
            [560, 370],
            [360, 370],
          ],
          closed: true,
          fill: "cyan",
          fillOpacity: 0.25,
          color: "cyan",
          effects: [
            {
              kind: "morph",
              pointwise: true,
              to: [
                {
                  points: [
                    [460, 170],
                    [660, 170],
                    [460, 370],
                    [260, 370],
                  ],
                  closed: true,
                },
              ],
              start: 0,
              duration: 3,
            },
          ],
        },
        { kind: "tex", value: "(x,y)\\mapsto (x+y,y)", at: [480, 80], size: 30 },
        { kind: "tex", value: "\\det A=1", at: [480, 451], color: "amber", size: 28 },
      ],
    },
    3,
  ),

  tikz(
    "tkz-center",
    "The circumcenter",
    String.raw`\begin{tikzpicture}
\tkzDefPoints{0/0/A,5/0/B,2/3/C}
\tkzDefTriangleCenter[circum](A,B,C)\tkzGetPoint{O}
\tkzDrawPolygon[thick](A,B,C)
\tkzDrawCircle[blue](O,A)
\tkzDrawPoints(O)
\tkzLabelPoints[below](A,B,O)
\tkzLabelPoints[above](C)
\end{tikzpicture}`,
  ),
  tikz(
    "tkz-signs",
    "The minimum of a parabola",
    String.raw`\begin{tikzpicture}
\tkzTabInit[lgt=1.8,espcl=3,deltacl=.7]{$x$/1,$f'(x)$/1,$f(x)$/2}{$-2$,$0$,$2$}
\tkzTabLine{,-,z,+,}
\tkzTabVar{+/$4$,-/$0$,+/$4$}
\end{tikzpicture}`,
    "calculus",
  ),
  tikz(
    "plots-band",
    "Between two parabolas",
    String.raw`\begin{tikzpicture}
\begin{axis}[width=8cm,height=4cm,scale only axis,xmin=-1,xmax=1,ymin=0,ymax=2,domain=-1:1,samples=41]
\addplot[blue,name path=u] {2-x^2};
\addplot[red,name path=v] {x^2};
\addplot[blue,fill opacity=.18] fill between[of=u and v];
\end{axis}
\end{tikzpicture}`,
    "calculus",
  ),
  tikz(
    "forest-split",
    "Binary subdivision",
    String.raw`\begin{forest}
for tree={l=1.5cm,s sep=1cm,minimum size=1cm}
[$8$ [$4$ [$2$] [$2$]] [$4$ [$2$] [$2$]]]
\end{forest}`,
    "proof",
  ),
  tikz(
    "braid-sign",
    "Opposite braid generators",
    String.raw`\begin{tikzpicture}
\pic[draw,braid/number of strands=3] (b) {braid={s_1 s_2^{-1}}};
\end{tikzpicture}`,
  ),
  tikz(
    "bell",
    "Prepare a Bell pair",
    String.raw`\begin{quantikz}
\lstick{$|0\rangle$} & \gate{H} & \ctrl{1} & \meter{} \\
\lstick{$|0\rangle$} & \qw & \targ{} & \meter{}
\end{quantikz}`,
    "linear",
  ),
  tikz("tableau", "Filling a Young diagram", String.raw`\young(124,35,6)`, "linear"),
  tikz(
    "states",
    "Parity of a binary word",
    String.raw`\begin{tikzpicture}[on grid,node distance=4cm,minimum size=1.2cm]
\node[state,initial,accepting] (p) at (0,0) {$p$};
\node[state,right=of p] (q) {$q$};
\path[->] (p) edge[bend left] node[above] {$1$} (q) edge[loop above] node {$0$} ()
          (q) edge[bend left] node[below] {$1$} (p) edge[loop above] node {$0$} ();
\end{tikzpicture}`,
    "proof",
  ),
  board("The Euler line", "OG:GH=1:2", "Vary u to move A and compare OG and GH.", {
    type: "olympiad",
    construction: "euler",
  }),
  board("Concurrent symmedians", "K=(a^2:b^2:c^2)", "The weights use opposite sides.", {
    type: "olympiad",
    construction: "symmedian",
  }),
  board("Three radical axes", "P_1(R)=P_2(R)=P_3(R)", "Vary the radius of the cyan circle.", {
    type: "olympiad",
    construction: "radical",
  }),
  board("Inverse point pairs", "OP\\cdot OP'=r^2", "Watch the points exchange places.", {
    type: "olympiad",
    construction: "inversion",
  }),
  board("Cyclic quadrilateral", "AC\\cdot BD=AB\\cdot CD+AD\\cdot BC", "Drag A along the circle.", {
    type: "olympiad",
    construction: "cyclic",
    handle: "A",
  }),
  board(
    "Convex quadrilateral",
    "AC\\cap BD\\ne\\varnothing",
    "Drag A to test the convexity constraint.",
    { type: "olympiad", construction: "convex", handle: "A" },
  ),
  board(
    "Bounding a function",
    "|x|\\le 1+x^2/4",
    "Straight segments join five samples.",
    {
      type: "inequality",
      samples: [
        [-2, 2, 2],
        [-1, 1, 1.25],
        [0, 0, 1],
        [1, 1, 1.25],
        [2, 2, 2],
      ],
    },
    100,
  ),
  board(
    "Divisors and residues",
    "d\\mid 12,\\quad d\\mid r",
    "Gold marks the common divisors.",
    { type: "lattice", modulus: 12 },
    78,
  ),
  {
    id: "cyclic-angle",
    title: "An inscribed angle",
    lang: "tikz",
    domain: "geometry",
    source: String.raw`% @slider t 40 140 5 90
\begin{tikzpicture}
\coordinate (A) at (\t:2);
\coordinate (B) at (210:2);
\coordinate (C) at (330:2);
\draw[thick,cyan] (0,0) circle (2);
\draw[orange,thick] (B)--(A)--(C)--cycle;
\draw[dashed] (B)--(0,0)--(C);
\end{tikzpicture}`,
  },
]
