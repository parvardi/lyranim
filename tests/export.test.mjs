import { test, before, after } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { execFileSync } from "node:child_process"
import * as L from "lyranim"
import { showcase } from "lyranim/showcase"
import { browserSession } from "../scripts/browser.mjs"

const tape = (...items) => ({
  version: 1,
  title: "Snapshot",
  duration: 2,
  blocks: [{ id: "a", start: 0, height: 540, items }],
})
const line = L.path(
  [
    [42, 75],
    [142, 75],
  ],
  { color: "cyan", width: 3, dash: "8 4", opacity: 0.8 },
)
const cubic = L.path(
  [
    [
      [100, 320],
      [100, 120],
      [310, 120],
      [310, 320],
    ],
  ],
  { color: "#124356" },
)
const freeze = (...items) => L.toTikzTex(tape(...items))
const importFrame = (code) => L.fromTikz(code, { animate: false })
const roundTrip = (...items) => importFrame(freeze(...items)).blocks[0].items
const near = (a, b, e = 0.002) => assert.ok(Math.abs(a - b) < e, a + " ≠ " + b)
const cases = {
  "standalone preamble": () =>
    assert.ok(freeze(line).startsWith("\\documentclass[tikz,border=8pt]{standalone}")),
  "milliseconds to physical prefix": () => {
    const a = L.toTikzTex(
      tape({ ...line, effects: [{ kind: "create", start: 0, duration: 2, ease: "linear" }] }),
      750,
    )
    assert.match(a, /\(42,75\) -- \(79\.5,75\)/)
    assert.match(a, /\(79\.5,75\) circle/)
  },
  "negative time clamps to start": () =>
    assert.equal(L.toTikzTex(tape(line), -1), L.toTikzTex(tape(line), 0)),
  "nonfinite time rejected": () => assert.throws(() => L.toTikzTex(tape(line), NaN), /timestamp/),
  "transparent output preserves view bounds": () => {
    const code = L.toTikzTex(tape(line), 0, { background: false })
    assert.doesNotMatch(code, /lypaper/)
    assert.match(code, /useasboundingbox/)
  },
  "pure exporter leaves input untouched": () => {
    const t = structuredClone(tape(line, cubic)),
      before = structuredClone(t)
    L.toTikzTex(t)
    assert.deepEqual(t, before)
  },
  "freeze a later block by timestamp": () => {
    const scene = L.scene("two", function* () {
      yield L.Write(L.text("first", [100, 40]))
      yield L.block("second")
      yield L.Write(L.text("next", [100, 40]))
    })
    assert.doesNotMatch(L.toTikzTex(scene, 1300), /first/)
    assert.match(L.toTikzTex(scene, 1300), /next/)
  },
  "frame includes the active camera": () => {
    const t = tape(line)
    t.blocks[0].focus = [{ center: [100, 100], zoom: 2, start: 0, duration: 1 }]
    const a = importFrame(L.toTikzTex(t)).blocks[0].items[0]
    assert.deepEqual(a.points, [
      [364, 220],
      [564, 220],
    ])
    near(a.width, 6)
  },
  "dashes keep physical length": () => {
    assert.match(freeze(line), /dash pattern=on 6bp off 3bp/)
    const [r] = roundTrip(line)
    assert.deepEqual(r.points, line.points)
    assert.equal(r.dash, "8 4")
    near(r.opacity, 0.8)
    near(r.width, 3)
  },
  "cubic survives without flattening": () => {
    const s = freeze(cubic)
    assert.match(s, /controls \(100,120\) and \(310,120\)/)
    assert.deepEqual(roundTrip(cubic)[0].cubics, cubic.cubics)
  },
  "publication colours and text anchors": () => {
    const t = tape(
      L.text("Salt & heat_2 #1", [100, 356], {
        align: "left",
        color: "coral",
        size: 19,
        family: "serif",
      }),
    )
    const r = importFrame(L.toTikzTex(t, 2000, { theme: "warm-monograph" }))
    assert.equal(r.theme, "warm-monograph")
    const a = r.blocks[0].items[0]
    assert.equal(a.value, "Salt & heat_2 #1")
    assert.equal(a.align, "left")
    assert.equal(a.family, "serif")
    assert.equal(a.color, L.themes[r.theme].coral)
    near(a.size, 19, 0.01)
  },
  "fields stay editable RGB samples": () => {
    const field = {
      kind: "field",
      at: [32, 109],
      width: 200,
      height: 14,
      rows: [
        ["#000000", "#00FF00"],
        ["#FFFFFF", "#FFFF00"],
      ],
      opacity: 0.6,
    }
    const [r] = roundTrip(field)
    assert.equal(r.kind, "field")
    assert.deepEqual(r.at, field.at)
    near(r.width, 200)
    near(r.height, 14)
    assert.ok(r.rows.length >= 2)
    assert.deepEqual(r.rows[3], ["#808080", "#80ff00"])
    near(r.opacity, 0.6)
  },
  "additional strokes keep their block and weight": () => {
    const a = L.toTikzTex(tape(line), 1800, {
      notes: [
        {
          id: "n",
          blockId: "a",
          width: 2,
          color: "#FF0000",
          points: [
            { localX: 8, localY: 1 },
            { localX: 8, localY: 91 },
          ],
        },
      ],
    })
    assert.match(a, /\(8,1\) -- \(8,91\)/)
    assert.match(a, /line width=1\.5bp/)
  },
  "point drag persists in publication snapshot": () => {
    const s = L.state()
    s.points.P = [54, 65]
    assert.match(
      L.toTikzTex(tape(L.dotAt([1, 1], { id: "P", draggable: true })), 0, { state: s }),
      /\(54,65\) circle/,
    )
  },
  "math is native editable LaTeX": () => {
    const p = L.tex("\\frac{a+b}{c}")
    assert.match(freeze(p), /\\displaystyle \\frac\{a\+b\}\{c\}/)
    assert.equal(roundTrip(p)[0].value, p.value)
  },
  "cancellation of named terms": () => {
    const s = freeze(
      L.tex("\\htmlId{first}{x}+\\htmlId{second}{x}", [400, 200], {
        effects: [{ kind: "cancel", ids: ["second"], start: 0, duration: 0.5 }],
      }),
    )
    assert.match(s, /\{x\}\+\\cancel\{x\}/)
    assert.doesNotMatch(s, /htmlId/)
  },
  "dangerous formulas are rejected": () => assert.throws(() => freeze(L.tex("\\input{evil}"))),
  "plain labels cannot issue TeX commands": () =>
    assert.match(freeze(L.text("\\input{x}", [12, 45])), /\\textbackslash\{\}input\\\{x\\\}/),
  "unsafe continuity macros rejected": () => {
    const t = tape(line)
    t.metadata = { continuity: { macros: { "\\F": "\\directlua{unsafe}" } } }
    assert.throws(() => L.toTikzTex(t), /Unsafe macro/)
  },
  "CLI without Playwright": () => {
    const output = execFileSync(
      process.execPath,
      ["scripts/lyranim.mjs", "to-tikz", "examples/first.json", "--portable", "--ms", "5600"],
      { encoding: "utf8" },
    )
    assert.match(output, /5\.6 s/)
    assert.match(output, /\{\{x\}\}\{\{y\}\}/)
  },
}
for (const [name, fn] of Object.entries(cases)) test("Frame • " + name, fn)
for (const scene of showcase)
  test("TikZ publication round trip • " + scene.title, () => {
    const result = importFrame(L.toTikzTex(scene))
    assert.equal(result.blocks.length, 1)
    const items = result.blocks[0].items
    assert.ok(items.length >= 3)
    assert.ok(items.some((p) => p.kind === "tex"))
    for (const p of items) if (p.kind === "tex") L.markup(p.value)
  })
