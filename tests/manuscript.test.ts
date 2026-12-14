import assert from "node:assert/strict"
import { test } from "node:test"
import { readFileSync } from "node:fs"
import { compileTikz, extractFigures, fromTikz, toTikzTex, markup, type Primitive } from "lyranim"

const tex = String.raw
const draw = tex`\draw (0,0)--(1,1);`
const picture = (body = draw) => "\\begin{tikzpicture}\n" + body + "\n\\end{tikzpicture}"
const example = readFileSync("examples/manuscript.tex", "utf8")
const book = extractFigures(example)
const { figures } = book
const paths = (items: Primitive[]) => items.filter((x) => x.kind === "path")
const labels = (items: Primitive[]) => items.flatMap((x) => (x.kind === "tex" ? [x.value] : []))
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-10, a + " ≠ " + b)
test("Manuscript • all four figures, original order, no duplicate axis", () => {
  assert.deepEqual(book.diagnostics, [])
  assert.deepEqual(
    figures.map((x) => x.kind),
    ["tikzpicture", "tikzpicture", "tikzcd", "pgfplots"],
  )
  assert.deepEqual(
    figures.map((x) => x.id),
    ["figure-001", "figure-002", "figure-003", "figure-004"],
  )
  assert.deepEqual(
    figures.map((x) => x.lines),
    [
      { start: 22, end: 36 },
      { start: 46, end: 56 },
      { start: 64, end: 67 },
      { start: 76, end: 82 },
    ],
  )
  assert.deepEqual(
    figures.flatMap((x) => x.diagnostics),
    [],
  )
})
for (const figure of figures) {
  test("Provenance • " + figure.title, () => {
    const { lines, span, original } = figure
    assert.equal(example.slice(span.start, span.end), original)
    assert.equal(
      example
        .split("\n")
        .slice(lines.start - 1, lines.end)
        .join("\n"),
      original,
    )
    assert.doesNotMatch(figure.source, /\\(?:usepackage|newcommand|begin\{document\})/)
  })
  test("Formula round trip • " + figure.title, () => {
    const tape = fromTikz(figure.source, { title: figure.title })
    const values = labels(compileTikz(figure.source).items).sort()
    assert.ok(values.length > 0)
    const frozen = toTikzTex(tape, tape.duration * 1000)
    const math = labels(compileTikz(frozen, { animate: false, draggable: false }).items).sort()
    assert.deepEqual(math, values)
    for (const latex of math) assert.doesNotThrow(() => markup(latex))
  })
}
test("Preamble • styles, constants, mixed-case HTML color and macro in a style", () => {
  const first = compileTikz(figures[0].source),
    second = compileTikz(figures[1].source)
  const [border, guide] = paths(first.items)
  assert.equal(border.width, 3.6)
  assert.equal(border.color, "cyan")
  assert.equal(guide.color, "emerald")
  assert.equal(guide.dash, "7 6")
  assert.equal(paths(second.items).at(-1)?.color, "#B6532C")
  assert.deepEqual(first.coordinates.B, [7, 0])
})
test("Projection • perpendicular with an independently moving apex", () => {
  const { origin, scale, coordinates } = compileTikz(figures[0].source)
  assert.deepEqual(coordinates.H, [2.4, 0])
  const { coordinates: q } = compileTikz(figures[0].source, {
    origin,
    scale,
    points: { P: [origin[0] + scale * 3, origin[1] - scale * 4] },
  })
  near(q.H[0], 3)
  near(q.H[1], 0)
  near(q.P[1], 4)
})
test("Markers • right angle, counter-clockwise sector and quote label", () => {
  const { items } = compileTikz(figures[0].source)
  const [, , square, rim] = paths(items)
  assert.equal(square.points.length, 3)
  assert.ok(rim.points.length > 10)
  assert.ok(rim.points.at(-1)![1] < rim.points[0][1])
  assert.deepEqual(labels(items), ["\\alpha", "A", "B", "P", "H"])
})
test("Cues • inline comments retained without copying unrelated text", () => {
  const t = fromTikz(figures[0].source)
  assert.deepEqual(t.timeline, [
    { id: "triangle", time: 0 },
    { id: "altitude", time: 1.4 },
  ])
})
test("Intersections • sorted points traverse the chord left to right", () => {
  const { U, V } = compileTikz(figures[1].source).coordinates
  const x = Math.sqrt(2.5 ** 2 - 1)
  near(U[0], -x)
  near(V[0], x)
  near(U[1], -1)
  near(V[1], -1)
})
test("Slider • overrides the TeX default and keeps the original range", () => {
  const { sliders } = fromTikz(figures[1].source)
  assert.equal(sliders?.length, 1)
  const { name, value, min, max, step } = sliders![0]
  assert.deepEqual(
    { name, value, min, max, step },
    { name: "turnRatio", value: 0.45, min: 0.25, max: 0.55, step: 0.05 },
  )
})
for (const t of [0.25, 0.35, 0.45, 0.55]) {
  test("calc • rotation and scale from two intersections at " + t, () => {
    const { U, V, C } = compileTikz(figures[1].source, { params: { turnRatio: t } }).coordinates
    const a = (55 * Math.PI) / 180
    near(C[0], U[0] + t * (V[0] - U[0]) * Math.cos(a))
    near(C[1], U[1] + t * (V[0] - U[0]) * Math.sin(a))
  })
}
test("tikz-cd • commuting square preserves grid, arrows and labels", () => {
  const { items, coordinates } = compileTikz(figures[2].source)
  assert.equal(paths(items).filter((p) => p.arrow).length, 4)
  assert.deepEqual(labels(items), ["A", "B", "A'", "B'", "f", "u", "v", "g"])
  assert.equal(coordinates["cd-1-1"][0], coordinates["cd-2-1"][0])
  assert.equal(coordinates["cd-2-1"][1], coordinates["cd-2-2"][1])
})
test("pgfplots • retains Gaussian path, measured axes and point samples", () => {
  const { items } = compileTikz(figures[3].source)
  assert.ok(labels(items).includes("f(x)"))
  assert.ok(paths(items).some((p) => p.points.length >= 64))
  assert.equal(items.filter((i) => i.kind === "dot").length, 3)
})
test("Bare axis • exactly one pgfplots figure outside tikzpicture", () => {
  const s = figures[3].original.match(/\\begin\{axis\}[\s\S]*?\\end\{axis\}/)![0]
  const [f] = extractFigures(s).figures
  assert.equal(f.kind, "pgfplots")
  assert.deepEqual(
    labels(compileTikz(f.source).items),
    labels(compileTikz(figures[3].source).items),
  )
})
for (const [name, surround] of Object.entries({
  "percent comment": "% " + picture().replaceAll("\n", " "),
  "inline verb": "\\verb|" + picture().replaceAll("\n", " ") + "|",
  verbatim: "\\begin{verbatim}" + picture() + "\\end{verbatim}",
  minted: "\\begin{minted}{tex}" + picture() + "\\end{minted}",
  "false branch": "\\iffalse\n" + picture() + "\\fi",
  listing: "\\begin{lstlisting}" + picture() + "\\end{lstlisting}",
  "macro body": "\\newcommand{\\inert}{" + picture() + "}",
})) {
  test("Literal regions • " + name, () => {
    const input = (
      "π 🪐\n" +
      surround +
      "\n" +
      picture() +
      "\n\\end{document}\n" +
      picture()
    ).replaceAll("\n", "\r\n")
    const { figures } = extractFigures(input)
    assert.equal(figures.length, 1)
    const [f] = figures
    assert.equal(f.span.start, input.indexOf("\\begin{tikzpicture}", surround.length + 5))
    assert.equal(f.original, picture().replaceAll("\n", "\r\n"))
    assert.equal(f.lines.start, input.slice(0, f.span.start).split("\n").length)
  })
}
test("Captions • explicit title wins over optional list entry and full caption", () => {
  const wrap =
    "\\begin{figure*}\n% @title Exact title\n" +
    picture() +
    "\\caption[Short]{Long {caption}}\n\\end{figure*}"
  assert.equal(extractFigures(wrap).figures[0].title, "Exact title")
  assert.equal(
    extractFigures(wrap.replace("% @title Exact title\n", "")).figures[0].title,
    "Long {caption}",
  )
})
test("Named macros • definitions take effect in document order", () => {
  const shape = picture(tex`\coordinate (A) at (\sizeX,0);\draw (A)--(0,1);`)
  const s =
    tex`\newcommand*\base{3}\newcommand{\sizeX}{\base}` +
    shape +
    tex`\renewcommand{\base}{5}\providecommand\base{8}` +
    shape
  assert.deepEqual(
    extractFigures(s).figures.map((f) => compileTikz(f.source).coordinates.A),
    [
      [3, 0],
      [5, 0],
    ],
  )
})
for (const [model, value, expected] of [
  ["RGB", "18,52,86", "#123456"],
  ["rgb", "1,0.5,0", "#ff8000"],
  ["HTML", "79a357", "#79a357"],
]) {
  test("Preamble color model • " + model, () => {
    const s =
      "\\definecolor{Ink}{" + model + "}{" + value + "}" + picture("\\draw[draw=Ink] (0,0)--(1,1);")
    assert.equal(paths(compileTikz(extractFigures(s).figures[0].source).items)[0].color, expected)
  })
}
const abc = tex`\coordinate (A) at (2,0);\coordinate (B) at (0,0);\coordinate (C) at (0,2);`
test("Inline pic • filled sector and boundary are distinct paths, quoted math contains equality", () => {
  const s = picture(
    abc + tex`\draw (A)--(B)--(C) pic[draw,fill=blue,"$x=1$",angle radius=5mm] {angle=A--B--C};`,
  )
  const { items } = compileTikz(s)
  const list = paths(items)
  assert.ok(list.some((x) => x.fill === "cyan" && x.closed && x.width === 0))
  assert.ok(list.some((x) => !x.fill && x.points.length > 3))
  assert.deepEqual(labels(items), ["x=1"])
})
test("Literal regions inside a picture do not produce extra geometry or cues", () => {
  const f = extractFigures(picture("\\iffalse\n% @cue(fake)\n" + draw + "\\fi\n" + draw)).figures[0]
  assert.equal(paths(compileTikz(f.source).items).length, 1)
  assert.equal(fromTikz(f.source).timeline, undefined)
})
const customMark = tex`\newcommand{\DotAt}[1]{\fill (#1,0) circle (2pt);}`
for (const [name, definitions, use, pattern] of [
  ["parameterized", customMark, tex`\DotAt{4}`, /DotAt/],
  ["alias", customMark + tex`\newcommand{\markfour}{\DotAt{4}}`, tex`\markfour`, /DotAt/],
  ["recursive", tex`\newcommand{\a}{\b}\newcommand{\b}{\a}`, tex`\a`, /Recursive/],
] as const)
  test("Manuscript line • " + name + " reports the invocation through CRLF and comments", () => {
    const lines = [
      definitions,
      tex`\tikzset{side/.style={blue, thick}}`,
      "% @title A chord",
      "% @slider t 0 1 0.01 0.5",
      "\\begin",
      "  {tikzpicture}",
      "% 𝒜 " + use,
      draw,
      "  " + use,
      "\\end{tikzpicture}",
      picture(),
    ]
    const [bad, good] = extractFigures(lines.join("\r\n")).figures
    assert.equal(bad.diagnostics.length, 1)
    assert.match(bad.diagnostics[0].message, pattern)
    assert.equal(bad.diagnostics[0].line, 9)
    assert.deepEqual(good.diagnostics, [])
  })
