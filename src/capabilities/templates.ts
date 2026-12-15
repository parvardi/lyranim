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
export const constructions: StudioTemplate[] = [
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
