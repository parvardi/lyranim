import { createHash } from "node:crypto"
import {
  Axes,
  block,
  Create,
  dotAt,
  LaggedStart,
  path,
  play,
  scene,
  tex,
  text,
  TransformMatchingTex,
  wait,
  Write,
} from "lyranim"

// An author must independently run Lean on the original project before asserting verification.
const lean =
  "import Mathlib\n\nexample (x y z : ℝ) : x * (y + z) = x * y + x * z := by\n  exact mul_add x y z\n"
const observations = [
  [0, 0.05],
  [1, 1.04],
  [2, 3.91],
  [3, 9.16],
  [4, 16.06],
]
const hash = (value) => createHash("sha256").update(value).digest("hex")

const lesson = scene(
  "Multiplication and measurement",
  function* () {
    yield block("distribution", "Distribute a factor")
    const eq = tex("{{x}}({{y}}+{{z}})", [480, 245], { size: 58, color: "cyan" })
    yield play(Write(eq), Write(text("Apply mul_add to the goal.", [480, 370], { size: 22 })))
    yield wait(0.8)
    yield TransformMatchingTex(eq, "{{x}}{{y}}+{{x}}{{z}}", { duration: 2, pathArc: 1.4 })
    yield wait(1)
    yield block("data", "Compare a model to observations")
    const axes = new Axes(
      { range: [0, 4.25] },
      { range: [-1, 18], step: 4 },
      { x: 90, y: 90, width: 520, height: 364 },
    )
    const marks = observations.map((p) =>
      dotAt(axes.point(p), { radius: 5, color: "amber", glow: true }),
    )
    yield play(
      ...axes.grid().map((item) => Create(item, { duration: 0.65 })),
      Write(tex("y=x^2", [777, 188], { size: 42, color: "cyan" })),
    )
    yield LaggedStart(
      marks.map((m) => Create(m, { duration: 0.55 })),
      0.45,
    )
    yield play(
      ...axes.plot((x) => x * x).map((m) => Create(m, { duration: 2 })),
      Write(text("Synthetic observations", [776, 298], { size: 20, color: "amber" })),
    )
    yield wait(1)
  },
  {
    metadata: {
      proof: {
        source: lean,
        sha256: hash(lean),
        status: "illustrative",
        anchors: [{ blockId: "distribution", start: 3, end: 4 }],
      },
      dataset: {
        blockId: "data",
        origin: "synthetic",
        units: ["s", "m"],
        rows: observations,
        sha256: hash(JSON.stringify(observations)),
        model: "y = (1 m/s²) x²",
      },
    },
  },
)
process.stdout.write(JSON.stringify(lesson, null, 2) + "\n")
