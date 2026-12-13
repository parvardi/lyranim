// A differential test for the data compiler, independent of the exporter.
// Only the fixed fixtures in this file are ever sent to the TeX process.
import { compileTikz } from "../dist/index.js"
import { mkdtempSync, writeFileSync, rmSync } from "node:fs"
import { execFileSync } from "node:child_process"
import { join } from "node:path"
import { tmpdir } from "node:os"
import assert from "node:assert/strict"
const r = String.raw
const calc = r`\coordinate (B) at (5,1);
\coordinate (P) at (2,-2);
\coordinate (H) at ($(A)!(P)!(B)$);
\coordinate (I) at ($(A)!0.35!90:(B)$);
\coordinate (J) at ($(A)!0.5!-35:(B)$);
\coordinate (K) at ($(A)!5mm!(B)$);
\coordinate (L) at ($(A)!(P)!(B)!.2!(P)$);
\coordinate (M) at ($(A)+2*(P)-(B)$);
\coordinate (N) at (A |- P);
\coordinate (O) at (P -| B);
\coordinate (Q) at (125:1.8);
`
const loop = r`\foreach \id/\x/\y in {X/1/3,Y/2/4,Z/-1/-4}{
  \coordinate (T\id) at (\x,\y);
}
`
const relative = r`\draw (1,1) coordinate (D0)--+(2,1) coordinate (D1)--+(0,1) coordinate (D2)--++(4,0) coordinate (D3)--++(1,1) coordinate (D4);`
const start = r`\coordinate (A) at (-1,2);`
const pictures = [
  [start, calc, loop, relative].join("\n"),
  [
    r`\begin{scope}[shift={(1.5,-2)},rotate=37,scale=.85]`,
    start,
    calc,
    relative,
    r`\end{scope}`,
  ].join("\n"),
  [
    r`\begin{scope}[shift={(1,-2)},rotate=90,xscale=2,yscale=.75]
\coordinate (A) at (1,2);`,
    calc,
    r`\end{scope}`,
  ].join("\n"),
  r`\path[name path=one](-3,-2)--(3,4);
\path[name path=two](-3,4)--(3,-2);
\path[name path=three](0,0) circle (2);
\path[name path=four](2,0) circle (2);
\path[name intersections={of=one and two,by=X}];
\path[name intersections={of=one and three,sort by=one,by={Y,Z}}];
\path[name intersections={of=three and four,sort by=three,by={K,L}}];
\path[name intersections={of=one and three,sort by=three,by={M,N}}];
\path[name intersections={of=three and four,sort by=four,by={U,V}}];`,
  r`\coordinate (O) at (1,-2);
\coordinate (P) at (2,-3);
\begin{scope}[shift={(1,-2)},rotate=90,xscale=2,yscale=.75]
\coordinate (A) at (1,2);
\coordinate (B) at (5,1);
\coordinate (C) at ($(O)!0.35!90:(A)$);
\coordinate (D) at ($(A)!5mm!(P)$);
\coordinate (E) at ($(P)!(B)!(A)$);
\coordinate (F) at ($(A)+(1,-2)$);
\coordinate (G) at (P |- A);
\end{scope}
\coordinate (H) at ($(A)!.5!(P)$);`,
  r`\path[name path=cross](-3,0)--(4,0);
\path[name path=wave](3,-1)--(2,1)--(1,-1)--(-2,1);
\path[name intersections={of=cross and wave,sort by=cross,by={A,B,C}}];
\path[name intersections={of=cross and wave,sort by=wave,by={D,E,F}}];
\begin{scope}[shift={(1.5,1.5)},xscale=-1,rotate=37]
\path[name path=disk](0,0) circle (2);
\path[name intersections={of=cross and disk,sort by=disk,by={G,H}}];
\end{scope}`,
  r`\path[name path=base] (-4,0) -- (4,0);
\path[name path=bar] (-2,-4) -- (-2,4);
\begin{scope}[xshift=1cm]
\path[name path local=bar] (0,-4) -- (0,4);
\path[name intersections={of=base and bar,by=L}];
\path[name path global=shared] (2,-4) -- (2,4);
\end{scope}
\path[name intersections={of=base and bar,by=R}];
\path[name intersections={of=base and shared,by=T}];`,
  r`\draw (0,0) to[bend left=30] coordinate[pos=.25] (A) (4,0);
\draw (0,0) to[bend right=60] coordinate[midway] (B) (3,1);
\draw (0,0) to[out=60,in=180,looseness=1.2] coordinate[pos=.7] (C) (4,1);
\draw (0,0) .. controls (0,4) and (2,2) .. (3,0) coordinate[pos=.25] (D);
\draw (0,0) |- coordinate[midway] (E) coordinate[pos=.75] (F) (3,1);
\draw (0,0) -- (4,3) coordinate[pos=.2] (G);
\begin{scope}[shift={(1.5,-2)},rotate=37,xscale=-.85,yscale=.9]
\draw (0,0) to[bend left=30] coordinate[pos=.25] (H) (4,0);
\draw (0,0) to[bend right=60] coordinate[midway] (I) (3,1);
\draw (0,0) to[out=60,in=180,looseness=1.2] coordinate[pos=.7] (J) (4,1);
\end{scope}`,
  r`\draw (1,2) edge coordinate[midway] (A) (3,4)
 edge[bend right=30] coordinate[pos=.25] (B) (5,2)
 -- coordinate[midway] (C) (1,0) coordinate (D);`,
]
const keys = "A B P H I J K L M N O Q"
const walk = " D0 D1 D2 D3 D4"
const names = [
  keys + " TX TY TZ" + walk,
  keys + walk,
  keys,
  "X Y Z K L M N U V",
  "O P A B C D E F G H",
  "A B C D E F G H",
  "L R T",
  "A B C D E F G H I J",
  "A B C D",
]
assert.equal(names.length, pictures.length)
let native = r`\documentclass{article}
\usepackage{tikz}
\usetikzlibrary{calc,intersections}
\pagestyle{empty}
\newdimen\xpos
\newdimen\ypos
\newcommand{\pointtest}[2]{%
\pgfextractx{\xpos}{\pgfpointanchor{#2}{center}}%
\pgfextracty{\ypos}{\pgfpointanchor{#2}{center}}%
\typeout{NATIVE-#1-#2=\number\xpos,\number\ypos}%
}
\begin{document}
\xpos=1cm
\typeout{UNIT=\number\xpos}
`