test("Manuscript line • a macro in a multiline style points back to the preamble", () => {
  const source = [
    tex`\newcommand{\tone}[1]{#1}`,
    "\\tikzset   {",
    "",
    "  side/.style={thick,",
    "    draw=\\tone{blue}}}",
    picture("\\draw[side] (0,0)--(1,1);"),
  ].join("\n")
  const [d] = extractFigures(source).figures[0].diagnostics
  assert.equal(d.line, 5)
  assert.match(d.message, /tone/)
})
test("Manuscript line • a preceding literal expansion does not shift a later diagnostic", () => {
  const source = [
    customMark,
    tex`\newcommand{\labelText}{one`,
    "two}",
    "\\begin{tikzpicture}",
    "\\node at (0,0) {\\labelText};",
    "\\DotAt{4}",
    "\\end{tikzpicture}",
  ].join("\n")
  assert.equal(extractFigures(source).figures[0].diagnostics[0].line, 6)
})
for (const [name, s, pattern] of [
  [
    "parameterized macro",
    tex`\newcommand{\n}[1]{#1}` + picture(tex`\draw (\n{1},1)--(2,2);`),
    /parameterized/,
  ],
  ["recursive macro", tex`\newcommand{\n}{\n}` + picture(tex`\draw (\n,1)--(2,2);`), /Recursive/],
  ["file operation", tex`\newcommand{\unsafe}{\input{file}}` + picture("\\unsafe"), /non-literal/],
  ["unmatched closing", picture() + "\\end{axis}", /Unexpected end/],
  ["empty manuscript", "No figures", /No TikZ/],
  ["truncated", "\\begin{tikzpicture}" + draw, /Missing end/],
  ["wrong close", "\\begin{tikzcd}\\end{axis}", /Mismatched/],
  ["nested picture", picture(picture()), /Nested/],
  ["mixed axis and drawing", picture("\\begin{axis}\\end{axis}" + draw), /outside/],
  ["multiple axes", picture("\\begin{axis}\\end{axis}".repeat(2)), /multiple/],
  ["unknown color space", "\\definecolor{x}{cmyk}{0,1,0,1}" + picture(), /color model/],
] as const)
  test("Diagnostic • " + name, () => {
    const { diagnostics, figures } = extractFigures(s)
    assert.ok(
      [...diagnostics, ...figures.flatMap((f) => f.diagnostics)].some(
        (d) => pattern.test(d.message) && d.line > 0,
      ),
    )
  })
for (const [name, body, pattern] of [
  ["unexpanded style", tex`\draw[\mystyle] (A)--(B);`, /Unsupported style macro/],
  ["unsupported command", "\\mystery{A};", /Unsupported TikZ command/],
  ["angle shape", "\\pic {ellipse=A--B--C};", /Unsupported TikZ pic/],
  ["missing coordinate", "\\pic {angle=A--B--D};", /three named/],
  ["zero radius", "\\pic[angle radius=0] {angle=A--B--C};", /Degenerate/],
  ["coincident rays", "\\pic {angle=B--B--C};", /Degenerate/],
  ["file read", "\\input{foo}", /Unsafe/],
] as const)
  test("Compilation diagnostic • " + name, () => {
    const [f] = extractFigures(picture(abc + body)).figures
    assert.throws(() => fromTikz(f.source), pattern)
  })
