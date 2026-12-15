/**
 * Machine-readable engine contract for downstream hosts such as Lyran.AI.
 *
 * The catalogue is plain data. Every public runtime export of every subpath
 * is listed in exactly one entry, and every tape item kind, effect kind and
 * model type is linked to an entry. `tests/capabilities.test.mjs` derives
 * those sets from the compiled modules and the source and fails when a new
 * export or kind has no entry. `dist/capabilities.json` is the same object
 * serialized at compile time with the package version.
 */

import { constructions } from "./templates.js"
declare const __LYRANIM_VERSION__: string | undefined

export type LyranimModule =
  | "lyranim/adapters/lyran-ai-v6"
  | "lyranim/author"
  | "lyranim/complex"
  | "lyranim/discrete"
  | "lyranim/easing"
  | "lyranim/element"
  | "lyranim/geometry"
  | "lyranim/graphing"
  | "lyranim/layout"
  | "lyranim/manim"
  | "lyranim/math"
  | "lyranim/models"
  | "lyranim/morph"
  | "lyranim/player"
  | "lyranim/proof"
  | "lyranim/science"
  | "lyranim/spatial3d"
  | "lyranim/tape"
  | "lyranim/tex"
  | "lyranim/tikz"
  | "lyranim/web"
  | "lyranim/capabilities"

/**
 * A unit of functionality. `tape` links it to the declarative JSON format.
 * `signatures` gives the call signature of single-construction functions in
 * TypeScript notation over the engine types XY, Circle, Line and Camera, so a
 * host can call them without reading declarations. `aliases` lists other
 * names of a construction, such as British spellings.
 */
export type CapabilityEntry = {
  readonly id: string
  readonly module: LyranimModule
  readonly exports: readonly string[]
  readonly summary: string
  readonly tape?: { readonly item?: string; readonly effect?: string; readonly model?: string }
  readonly titles?: Readonly<Record<string, string>>
  readonly signatures?: Readonly<Record<string, string>>
  readonly aliases?: Readonly<Record<string, readonly string[]>>
}
export type LinterRule = {
  readonly id: string
  readonly severity: "error"
  readonly summary: string
  readonly threshold?: number
}
export type StudioTemplate = {
  readonly id: string
  readonly title: string
  readonly domain: "starter" | "calculus" | "complex" | "geometry" | "linear" | "spatial" | "proof"
  readonly source?: string
  readonly lang: "ts" | "tikz" | "dsl" | "tape"
}
/** A JSON Schema (2020-12 subset) fragment describing one tool input. */
export type JSONSchema = {
  readonly type?: "object" | "string" | "number" | "integer" | "boolean" | "array"
  readonly description?: string
  readonly anyOf?: readonly JSONSchema[]
  readonly properties?: Readonly<Record<string, JSONSchema>>
  readonly required?: readonly string[]
  readonly additionalProperties?: boolean
  readonly items?: JSONSchema
  readonly enum?: readonly (string | number)[]
  readonly minimum?: number
  readonly maximum?: number
  readonly exclusiveMinimum?: number
  readonly minItems?: number
  readonly maxItems?: number
  readonly maxLength?: number
  readonly pattern?: string
}
export type MCPToolSchema = {
  readonly name: string
  readonly module: LyranimModule
  readonly export: string
  readonly description: string
  readonly inputSchema: JSONSchema & { readonly type: "object" }
}
export type TikzSupport = {
  readonly entries: readonly CapabilityEntry[]
  readonly environments: readonly string[]
  readonly commands: readonly string[]
  readonly operations: readonly string[]
  readonly libraries: readonly string[]
  readonly coordinateSystems: readonly string[]
  readonly styles: readonly string[]
  readonly macros: readonly string[]
  readonly directives: readonly string[]
  readonly manuscriptEnvironments: readonly string[]
}
export type LyranimCapabilities = {
  readonly schemaVersion: 1
  readonly package: "lyranim"
  readonly engineVersion: string
  readonly permalinkCodecVersion: 1
  readonly permalinkCodec: {
    readonly prefix: "#scene="
    readonly compression: "deflate"
    readonly encoding: "base64url"
    readonly maxInflatedBytes: number
    readonly fields: readonly string[]
  }
  readonly tapeVersion: 1
  readonly logicalSize: readonly [960, 540]
  readonly themes: readonly string[]
  readonly primitives: readonly CapabilityEntry[]
  readonly proofWidgets: readonly CapabilityEntry[]
  readonly scienceWidgets: readonly CapabilityEntry[]
  readonly geometryModes: readonly CapabilityEntry[]
  readonly tikzSupport: TikzSupport
  readonly narrationFeatures: readonly CapabilityEntry[]
  readonly utilities: readonly CapabilityEntry[]
  readonly linterRules: readonly LinterRule[]
  readonly studioTemplates: readonly StudioTemplate[]
  readonly mcpToolSchemas: readonly MCPToolSchema[]
}

type Row = [id: string, exports: string, summary: string, tape?: CapabilityEntry["tape"]]
/** Compact source rows. Export lists are space separated. */
const rows = (module: LyranimModule, list: Row[]): CapabilityEntry[] =>
  list.map(([id, names, summary, tape]) => ({
    id,
    module,
    exports: names ? names.split(" ") : [],
    summary,
    ...(tape ? { tape } : {}),
  }))

