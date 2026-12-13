// node examples/cover.mjs > cover.json
// npx lyranim export cover.json -o cover.html
// All three panels share one clock. Keep the gallery tapes unchanged.
import { model, parseTape, path, tex, text } from "lyranim"
import { showcase } from "lyranim/showcase"

const panels = [
  [25, "Spherical medians", "G=\\dfrac{a+b+c}{\\|a+b+c\\|}", 128],
  [27, "Fourier series", "z(t)=\\sum_k c_k e^{2\\pi i kt}", 115],
  [26, "Disk isometries", "z\\mapsto e^{i\\theta}\\dfrac{z-a}{1-\\bar a z}", 128],
]
const rule = (x, start, end) =>
  path(
    [
      [x, start],
      [x, end],
    ],
    { color: "major", width: 1 },
  )
const items = [
  tex("\\text{Lyranim}", [44, 59], { size: 56, align: "left" }),
  tex("2", [276, 60], { color: "amber", size: 56 }),
  text("MATHEMATICS IN MOTION", [914, 61], {
    family: "mono",
    tracking: 3,
    align: "right",
    size: 15,
    color: "muted",
  }),
  path(
    [
      [44, 110],
      [916, 110],
    ],
    { width: 1, color: "major" },
  ),
  rule(330, 151, 368),
  rule(630, 151, 368),
]
for (const [i, [number, title, formula, scale]] of panels.entries()) {
  const study = showcase[number - 1]
  const spec = study.blocks[0].items.find((item) => item.kind === "model").model
  const x = 180 + i * 300
  items.push(
    model({ ...spec, center: [x, 261], scale }),
    text(title, [x, 428], { family: "serif", size: 24 }),
    tex(formula, [x, 487], { size: 21, color: "cyan" }),
  )
}
const tape = parseTape({
  version: 1,
  title: "Lyranim 2 · Mathematics in motion",
  duration: 10,
  theme: "obsidian-cinema",
  sliders: panels.flatMap(([n]) => showcase[n - 1].sliders),
  blocks: [{ id: "cover", start: 0, height: 540, items }],
})
process.stdout.write(JSON.stringify(tape) + "\n")
