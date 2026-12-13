// Compile only the reviewed gallery, never files provided on the command line.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs"
import { spawnSync } from "node:child_process"
import { browserSession } from "./browser.mjs"
import { fromTikz, scene, tex, TransformMatchingTex, markup } from "../dist/index.js"
import { showcase } from "../dist/showcase/index.js"

const dir = "output/tex"
mkdirSync(dir, { recursive: true })
const cases = [
  ["bezier", fromTikz(readFileSync("site/hero.tex", "utf8")), 5000],
  ...showcase.map((t, i) => [String(i + 1).padStart(2, "0"), t, t.duration * 1000]),
  ["strike", showcase[23], 7650],
  ...["projection", "chase", "bell"].map((n) => [
    n,
    fromTikz(readFileSync("examples/" + n + ".tex", "utf8")),
    5000,
  ]),
  [
    "flight",
    scene("Fraction transfer", function* () {
      const p = tex("\\frac{a+b}{c} = d", [480, 270], { size: 52 })
      yield TransformMatchingTex(p, "a+b=c\\cdot d", { duration: 2, trail: true })
    }),
    910,
  ],
]
const session = await browserSession()
try {
  for (const [name, tape, ms] of cases) {
    const code = await session.page.evaluate(
      ([t, ms]) => L.toTikzTexMeasured(t, ms, { theme: "warm-monograph" }),
      [tape, ms],
    )
    writeFileSync(dir + "/" + name + ".tex", code)
    const parsed = fromTikz(code, { animate: false })
    for (const item of parsed.blocks[0].items)
      if (item.kind === "tex") markup(item.value, parsed.metadata?.continuity?.macros)
    const result = spawnSync(
      "pdflatex",
      ["-no-shell-escape", "-interaction=nonstopmode", "-halt-on-error", name + ".tex"],
      { cwd: dir, encoding: "utf8", timeout: 120000 },
    )
    if (result.error) throw result.error
    if (result.status !== 0 || /Missing character:|Overfull \\[hv]box/.test(result.stdout))
      throw Error(name + " failed\n" + result.stdout.slice(-1600))
    console.log(name, tape.title)
  }
  if (session.errors.length) throw Error(session.errors.join("\n"))
  console.log("Compiled and reimported", cases.length, "standalone pictures in", dir)
} finally {
  await session.close()
}