const scenes = ["MovingCameraScene", "ZoomedScene", "LinearTransformationScene"]
const updates = ["addUpdater", "add_updater", "always_redraw"]
function manim(id: string, summary: string, signatures: Record<string, string>): CapabilityEntry {
  return {
    id: "manim:" + id,
    module: "lyranim/manim",
    exports: Object.keys(signatures),
    summary,
    signatures,
  }
}
const primitives: CapabilityEntry[] = [
  manim(
    "scenes",
    "Camera tracks, inset loupes and matrix animations",
    Object.fromEntries(scenes.map((n) => [n, "new (title: string) => " + n])),
  ),
  manim("redraw", "Compile tracker callbacks to seekable frames", {
    ValueTracker: "new (value: number, name?: string) => ValueTracker",
    ...Object.fromEntries(
      [...updates, "alwaysRedraw"].map((n) => [
        n,
        n.startsWith("add")
          ? "(item: Primitive, tracker: ValueTracker, to: number, update: Update, options?: RedrawOptions) => Animation"
          : "(tracker: ValueTracker, to: number, draw: Draw, options?: RedrawOptions) => Animation",
      ]),
    ),
  }),
  manim(
    "regions",
    "Boolean operations on closed contours",
    Object.fromEntries(
      ["Union", "Intersection", "Difference", "Exclusion"].map((n) => [
        n,
        "(left: Region, right: Region, style?: BooleanStyle) => Array<Path>",
      ]),
    ),
  ),
  manim("display", "Measurements, signed bars and code line focus", {
    DecimalNumber: "(value: number, options?: DecimalOptions) => TextItem",
    BraceBetweenPoints: "(a: XY, b: XY, options?: BraceOptions) => Path",
    BarChart: "(values: Array<number>, options?: BarOptions) => Array<Primitive>",
    Code: "(source: string, options?: CodeOptions) => Array<TextItem>",
  }),
  ...rows("lyranim/tape", [
    [
      "item:path",
      "path ring drawnPath pathsAt",
      "Stroked or filled polyline/cubic path",
      { item: "path" },
    ],
    ["item:dot", "dotAt", "Point marker, optionally draggable", { item: "dot" }],
    ["item:tex", "tex label", "Selectable KaTeX formula", { item: "tex" }],
    ["item:text", "text", "Plain selectable text", { item: "text" }],
    ["item:arrow", "connect", "Docked arrow between two ids", { item: "arrow" }],
    ["item:model", "model", "Typed live construction expanded at playback", { item: "model" }],
    ["tape:parse", "parseTape tapeBytes", "Validate a v1 tape and measure its size"],
    ["tape:timing", "atTime progress arcMix redrawFrame", "Seekable timing evaluation"],
    ["tape:themes", "themes resolve", "Two-theme palette resolution"],
  ]),
  ...rows("lyranim/author", [
    ["effect:write", "Write", "Write a formula or text", { effect: "write" }],
    ["effect:create", "Create", "Draw a path with constant speed", { effect: "create" }],
    ["effect:fade", "FadeOut", "Fade an item out", { effect: "fade" }],
    ["effect:indicate", "Indicate", "Pulse an item", { effect: "indicate" }],
    ["effect:move", "MoveTo", "Move an item to a point", { effect: "move" }],
    ["effect:along", "MoveAlongPath", "Move an item along a route", { effect: "along" }],
    ["effect:morph", "MorphPath MorphShape", "Optical path morph", { effect: "morph" }],
    [
      "effect:match",
      "TransformMatchingTex",
      "Match equal TeX terms between formulas",
      { effect: "match" },
    ],
    ["effect:cancel", "Cancel", "Strike out TeX terms by id", { effect: "cancel" }],
    [
      "item:redraw",
      "alwaysRedraw",
      "Sampled frames driven by a slider or time",
      { item: "redraw" },
    ],
    ["author:compose", "AnimationGroup LaggedStart Succession play wait", "Compose animations"],
    [
      "author:scene",
      ["scene block focus ValueTracker", ...scenes, ...updates].join(" "),
      "Generator-based scene authoring",
    ],
  ]),
  ...rows("lyranim/element", [
    ["element:lyranim-player", "defineLyranim", "<lyranim-player> custom element"],
  ]),
  {
    id: "player:poster",
    module: "lyranim/player" as const,
    exports: ["renderPosterSvg"],
    summary: "Deterministic hero SVG",
    signatures: { renderPosterSvg: "(tape: LyranimTapeV1, options?: PosterOptions) => string" },
  },
  ...rows("lyranim/player", [
    ["player:mount", "player", "Mount a cinema/classroom player"],
    ["player:export", "toSVG worksheet", "Static SVG frames and printable worksheets"],
  ]),
  ...rows("lyranim/web", [
    ["web:permalink", "encodeScene decodeScene", "Versioned #scene= permalink codec"],
    ["web:autoload", "autoload readFence", "Convert ```lyranim fences in documents"],
  ]),
  ...rows("lyranim/adapters/lyran-ai-v6", [
    [
      "item:legacy",
      "adaptTape fromLyranV6 legacyWords portableTikz sliders",
      "Lyran.AI v6 vector tape adapter",
      { item: "legacy" },
    ],
  ]),
  ...rows("lyranim/tex", [
    [
      "tex:typeset",
      "formula markup typeset texTree terms matches logicalBox instrument",
      "Bounded KaTeX typesetting and term trees",
    ],
    ["tex:diff", "diffTex copyTex underbrace", "Term diffs, copy behaviour and braces"],
    ["tex:outline", "glyphContours texContours", "Glyph outlines for morphs"],
  ]),
  ...rows("lyranim/morph", [
    [
      "morph:optical",
      "opticalMorph morphComponents cyclicAlignment geometryOf signedArea",
      "Component-matched optical morphing",
    ],
  ]),
  {
    id: "layout:configuration",
    module: "lyranim/layout",
    exports: ["solveConfiguration"],
    summary: "Fit labelled geometry to a phone viewport",
    signatures: {
      solveConfiguration: "(frame: TemporalFrame, options?: ConfigurationOptions) => Configuration",
    },
  },
  {
    id: "layout:cvd",
    module: "lyranim/layout",
    exports: ["cvdContrast"],
    summary: "Contrast for deuteranopia and protanopia",
    signatures: { cvdContrast: "(foreground: Hex, background: Hex) => CvdContrast" },
  },
  ...rows("lyranim/layout", [
    [
      "layout:collisions",
      "collisions barriers boxAt clipped contrast expand intersects overlaps",
      "Label boxes, ink barriers and WCAG contrast",
    ],
    ["layout:solve", "solve TemporalLayoutSolver", "Static and temporal label placement"],
  ]),
  ...rows("lyranim/graphing", [
    ["graph:axes", "Axes polarAxes ticks fraction", "Cartesian and polar axes"],
    [
      "graph:plots",
      "plot parametric polar implicit contours region areaBetween riemann heatmap clipSegment",
      "Function plots, regions and Riemann sums",
      { model: "sums" },
    ],
    ["graph:fields", "vectorField streamplot rk4", "Vector fields and streamlines"],
  ]),
  ...rows("lyranim/complex", [
    [
      "complex:arithmetic",
      "multiply divide square reciprocal expComplex logComplex mobius rootsOfUnity",
      "Complex arithmetic",
    ],
    [
      "complex:visuals",
      "ConformalGrid domainColoring phaseColor homotopy phasors phasorTrace",
      "Conformal grids and domain colouring",
    ],
    [
      "complex:number-theory",
      "zeta criticalStrip dirichletSum farey fordCircles",
      "Analytic number theory figures",
    ],
  ]),
  {
    id: "discrete:steps",
    module: "lyranim/discrete",
    exports: ["DPTable", "diffTree", "TreeStepDiff"],
    summary: "Dynamic programming and labelled tree edits",
    signatures: {
      DPTable: "(tables: Array<Table>, options?: TableOptions) => Redraw",
      diffTree: "(before: Tree, after: Tree) => TreeDiff",
      TreeStepDiff: "(trees: Array<Tree>, options?: Steps) => Redraw",
    },
  },
  {
    id: "model:locus",
    module: "lyranim/models",
    exports: ["Locus", "InvariantMeter"],
    tape: { model: "locus" },
    summary: "Scrub or drag a sampled locus and compare a measurement with its target",
    signatures: {
      Locus: "(options: LocusOptions) => LyranimTapeV1",
      InvariantMeter: "(value: number, options: Meter) => TextItem",
    },
  },
  ...rows("lyranim/discrete", [
    [
      "discrete:graphs",
      "tree bipartite circular planar layeredDAG layouts springLayout bfs spanningTree networkFlow ramsey vertexColors graphAnimation highlightPath",
      "Graph layouts and algorithms",
    ],
    ["discrete:diagrams", "commutativeDiagram diagramItems", "Commutative diagrams"],
    [
      "discrete:matrices",
      "matrix tensor determinant determinant3 eigenvectors eigenvectors3 ApplyMatrix LinearTransformGrid NonlinearWarpGrid linearGrid3D nonlinearGrid3D",
      "Matrix plots and linear maps",
    ],
  ]),
]