let s, page
before(async () => {
  s = await browserSession()
  page = s.page
})
after(async () => {
  await s.close()
  assert.deepEqual(s.errors, [])
})
test("Measured export • paths and glyphs have statement origins", async () => {
  const source = readFileSync("examples/chase.tex", "utf8")
  const spans = await page.evaluate(async (source) => {
    await load(L.fromTikz(source))
    p.seek(p.tape.duration)
    return [...document.querySelectorAll("#mount .ly-frame>svg>path,#mount .ly-type")].map((el) => [
      el.dataset.item,
      el.dataset.source,
    ])
  }, source)
  assert.ok(spans.length > 8)
  for (const [i, span] of spans) {
    assert.match(i, /^\d+$/)
    assert.match(span, /^\d+:\d+$/)
    assert.ok(source.slice(...span.split(":").map(Number)).trim())
  }
})
test("Measured export • capture transformed tokens then restore whole formula", async () => {
  const [a, b, n] = await page.evaluate(async () => {
    const t = L.scene("test", function* () {
      const p = L.tex("\\frac{a+b}{c}=d")
      yield L.TransformMatchingTex(p, "a+b=c\\cdot d", { duration: 2, trail: true })
    })
    return [
      await L.toTikzTexMeasured(t, 900),
      L.toTikzTex(t, 2000),
      document.querySelectorAll(".ly-paper").length,
    ]
  })
  assert.match(a, /\\displaystyle c\$/)
  assert.match(a, /draw opacity/)
  assert.match(a, /circle\[/)
  assert.match(b, /\\displaystyle a\+b=c\\cdot d/)
  assert.equal(n, 0)
})
test("Measured export • SVG reopens with local fonts, camera and vectors", async () => {
  const t = tape(line, L.tex("a+b"))
  t.blocks[0].focus = [{ center: [420, 255], zoom: 1.2, duration: 2, start: 0 }]
  const code = await page.evaluate((t) => L.toSVG(t, 2000), t)
  assert.match(code, /base64,/)
  const preview = await page.context().browser().newPage()
  try {
    await preview.route("**/*", (route) =>
      route.request().url() === "http://frame.local/"
        ? route.fulfill({ contentType: "image/svg+xml", body: code })
        : route.abort(),
    )
    await preview.goto("http://frame.local/")
    const res = await preview.evaluate(async () => {
      await document.fonts.ready
      return {
        math: document.querySelector(".katex")?.textContent,
        transform: document.querySelector("g")?.getAttribute("transform"),
        stroke: document.querySelector("path")?.getAttribute("d"),
        error: !!document.querySelector("parsererror"),
      }
    })
    assert.equal(res.error, false)
    assert.equal(res.stroke, "M42 75L142 75")
    assert.equal(res.math, "a+b")
    assert.match(res.transform, /scale\(1\.2\)/)
  } finally {
    await preview.close()
  }
})
test("Measured export • invalid math leaves no hidden page", async () => {
  const result = await page.evaluate(async () => {
    try {
      await L.toTikzTexMeasured(
        L.scene("fail", function* () {
          yield L.Write(L.tex("\\invalidCommand{x}"))
        }),
      )
      return -1
    } catch {
      return document.querySelectorAll(".ly-paper").length
    }
  })
  assert.equal(result, 0)
})
test("Frame • parameterized continuity macros survive TeX export", () => {
  const t = tape(L.tex("\\sq{a}"))
  t.metadata = { continuity: { macros: { "\\sq": "{#1}^2" } } }
  const code = L.toTikzTex(t)
  assert.ok(code.includes("\\providecommand{\\sq}[1]{{#1}^2}"))
  const r = importFrame(code)
  assert.equal(r.metadata.continuity.macros["\\sq"], "{#1}^2")
  L.markup(r.blocks[0].items[0].value, r.metadata.continuity.macros)
})

test("Measured export • bare operators preserve their own AST IDs", async () => {
  const tex = await page.evaluate(async () => {
    const scene = L.scene("Rearrange", function* () {
      yield L.TransformMatchingTex(L.tex("x+y"), "y+x", { duration: 2 })
    })
    return L.toTikzTexMeasured(scene, 1000)
  })
  for (const term of ["x", "y", "+"])
    assert.equal(tex.split("\\displaystyle " + term + "$").length - 1, 1, tex)
})

test("Progressive ink • complete wash and open stroke export without a chord", async () => {
  const t = tape(
    L.path(
      [
        [30, 40],
        [130, 40],
        [130, 140],
        [30, 140],
      ],
      {
        closed: true,
        fill: "amber",
        color: "cyan",
        fillOpacity: 0.24,
        effects: [{ kind: "create", start: 0, duration: 2, ease: "linear" }],
      },
    ),
  )
  const measured = await page.evaluate((t) => L.toTikzTexMeasured(t, 1000), t)
  for (const tex of [L.toTikzTex(t, 1000), measured]) {
    assert.match(
      tex,
      /\[fill=lyamber, fill opacity=0\.12\] \(30,40\) -- \(130,40\) -- \(130,140\) -- \(30,140\) -- cycle;/,
    )
    assert.match(
      tex,
      /\[draw=lycyan, line width=1\.875bp\] \(30,40\) -- \(130,40\) -- \(130,140\);/,
    )
  }
  const states = await page.evaluate(async (t) => {
    await load(t)
    return [0.9, 2, 0.9].map((time) => {
      p.seek(time)
      return [...document.querySelectorAll("article>svg:first-child>path")].map((n) => [
        n.getAttribute("fill"),
        n.getAttribute("stroke"),
        n.getAttribute("d"),
      ])
    })
  }, t)
  assert.deepEqual(states[0], states[2])
  assert.equal(states[0][0][1], "none")
  assert.equal(states[0][1][0], "none")
  assert.equal(states[1].length, 1)
  assert.ok(states[0][0][2].endsWith("Z"))
  assert.ok(!states[0][1][2].endsWith("Z"))
})

for (const theme of ["warm-monograph", "obsidian-cinema"]) {
  test("Measured export • progressive and complete cancellation on " + theme, async () => {
    const t = tape(
      L.tex("\\htmlId{a}{xy} + z", [480, 270], {
        size: 40,
        effects: [{ kind: "cancel", start: 0.25, duration: 1, ease: "linear", ids: ["a"] }],
      }),
    )
    const [start, f1, f2, full] = await page.evaluate(
      async ([t, theme]) => {
        const out = []
        for (const ms of [250, 375, 500, 1300])
          out.push(await L.toTikzTexMeasured(t, ms, { theme }))
        return out
      },
      [t, theme],
    )
    assert.doesNotMatch(start, /\\cancel\{|draw=lycoral/)
    const line = (s) => {
      assert.doesNotMatch(s, /\\cancel\{/)
      const [, x, y, u, v] = s.match(
        /draw=lycoral, line width=1\.65bp\] \(([\d.]+),([\d.]+)\) -- \(([\d.]+),([\d.]+)\)/,
      )
      near(Math.atan2(v - y, u - x), (-32 * Math.PI) / 180)
      return Math.hypot(u - x, v - y)
    }
    near(line(f1) * 2, line(f2), 0.003)
    for (const s of [full, L.toTikzTex(t, 1300, { theme })]) {
      assert.ok(s.includes("\\renewcommand{\\CancelColor}{\\color{lycoral}}"))
      assert.ok(s.includes("\\cancel{xy}"))
      assert.ok(s.includes(L.themes[theme].coral.slice(1)))
      assert.equal(importFrame(s).blocks[0].items[0].value, "\\cancel{xy} + z")
    }
  })
}

for (const align of ["left", "center", "right"]) {
  test("Scale reveal • pinned " + align + " anchor and matching TeX sizes", async () => {
    const item = L.tex("\\frac ab = x", [480, 260], {
      size: 40,
      align,
      reveal: "scale",
      effects: [{ kind: "write", start: 0, duration: 2, ease: "linear" }],
    })
    const t = tape(item)
    const [a, b, still] = await page.evaluate(async (t) => {
      await load(t)
      const measure = (t) => {
        p.seek(t)
        const el = p.root.querySelector(".ly-type")
        const { x, y, width, height } = el.getBoundingClientRect()
        return { x, y, width, height, alpha: el.style.opacity, clip: el.style.clipPath }
      }
      return [measure(1), measure(2), await L.toTikzTexMeasured(t, 1000)]
    }, t)
    const ratio = align === "left" ? 0 : align === "right" ? 1 : 0.5
    for (const v of [a, b]) {
      near(v.x + ratio * v.width, 480, 0.02)
      near(v.y + v.height / 2, 260, 0.02)
      assert.equal(v.clip, "")
      assert.equal(v.alpha, "1")
    }
    near(b.width, 2 * a.width)
    near(b.height, 2 * a.height)
    for (const code of [still, L.toTikzTex(t, 1000)]) {
      assert.equal((code.match(/\\clip /g) ?? []).length, 1)
      assert.match(code, /scale=1\.506\] at \(480,260\)/)
    }
  })
}
test("Scale reveal • a reverse easing curve retires an entire sentence without changing its opacity", async () => {
  const t = tape(
    L.text("Read the whole line.", [480, 246], {
      reveal: "scale",
      size: 32,
      effects: [{ kind: "write", start: 0.5, duration: 1, ease: [1, 1, 1, 0, 0, 0] }],
    }),
  )
  const widths = await page.evaluate(async (t) => {
    await load(t)
    return [0, 1, 1.5, 2, 1, 0].map((v) => {
      p.seek(v)
      const el = p.root.querySelector(".ly-type")
      return el ? [el.getBoundingClientRect().width, +el.style.opacity] : null
    })
  }, t)
  assert.deepEqual(widths.slice(3), widths.slice(0, 3).reverse())
  assert.equal(widths[2], null)
  near(widths[0][0], 2 * widths[1][0])
  assert.equal(widths[1][1], 1)
})