const expected = new Map()
for (const [i, code] of pictures.entries()) {
  const { coordinates } = compileTikz(code, {
    animate: false,
    draggable: false,
    origin: [0, 0],
    scale: 1,
  })
  const labels = names[i].split(" ")
  assert.deepEqual(Object.keys(coordinates).sort(), labels.toSorted())
  native += "\\begin{tikzpicture}\n" + code + "\n"
  for (const label of labels) {
    expected.set(i + "-" + label, coordinates[label])
    native += "\\pointtest{" + i + "}{" + label + "}\n"
  }
  native += "\\end{tikzpicture}\\clearpage\n"
}
native += "\\end{document}\n"
const dir = mkdtempSync(join(tmpdir(), "lyranim-coordinates-"))
try {
  writeFileSync(join(dir, "calc.tex"), native)
  const log = execFileSync(
    "pdflatex",
    ["-no-shell-escape", "-interaction=nonstopmode", "-halt-on-error", "calc.tex"],
    { cwd: dir, encoding: "utf8", timeout: 45000 },
  )
  const unit = Number(log.match(/UNIT=(\d+)/)?.[1])
  assert.ok(unit > 0)
  const comparisons = []
  // TeX reports integer scaled points. PGF intersects approximating cubic
  // circles numerically. Allow 0.03 mm on these fixtures (in input space).
  for (const [, key, x, y] of log.matchAll(/NATIVE-(\d+-\w+)=(-?\d+),(-?\d+)/g)) {
    const point = expected.get(key)
    assert.ok(point, "Unknown or duplicate PGF coordinate " + key)
    const pgf = [x / unit, y / unit]
    const cm = Math.hypot(point[0] - pgf[0], point[1] - pgf[1])
    assert.ok(cm <= 0.003, key + " differs by " + cm + " cm (" + point + " vs " + pgf + ")")
    comparisons.push({ key, point, pgf, cm })
    expected.delete(key)
  }
  assert.deepEqual([...expected.keys()], [])
  const maxErrorCm = Math.max(...comparisons.map((d) => d.cm))
  console.log(
    JSON.stringify(
      { pictures: pictures.length, points: comparisons.length, maxErrorCm, comparisons },
      null,
      2,
    ),
  )
} finally {
  rmSync(dir, { recursive: true, force: true })
}