const proofWidgets: CapabilityEntry[] = [
  ...["ProblemStatement", "TheoremStage"].map((name) => ({
    id: name,
    module: "lyranim/proof" as const,
    exports: [name],
    summary:
      name === "TheoremStage"
        ? "Statement to pinned proof header"
        : "Opening problem and conclusion seal",
    signatures: { [name]: "(statement: Statement) => Array<Primitive>" },
  })),
  ...rows("lyranim/proof", [
    ["CalcChainBoard", "CalcChainBoard", "Aligned calculation chain with per-step reasons"],
    ["ProofGoalCard", "ProofGoalCard", "Lean-style goal state with hypotheses"],
    ["CaseSplitTree", "CaseSplitTree", "Case analysis tree"],
    ["InductionTree", "InductionTree", "Base case and inductive step tree"],
    ["QuantifierScope", "QuantifierScope", "Nested quantifier binders"],
    ["leanAnchor", "leanAnchor", "Source anchor for a Lean declaration"],
  ]),
]

const scienceWidgets = rows("lyranim/science", [
  [
    "model:ode",
    "rk45Trajectory odeSystems lorenz lotkaVolterra pendulum vanDerPol odeStreamplot",
    "Adaptive RK45 trajectories",
    { model: "ode" },
  ],
  [
    "science:phase",
    "phasePortrait phaseDerivative phaseDragBounds samplePhaseField",
    "Phase portraits",
  ],
  [
    "model:crystal",
    "crystalUnitCell cubicPerovskite latticeBasis reciprocalBasis millerPlane cartesianToFractional fractionalToCartesian cellEdges",
    "Crystal lattices and Miller planes",
    { model: "crystal" },
  ],
  [
    "model:molecule",
    "molecularFrame molecularProjection estimateBonds covalentRadius structure parseCIF parsePDB validateStructure",
    "Molecules and structure files",
    { model: "molecule" },
  ],
  [
    "model:density",
    "probabilityDensity densityCurve probabilityFrame probabilityMass validateProbability",
    "Probability densities",
    { model: "density" },
  ],
  [
    "model:markov",
    "markovDistribution stationaryDistribution",
    "Markov chains",
    { model: "markov" },
  ],
  [
    "model:attention",
    "attentionMatrix scaledDotProductAttention softmax",
    "Attention matrices",
    { model: "attention" },
  ],
  [
    "model:tensor",
    "tensorFlow routingFrame validateRouting",
    "Tensor routing",
    { model: "tensor" },
  ],
  ["model:signal", "signalFrame unitFraction", "Signals", { model: "signal" }],
  [
    "model:fourier",
    "fourierTransform fourierEpicycles fourierContours epicycleFrame",
    "Fourier epicycles",
    { model: "fourier" },
  ],
  [
    "science:fields",
    "heatDiffusion1D heatDiffusion2D waveField1D waveField2D schrodinger1D schrodinger2D quantumPacket quantumPacket2D pdeField periodicField evolvedField fieldColors fieldProgress fieldValues scalarComponent validateField validatePalette boundaryDistance",
    "PDE colour fields",
    { item: "field" },
  ],
])
// Signatures of single-construction functions over the engine types.
// tests/capabilities.test.mjs calls each one and checks the result type.
const triangle = "(a: XY, b: XY, c: XY) => "
const calls: Record<string, Pick<CapabilityEntry, "signatures" | "aliases" | "titles">> = {
  "euclidean:centers": {
    signatures: {
      centroid: triangle + "XY",
      circumcenter: triangle + "XY",
      orthocenter: triangle + "XY",
      incenter: triangle + "XY",
      circumcircle: triangle + "Circle",
      ninePointCircle: triangle + "Circle",
      incircle: triangle + "Circle",
      excircle: triangle + "Circle",
      radicalAxis: "(a: Circle, b: Circle) => Line",
    },
    aliases: {
      circumcenter: ["circumcentre"],
      orthocenter: ["orthocentre"],
      incenter: ["incentre"],
      ninePointCircle: ["nine-point circle"],
    },
  },
  "euclidean:inversion": {
    titles: { invertCircle: "Invert a circle", invertPoint: "Invert a point" },
    signatures: {
      invertPoint: "(p: XY, k: Circle) => XY",
      invertCircle: "(c: Circle, k: Circle) => Circle | Line",
    },
    aliases: { invertCircle: ["circle inversion", "inversion in a circle"] },
  },
  "euclidean:olympiad": {
    titles: { circleInversion: "Inversion of points, circles and lines" },
    signatures: {
      eulerLine: triangle + "Line",
      olympiadTriangle: triangle + "OlympiadTriangle",
      symmedianPoint: triangle + "XY",
      radicalCenter: "(p: Circle, q: Circle, r: Circle) => XY",
      circleInversion: "(x: XY | Circle | Line, k: Circle) => XY | Circle | Line",
      projectToCircle: "(p: XY, k: Circle) => XY",
    },
    aliases: { symmedianPoint: ["Lemoine point"], radicalCenter: ["radical centre"] },
  },
  "3d:camera": {
    signatures: {
      orbitCamera: "(from: Partial<Camera>, to: Partial<Camera>, t: number) => Camera",
    },
  },
}
const withCalls = (entries: CapabilityEntry[]) =>
  entries.map((e) => (calls[e.id] ? { ...e, ...calls[e.id] } : e))

// Model types that are not science widgets live with their geometry mode.
const geometryModes = withCalls([
  ...rows("lyranim/geometry", [
    [
      "euclidean",
      "Point Line Ray Segment Circle Arc Polygon midpoint parallelThrough perpendicularFoot lineIntersection circleIntersections angleMarker tickMarks TracedPath",
      "Euclidean constructions",
      { model: "triangle" },
    ],
    [
      "euclidean:centers",
      "centroid circumcenter circumcircle orthocenter ninePointCircle incenter incircle excircle radicalAxis",
      "Triangle centres and circles",
    ],
    ["euclidean:inversion", "invertPoint invertCircle", "Point and circle inverses"],
    [
      "euclidean:olympiad",
      "eulerLine olympiadTriangle symmedianPoint radicalCenter circleInversion cyclicPolygon projectToCircle dragVertex olympiadLabels power",
      "Constructive olympiad geometry: centres, inversion, cyclic polygons, invariant-preserving drags, collision-free labels",
    ],
    [
      "curves",
      "cubicAt cubicData splitCubic subCubic lineCubic flattenCubics isCubicChain catmullRom hobbySpline ArcLengthLUT constantSpeedDraw measured parseSvgPath dockPath arrowShapes bend",
      "Cubic curves, arc length and docking",
    ],
    [
      "spherical",
      "greatCircle greatCircleThrough sphericalTriangle sphericalExcess sphericalLune sphericalMedians polarDual unit3 dot3 add3 cross3 scale3",
      "Spherical geometry",
      { model: "sphere" },
    ],
    [
      "stereographic",
      "stereographic stereographicProjection inverseStereographic stereographicHomotopy",
      "Stereographic maps between the plane and sphere",
      { model: "stereographic" },
    ],
    [
      "hyperbolic:disk",
      "diskGeodesic diskIsometry hyperbolicPolygon hyperbolicDistance regularHyperbolicPolygon hyperbolicTessellation horocycle hypercycle reflectGeodesic geodesicPoint drawBranches",
      "Poincaré disk",
      { model: "honeycomb" },
    ],
    [
      "hyperbolic:half-plane",
      "halfPlaneGeodesic halfPlaneIsometry halfPlanePolygon diskToHalfPlane halfPlaneToDisk",
      "Upper half-plane",
    ],
    ["hyperbolic:honeycomb", "hyperbolicHoneycomb", "{p,q} honeycombs"],
    ["mobius", "Mobius mobiusWalk", "Möbius transformations", { model: "walk" }],
    ["tusi", "tusiCouple tusiCouple3D", "Tusi couple", { model: "tusi" }],
  ]),
  ...rows("lyranim/spatial3d", [
    [
      "3d:occlusion",
      "ThreeDStage DepthBuffer occlusion orderedFaces hiddenLine visibilityPaths viewDirection",
      "3D occlusion and hidden lines",
      { model: "mesh" },
    ],
    ["3d:camera", "camera orbitCamera", "Orthographic/perspective cameras"],
    [
      "3d:surfaces",
      "surface heightField torus torusFlux polyhedron tangentPlane levelSlice splitAtLevel splitAtPlane fluxLine crystalLattice",
      "Surfaces and solids",
    ],
    [
      "3d:spherical-visibility",
      "greatCircleVisibility sphericalCircleVisibility sphericalPatch sphericalVisibility",
      "Front/back arcs on a sphere",
    ],
  ]),
  ...rows("lyranim/models", [
    [
      "model:olympiad",
      "",
      "Triangle centres, radical axes, inversion and constrained drags",
      { model: "olympiad" },
    ],
    ["model:inequality", "", "Piecewise linear bounds with a shaded gap", { model: "inequality" }],
    ["model:lattice", "", "Divisor lattice with modular highlights", { model: "lattice" }],
    ["models:expand", "expandModel modelValue canOrbit state", "Live model expansion"],
  ]),
  ...rows("lyranim/complex", [
    ["complex:conformal", "", "Conformal model", { model: "conformal" }],
    ["complex:phasors", "", "Phasor model", { model: "phasors" }],
  ]),
  ...rows("lyranim/discrete", [["linear:map", "", "Linear map model", { model: "linear" }]]),
])

const compilers =
  "compileTkz compilePlots compileTrees compileTables compileCircuits compileWeave".split(" ")
const tikzSupport: TikzSupport = {
  entries: [
    {
      id: "tikz:packs",
      module: "lyranim/tikz",
      exports: compilers,
      summary: "Independent geometry, plot, tree, table, circuit and braid compilers",
      signatures: Object.fromEntries(
        compilers.map((name) => [name, "(source: string, config?: TikzOptions) => TikzDrawing"]),
      ),
    },
    ...rows("lyranim/tikz", [
      [
        "fromTikz",
        "fromTikz compileTikz",
        "TikZ, tikz-cd and pgfplots to a live tape",
        { model: "tikz" },
      ],
      ["toTikzTex", "toTikzTex toTikzTexMeasured", "Tape frame to standalone pdfLaTeX"],
      ["extractFigures", "extractFigures", "Manuscript figure extraction (upgrade-tex)"],
      ["tikz:math", "pgfMath tikzCoordinate pathIntersections", "Bounded PGF math and coordinates"],
    ]),
  ],
  environments: [
    "tikzpicture",
    "scope",
    "tikzcd",
    "axis",
    "groupplot",
    "polaraxis",
    "forest",
    "circuitikz",
    "quantikz",
    "knot",
    "ytableau",
  ],
  commands: [
    "\\draw",
    "\\path",
    "\\fill",
    "\\filldraw",
    "\\shade",
    "\\shadedraw",
    "\\node",
    "\\coordinate",
    "\\pic",
    "\\foreach",
    "\\tikzset",
    "\\definecolor",
    "\\clip",
    "\\useasboundingbox",
    "\\tdplotsetmaincoords",
    "\\tdplotsetrotatedcoords",
    "\\tdplotsetrotatedcoordsorigin",
    ..."tkzDefPoint tkzDefPoints tkzDefTriangleCenter tkzDefLine tkzInterLL tkzInterLC tkzInterCC tkzGetPoint tkzGetPoints tkzDrawPolygon tkzDrawCircle tkzDrawSegments tkzDrawPoints tkzMarkAngle tkzMarkRightAngle tkzMarkSegments tkzLabelPoints tkzTabInit tkzTabLine tkzTabVar Tree nextgroupplot addplot spy braid strand young ytableaushort yng gate ctrl targ meter qw"
      .split(" ")
      .map((name) => "\\" + name),
  ],
  operations: [
    "--",
    "|-",
    "-|",
    ".. controls ..",
    "to",
    "edge",
    "rectangle",
    "circle",
    "ellipse",
    "arc",
    "cycle",
    "node",
    "coordinate",
    "pic",
  ],
  libraries: [
    "calc",
    "angles",
    "quotes",
    "intersections",
    "arrows.meta",
    "decorations.pathreplacing",
    "decorations.pathmorphing",
    "cd",
    "pgfplots",
    "tikz-3dplot",
    ..."tkz-euclide tkz-base tkz-tab pgfplots.fillbetween pgfplots.groupplots pgfplots.polar pgfplots.errors forest tikz-qtree automata positioning fit spy patterns braids knots quantikz circuitikz ytableau youngtab".split(
      " ",
    ),
  ],
  coordinateSystems: [
    "xy",
    "xyz",
    "polar",
    "calc",
    "barycentric cs",
    "intersection cs",
    "intersection of",
    "name intersections",
    "|- and -|",
  ],
  styles: ["tdplot_main_coords", "tdplot_rotated_coords"],
  macros: ["\\providecommand", "\\newcommand", "\\renewcommand"],
  directives: ["% @slider", "% @cue(id)", "% @title", "% @beat"],
  manuscriptEnvironments: [
    "figure",
    "figure*",
    "tcolorbox",
    "\\tcblower",
    "\\newtcolorbox",
    "\\newtcbtheorem",
    "\\newtheorem",
    "\\declaretheorem",
    "\\newenvironment",
    "problem",
    "solution",
  ],
}

const narrationFeatures = [
  ...rows("lyranim/author", [["@cue", "cue", "Timeline cue markers (also % @cue(id) in TikZ)"]]),
  ...rows("lyranim/player", [
    ["syncNarration", "syncNarration", "Sync a media element to the player clock"],
    ["narrationTimeline", "narrationTimeline", "Word timeline aligned to cues"],
    ["wordOffsets", "wordOffsets", "Word timings from start offsets"],
    ["parseWebVTT", "parseWebVTT", "WebVTT captions to words"],
  ]),
]

const utilities = [
  ...rows("lyranim/math", [
    [
      "math",
      "EPS TAU add sub scale dot cross norm dist perp unit rotate mix lerp angle arc cis clamp mod round seq samples count finite inside hexMix pathData",
      "2D vector math",
    ],
  ]),
  ...rows("lyranim/easing", [
    [
      "easing",
      "ease linear smooth rushFrom rushInto thereAndBack wiggle runningStart rates bezier spring criticallyDampedSpring SpringTrack",
      "Easing curves and springs",
    ],
  ]),
  ...rows("lyranim/capabilities", [
    ["capabilities", "LYRANIM_CAPABILITIES capabilityExports", "This manifest"],
  ]),
]

const linterRules: LinterRule[] = [
  {
    id: "phone-320-legibility",
    severity: "error",
    summary: "Overlap or clipping at 320 and 390 CSS pixels across slider steps",
    threshold: 0,
  },
  {
    id: "pacing-dead-air",
    severity: "error",
    summary: "Seconds without visual progress or a cue change",
    threshold: 2.5,
  },
  {
    id: "cognitive-density",
    severity: "error",
    summary: "Over 20 labels (half for small entries) or 33% text coverage",
    threshold: 20,
  },
  {
    id: "micro-flash",
    severity: "error",
    summary: "Minimum seconds of visibility for a highlight or transient reveal",
    threshold: 0.35,
  },
  {
    id: "overlaps",
    severity: "error",
    summary: "Label boxes overlap each other or ink",
    threshold: 0,
  },
  {
    id: "clipped",
    severity: "error",
    summary: "Content outside the 960×540 aperture",
    threshold: 0,
  },
  { id: "broken", severity: "error", summary: "Formula fails bounded KaTeX parsing", threshold: 0 },
  {
    id: "cvd-contrast",
    severity: "error",
    summary: "Low text contrast under deuteranopia or protanopia (3 for large text)",
    threshold: 4.5,
  },
  {
    id: "contrast",
    severity: "error",
    summary: "Text below WCAG AA contrast in either theme",
    threshold: 4.5,
  },
  {
    id: "tape-size",
    severity: "error",
    summary: "Gzipped tape at or above the byte budget",
    threshold: 45000,
  },
  {
    id: "browser-errors",
    severity: "error",
    summary: "Uncaught errors while sampling",
    threshold: 0,
  },
]

const studies =
  "calculus:From secant to tangent|calculus:A sum becomes an integral|calculus:Two poles, three branches|calculus:A line meets a cubic|calculus:The five-petal rose|calculus:Spiralling to equilibrium|calculus:Contours of a dipole|complex:Squaring the complex plane|complex:Turning the plane inside out|complex:Phase around a zero|complex:The rotating Dirichlet sum|complex:Neighbours in the Farey sequence|geometry:The nine-point circle|geometry:Inversion in a circle|geometry:Reflections in the disk|geometry:A triangle with three right angles|linear:The area multiplier|linear:Breadth-first search|linear:Finding a maximum flow|linear:Six points force a triangle|spatial:A saddle at the origin|spatial:Winding around a torus|spatial:The simple cubic lattice|proof:The distributive law|geometry:Three medians on the sphere|geometry:A Möbius walk|calculus:Drawing π with circles|proof:Solving for one term|proof:The snake lemma|geometry:Stereographic projection|spatial:The Lorenz attractor|spatial:A plane through perovskite|linear:Where attention flows|proof:A sharp lower bound|spatial:Opposite pulses|calculus:Matching closed curves"
const studioTemplates: StudioTemplate[] = [
  { id: "starter", title: "Cubic Bézier curve", domain: "starter", lang: "tikz" },
  ...constructions,
  ...studies.split("|").map((s, i) => {
    const [domain, title] = s.split(":") as [StudioTemplate["domain"], string]
    return { id: "study-" + String(i + 1).padStart(2, "0"), title, domain, lang: "tape" as const }
  }),
]

const str = (description: string, extra: JSONSchema = {}): JSONSchema => ({
  type: "string",
  description,
  ...extra,
})
const tapeSchema: JSONSchema = {
  type: "object",
  description: "Lyranim v1 tape (validated by parseTape)",
  required: ["version", "title", "duration", "blocks"],
  properties: {
    version: { type: "integer", enum: [1] },
    title: { type: "string" },
    duration: { type: "number", exclusiveMinimum: 0 },
    blocks: { type: "array", items: { type: "object" } },
  },
}
const viewSchema: JSONSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    time: { type: "number", minimum: 0 },
    rate: { type: "number", exclusiveMinimum: 0 },
    theme: { type: "string", enum: ["obsidian-cinema", "warm-monograph"] },
    mode: { type: "string", enum: ["cinema", "classroom"] },
  },
}
const seconds: JSONSchema = { type: "number", minimum: 0 }
const statementLine = (limit = 50): JSONSchema => ({
  anyOf: [
    str("TeX", { maxLength: 512 }),
    ...["text", "tex"].map((k) => ({
      type: "object" as const,
      required: [k],
      properties: { [k]: str(k, { maxLength: k === "text" ? limit : 512 }) },
      additionalProperties: false,
    })),
  ],
})
const line = statementLine()
const lines: JSONSchema = { type: "array", items: line, maxItems: 4 }
const statementSchema: MCPToolSchema["inputSchema"] = {
  type: "object",
  required: ["badge", "title", "givens", "goal"],
  additionalProperties: false,
  properties: {
    badge: str("Problem number or type", { maxLength: 24 }),
    title: str("Heading", { maxLength: 36 }),
    givens: { ...lines, minItems: 1 },
    definitions: lines,
    hypothesis: line,
    goal: statementLine(35),
    pinAt: seconds,
    duration: { type: "number", exclusiveMinimum: 0 },
    qedSeal: {
      type: "object",
      required: ["at"],
      properties: { at: seconds, label: str("Seal", { maxLength: 7 }) },
      additionalProperties: false,
    },
    reason: { type: "object" },
    sourceSpan: { type: "object" },
  },
}
const vector = (n: number): JSONSchema => ({
  type: "array",
  items: { type: "number" },
  minItems: n,
  maxItems: n,
})
const mcpToolSchemas: MCPToolSchema[] = [
  {
    name: "lyranim_constructive_model",
    module: "lyranim/tape",
    export: "model",
    description: "Construct a live model with a normalized parameter",
    inputSchema: {
      type: "object",
      required: ["type", "center", "scale", "timing"],
      properties: {
        center: vector(2),
        scale: { type: "number", exclusiveMinimum: 0 },
        range: vector(2),
        slider: { type: "string" },
        timing: {
          type: "object",
          required: ["start", "duration"],
          properties: { start: seconds, duration: { type: "number", exclusiveMinimum: 0 } },
        },
        type: { type: "string", enum: ["olympiad", "inequality", "lattice", "locus"] },
      },
      anyOf: [
        {
          type: "object",
          required: ["points"],
          properties: {
            type: { enum: ["locus"] },
            label: { type: "string", maxLength: 256 },
            points: { type: "array", items: vector(2), minItems: 2, maxItems: 4096 },
            meter: {
              type: "object",
              required: ["target"],
              properties: {
                target: { type: "number" },
                tolerance: { type: "number", minimum: 0 },
                at: vector(2),
                values: { type: "array", minItems: 2, maxItems: 4096, items: { type: "number" } },
              },
            },
          },
        },
        {
          type: "object",
          required: ["construction"],
          properties: {
            type: { enum: ["olympiad"] },
            construction: {
              type: "string",
              enum: ["euler", "symmedian", "radical", "inversion", "cyclic", "convex"],
            },
            handle: { type: "string" },
          },
        },
        {
          type: "object",
          required: ["samples"],
          properties: {
            type: { enum: ["inequality"] },
            samples: { type: "array", minItems: 2, maxItems: 4096, items: vector(3) },
          },
        },
        {
          type: "object",
          required: ["modulus"],
          properties: {
            type: { enum: ["lattice"] },
            modulus: { type: "integer", minimum: 2, maximum: 120 },
          },
        },
      ],
    },
  },
  ...proofWidgets.slice(0, 2).map((e) => ({
    name: e.id === "ProblemStatement" ? "lyranim_problem_statement" : "lyranim_theorem_stage",
    module: e.module,
    export: e.id,
    description: e.summary,
    inputSchema: statementSchema,
  })),
  {
    name: "lyranim_render_poster_svg",
    module: "lyranim/player",
    export: "renderPosterSvg",
    description: "Rank tape frames and render SVG without a browser",
    inputSchema: {
      type: "object",
      required: ["tape"],
      additionalProperties: false,
      properties: {
        tape: tapeSchema,
        theme: viewSchema.properties!.theme,
        time: seconds,
        samples: { type: "integer", minimum: 1, maximum: 120 },
        state: { type: "object" },
        notes: { type: "array", items: { type: "object" } },
      },
    },
  },
  {
    name: "lyranim_euler_line",
    module: "lyranim/geometry",
    export: "eulerLine",
    description: "Line through the circumcentre and orthocentre",
    inputSchema: {
      type: "object",
      required: ["a", "b", "c"],
      additionalProperties: false,
      properties: Object.fromEntries(
        ["a", "b", "c"].map((k) => [
          k,
          { type: "array", items: { type: "number" }, minItems: 2, maxItems: 2 } as JSONSchema,
        ]),
      ),
    },
  },
  {
    name: "lyranim_from_tikz",
    module: "lyranim/tikz",
    export: "fromTikz",
    description: "Compile a TikZ/tikz-cd/pgfplots picture into a live tape",
    inputSchema: {
      type: "object",
      required: ["source"],
      additionalProperties: false,
      properties: {
        source: str("TikZ source", { maxLength: 250000 }),
        title: str("Tape title", { maxLength: 200 }),
        duration: { type: "number", exclusiveMinimum: 0, maximum: 600 },
        animate: { type: "boolean" },
        draggable: { type: "boolean" },
      },
    },
  },
  {
    name: "lyranim_to_tikz",
    module: "lyranim/tikz",
    export: "toTikzTex",
    description: "Export one tape frame as standalone pdfLaTeX TikZ",
    inputSchema: {
      type: "object",
      required: ["tape"],
      additionalProperties: false,
      properties: {
        tape: tapeSchema,
        timeMs: { type: "number", minimum: 0 },
        theme: viewSchema.properties!.theme,
      },
    },
  },
  {
    name: "lyranim_extract_figures",
    module: "lyranim/tikz",
    export: "extractFigures",
    description: "List TikZ figures in a LaTeX manuscript with diagnostics",
    inputSchema: {
      type: "object",
      required: ["manuscript"],
      additionalProperties: false,
      properties: { manuscript: str("LaTeX source", { maxLength: 16000000 }) },
    },
  },
  {
    name: "lyranim_encode_scene",
    module: "lyranim/web",
    export: "encodeScene",
    description: "Encode a tape and view as a #scene= permalink fragment",
    inputSchema: {
      type: "object",
      required: ["tape"],
      additionalProperties: false,
      properties: { tape: tapeSchema, view: viewSchema },
    },
  },
  {
    name: "lyranim_decode_scene",
    module: "lyranim/web",
    export: "decodeScene",
    description: "Decode and validate a #scene= permalink fragment",
    inputSchema: {
      type: "object",
      required: ["hash"],
      additionalProperties: false,
      properties: { hash: str("URL fragment", { pattern: "^#scene=[A-Za-z0-9_-]+$" }) },
    },
  },
  {
    name: "lyranim_olympiad_triangle",
    module: "lyranim/geometry",
    export: "olympiadTriangle",
    description:
      "Centroid, circumcentre, orthocentre, incentre, nine-point centre and symmedian point of a triangle",
    inputSchema: {
      type: "object",
      required: ["A", "B", "C"],
      additionalProperties: false,
      properties: Object.fromEntries(
        ["A", "B", "C"].map((k) => [
          k,
          { type: "array", items: { type: "number" }, minItems: 2, maxItems: 2 } as JSONSchema,
        ]),
      ),
    },
  },
  {
    name: "lyranim_validate_tape",
    module: "lyranim/tape",
    export: "parseTape",
    description: "Validate a v1 tape and return the normalized tape",
    inputSchema: {
      type: "object",
      required: ["tape"],
      additionalProperties: false,
      properties: { tape: tapeSchema },
    },
  },
]

export const LYRANIM_CAPABILITIES: LyranimCapabilities = {
  schemaVersion: 1,
  package: "lyranim",
  engineVersion: typeof __LYRANIM_VERSION__ === "string" ? __LYRANIM_VERSION__ : "0.0.0-dev",
  permalinkCodecVersion: 1,
  permalinkCodec: {
    prefix: "#scene=",
    compression: "deflate",
    encoding: "base64url",
    maxInflatedBytes: 8388608,
    fields: ["tape", "time", "rate", "theme", "mode", "state", "notes", "draft"],
  },
  tapeVersion: 1,
  logicalSize: [960, 540],
  themes: ["obsidian-cinema", "warm-monograph"],
  primitives,
  proofWidgets,
  scienceWidgets,
  geometryModes,
  tikzSupport,
  narrationFeatures,
  utilities,
  linterRules,
  studioTemplates,
  mcpToolSchemas,
}

/** Every catalogued export grouped by module specifier, sorted. */
export function capabilityExports(
  manifest: LyranimCapabilities = LYRANIM_CAPABILITIES,
): Record<string, string[]> {
  const out: Record<string, string[]> = {}
  const all = [
    ...manifest.primitives,
    ...manifest.proofWidgets,
    ...manifest.scienceWidgets,
    ...manifest.geometryModes,
    ...manifest.tikzSupport.entries,
    ...manifest.narrationFeatures,
    ...manifest.utilities,
  ]
  for (const e of all) (out[e.module] ??= []).push(...e.exports)
  for (const k in out) out[k].sort()
  return out
}
