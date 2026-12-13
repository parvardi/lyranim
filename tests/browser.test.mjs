import { test, before, after } from "node:test"
import assert from "node:assert/strict"
import { gzipSync } from "node:zlib"
import { readFileSync } from "node:fs"
import { browserSession } from "../scripts/browser.mjs"
import { showcase, classroomShowcase } from "../dist/showcase/index.js"
import * as L from "../dist/index.js"
let s, page
before(async () => {
  s = await browserSession()
  page = s.page
  page.setDefaultTimeout(5000)
})
after(async () => {
  await s?.close()
  assert.deepEqual(s?.errors, [])
})
const show = (t, options = {}) => page.evaluate(async ([t, o]) => window.load(t, o), [t, options])
test("package • published CSS preserves every source rule in cascade order", async () => {
  const source = readFileSync("src/player/style.css", "utf8")
  const published = readFileSync(new URL(import.meta.resolve("lyranim/style.css")), "utf8")
  const [a, b] = await page.evaluate(
    (inputs) =>
      inputs.map((text) => {
        const css = new CSSStyleSheet()
        css.replaceSync(text)
        return [...css.cssRules].map((rule) => rule.cssText)
      }),
    [source, published],
  )
  assert.ok(a.length > 25)
  assert.deepEqual(b, a)
})
const tape = (...items) => ({
  version: 1,
  title: "Geometry",
  duration: 5,
  blocks: [{ id: "main", height: 540, start: 0, items }],
})
const straight = L.path(
  [
    [50, 270],
    [880, 270],
  ],
  { color: "cyan" },
)
for (const t of showcase)
  test("visual • " + t.title, async () => {
    assert.ok(gzipSync(JSON.stringify(t)).length < 45000)
    await show(t)
    const samples = await page.evaluate(async () => {
      const out = []
      for (const k of [0.15, 0.45, 0.75, 1]) {
        const r = await at(k)
        out.push({
          errors: [...r.clipped, ...r.overlaps, ...r.broken, ...r.contrast],
          math: document.querySelectorAll(".katex").length,
          boxes: r.boxes.length,
        })
      }
      return out
    })
    for (const x of samples) {
      assert.deepEqual(x.errors, [])
      assert.ok(x.math > 0)
      assert.ok(x.boxes >= 3)
    }
    const last = await page.screenshot()
    await page.evaluate(() => p.seek(1.5))
    const first = await page.screenshot()
    assert.notDeepEqual(first, last)
    assert.equal(last.readUInt32BE(16), 960)
    assert.equal(last.readUInt32BE(20), 540)
    assert.ok(last.length > 7000)
  })
for (const [reason, items] of [
  ["overlaps", [L.tex("x"), L.text("wrong", [480, 270])]],
  ["overlaps", [L.tex("x"), straight]],
  ["clipped", [L.tex("wide", [2, 5])]],
  [
    "clipped",
    [
      L.path([
        [-1, 0],
        [1, 3],
      ]),
    ],
  ],
  ["broken", [L.tex("\\undefinedXYZ")]],
  ["contrast", [L.text("dark", [100, 300], { color: "#242428" })]],
])
  test("audit rejects " + reason + " • " + items.map((x) => x.kind).join("+"), async () => {
    await show(tape(...items))
    assert.ok((await page.evaluate(() => p.audit()))[reason].length)
  })
test("motion • duplicate FLIP destinations share one source", async () => {
  const a = L.tex("{{x}}({{y}}+{{z}})")
  const t = L.scene("Split", function* () {
    yield L.TransformMatchingTex(a, "{{x}}{{y}}+{{x}}{{z}}", { pathArc: 1.4 })
  })
  await show(t)
  const r = await page.evaluate(async () => {
    await at(0.5)
    const xs = [...document.querySelectorAll('[data-flip="ly0"]')]
    return xs.map((x) => [x.getBoundingClientRect().x, x.getBoundingClientRect().y])
  })
  assert.equal(r.length, 2)
  assert.ok(r[1][0] > r[0][0] + 8)
  assert.notEqual(r[0][1], r[1][1])
})
test("math • actual mouse selection, copy affordance and LaTeX", async () => {
  await show(tape(L.tex("\\htmlId{abcd}{abcd}")))
  const token = page.locator('[data-term="abcd"]')
  const b = await token.boundingBox()
  await page.mouse.move(b.x + 1, b.y + b.height / 2)
  await page.mouse.down()
  await page.mouse.move(b.x + b.width - 1, b.y + b.height / 2, { steps: 10 })
  await page.mouse.up()
  assert.match(await page.evaluate(() => getSelection().toString()), /bc/)
  await token.click()
  assert.ok(await page.locator(".ly-copy").isVisible())
  assert.equal(await page.locator(".ly-type").getAttribute("data-latex"), "{abcd}")
})
test("motion • cancellation and dependency arrow on seek", async () => {
  await show(showcase[23], { time: 9.85 })
  assert.equal(await page.locator(".ly-cancel").count(), 2)
  assert.ok((await page.locator(".ly-frame > svg:first-child > path").count()) >= 3)
  await page.evaluate(() => p.seek(1))
  assert.equal(await page.locator(".ly-cancel").count(), 0)
})
test("layout • automatic label clears curve", async () => {
  await show(tape(straight, L.label([400, 270], "A")))
  assert.deepEqual(await page.evaluate(() => p.audit().overlaps), [])
})
test("tracker • slider updates discrete count", async () => {
  await show(showcase[1], { controls: true })
  const count = () => page.locator(".ly-frame > svg:first-child > path").count()
  await page.evaluate(() => p.setSlider("N", 7))
  const n = await count()
  await page.evaluate(() => p.setSlider("N", 30))
  assert.equal((await count()) - n, 23)
})
test("3D • pointer orbit changes projection", async () => {
  await show(showcase[21], { time: 4 })
  const shape = page.locator(".ly-frame > svg:first-child > path").nth(5)
  const before = await shape.getAttribute("d")
  await page.mouse.move(245, 270)
  await page.mouse.down()
  await page.mouse.move(301, 300)
  await page.mouse.up()
  assert.notEqual(await shape.getAttribute("d"), before)
})
test("construction • pointer recomputes nine-point radius", async () => {
  await show(showcase[12], { time: 9 })
  const before = await page.locator('[data-latex^="r_"]').getAttribute("data-latex")
  await page.mouse.move(235, 134)
  await page.mouse.down()
  await page.mouse.move(245, 162, { steps: 4 })
  await page.mouse.up()
  const after = await page.locator('[data-latex^="r_"]').getAttribute("data-latex")
  assert.notEqual(after, before)
  assert.deepEqual(await page.evaluate(() => p.state.points.A), [245, 162])
})
test("classroom • manual detach, ink anchoring, undo and snap", async () => {
  const t = tape(L.tex("x"))
  t.blocks.push({ id: "two", start: 2, height: 540, items: [L.tex("y")] })
  await show(t, { mode: "classroom", controls: true })
  await page.locator(".ly-viewport").dispatchEvent("wheel", { deltaY: 200 })
  await page.evaluate(() => p.seek(3))
  assert.equal(await page.locator(".ly-viewport").evaluate((el) => el.scrollTop), 0)
  await page.locator(".ly-live").click()
  assert.equal(await page.locator(".ly-viewport").evaluate((el) => el.scrollTop), 540)
  await page.getByText("Pen", { exact: true }).click()
  await page.mouse.move(75, 85)
  await page.mouse.down()
  await page.mouse.move(130, 129, { steps: 5 })
  await page.mouse.up()
  const note = await page.evaluate(() => p.notes[0])
  assert.equal(note.blockId, "two")
  assert.deepEqual(note.points[0], { localX: 75, localY: 85 })
  await page.getByText("Undo", { exact: true }).click()
  assert.equal(await page.evaluate(() => p.notes.length), 0)
})
test("classroom • all study paths and equations match the same cinema instant", async () => {
  const capture = (id) =>
    page.evaluate((id) => {
      const frame = [...document.querySelectorAll(".ly-frame")].find(
        (el) => el.dataset.block === id,
      )
      return {
        paths: [...frame.querySelectorAll(":scope > svg > path")].map((el) => el.getAttribute("d")),
        labels: [...frame.querySelectorAll(".ly-type")].map(
          (el) => el.dataset.latex ?? el.textContent,
        ),
      }
    }, id)
  const room = classroomShowcase()
  await show(room, { mode: "classroom" })
  const rows = []
  for (const b of room.blocks) {
    await page.evaluate((start) => p.seek(start + 4.5, true), b.start)
    rows.push(await capture(b.id))
  }
  for (const [i, t] of showcase.entries()) {
    await show(t, { time: 4.5 })
    const expected = await capture(t.blocks[0].id)
    assert.deepEqual(rows[i].labels, expected.labels, t.title)
    assert.equal(rows[i].paths.length, expected.paths.length, t.title)
    for (const [j, path] of expected.paths.entries())
      assert.equal(rows[i].paths[j], path, t.title + " path " + j)
  }
})
test("classroom • restored notes are independent and undoable", async () => {
  const notes = [
    {
      id: "note",
      blockId: "main",
      color: "#123abc",
      width: 4,
      points: [
        { localX: 40, localY: 110 },
        { localX: 50, localY: 120 },
      ],
    },
  ]
  await show(tape(L.tex("x")), { mode: "classroom", controls: true, notes })
  assert.equal(await page.locator(".ly-notes path").getAttribute("d"), "M40 110L50 120")
  await page.getByText("Undo", { exact: true }).click()
  assert.equal(await page.locator(".ly-notes path").count(), 0)
  assert.equal(notes.length, 1)
})
test("classroom • no zoom drift, appends blocks and virtualizes offscreen rows", async () => {
  const t = tape(L.tex("x"))
  t.blocks[0].focus = [{ center: [410, 240], zoom: 1.5, start: 0, duration: 1 }]
  await show(t, { mode: "classroom" })
  const data = await page.evaluate(() => {
    for (let i = 1; i < 8; i++)
      p.append({ id: "b" + i, height: 540, start: i * 5, items: [L.tex(String(i))] }, (i + 1) * 5)
    p.seek(37, true)
    return [
      document.querySelector(".ly-frame").getBoundingClientRect().width,
      document.querySelectorAll(".ly-frame").length,
      document.querySelector(".ly-page").scrollHeight,
    ]
  })
  assert.equal(data[0], 960)
  assert.ok(data[1] < 8)
  assert.equal(data[2], 4320)
})
test("worksheet • TeX and self-contained SVG preserve math", async () => {
  await show(tape(straight, L.tex("\\frac{1}{2}", [400, 100])))
  const result = await page.evaluate(async () => {
    const s = await p.exportPage("svg"),
      tex = await p.exportPage("tex")
    const svg = new DOMParser().parseFromString(s, "image/svg+xml")
    return {
      tex,
      svg: !!svg.querySelector("foreignObject .katex"),
      font: s.includes("base64,"),
      error: svg.querySelector("parsererror")?.textContent,
    }
  })
  assert.match(result.tex, /frac\{1\}/)
  assert.match(result.tex, /tikzpicture/)
  assert.equal(result.error, undefined)
  assert.ok(result.svg)
  assert.ok(result.font)
})
test("worksheet • a reopened SVG paints paths beneath transparent math", async () => {
  await show(
    tape(
      L.path(
        [
          [60, 270],
          [900, 270],
        ],
        { color: "cyan", width: 12 },
      ),
      L.tex("x", [480, 100]),
    ),
  )
  const s = await page.evaluate(() => p.exportPage("svg"))
  const preview = await page
    .context()
    .browser()
    .newPage({ viewport: { width: 960, height: 540 } })
  try {
    await preview.route("http://sheet.local/", (route) =>
      route.fulfill({ body: s, contentType: "image/svg+xml" }),
    )
    await preview.goto("http://sheet.local/")
    await preview.evaluate(() => document.fonts.ready)
    const png = await preview.screenshot()
    const { stroke, text } = await page.evaluate(async (data) => {
      const img = new Image()
      img.src = "data:image/png;base64," + data
      await img.decode()
      const ctx = document.createElement("canvas").getContext("2d")
      ctx.canvas.width = 960
      ctx.canvas.height = 540
      ctx.drawImage(img, 0, 0)
      return {
        stroke: [...ctx.getImageData(480, 270, 1, 1).data],
        text: [...ctx.getImageData(450, 65, 60, 70).data].some((n) => n < 80),
      }
    }, png.toString("base64"))
    assert.deepEqual(stroke, [0, 100, 123, 255])
    assert.ok(text)
  } finally {
    await preview.close()
  }
})
test("worksheet • TikZ retains cancellation marks on explicit terms", async () => {
  await show(showcase[23])
  const tex = await page.evaluate(() => p.exportPage("tex"))
  assert.equal(tex.split("\\cancel{xy}").length - 1, 2)
})
test("worksheet • browser print PDF contains all frames", async () => {
  await show(showcase[2])
  let bytes
  await page.exposeFunction("capturePDF", async () => {
    bytes = await page.pdf({ printBackground: true })
  })
  await page.evaluate(async () => {
    window.print = window.capturePDF
    await p.exportPage("pdf")
  })
  assert.equal(await page.locator(".ly-paper").count(), 0)
  assert.ok(bytes.length > 5000)
  assert.equal(bytes.subarray(0, 4).toString(), "%PDF")
})
test("v6 • original chapter input renders terms and animated strokes", async () => {
  const legacy = {
    version: 6,
    viewport: { width: 960 },
    title: "v6",
    source: "https://example.org",
    chapterId: "v6",
    durationMs: 3000,
    continuity: { macros: {}, colors: {} },
    blocks: [
      { id: "a", height: 270, title: "Term", kind: "latex_derivation", tex: "\\htmlId{abc}{a}+b" },
    ],
    timeline: [
      { blockId: "a", action: "reveal_block", tStartMs: 0, tEndMs: 3000 },
      { blockId: "a", action: "highlight_terms", termIds: ["abc"], tStartMs: 100, tEndMs: 3000 },
      { blockId: "a", action: "draw_anchored_stroke", strokeId: "line", tStartMs: 0, tEndMs: 1500 },
    ],
    strokes: [
      {
        id: "line",
        blockId: "a",
        color: "#ffffff",
        width: 3,
        points: [
          { localX: 100, localY: 200 },
          { localX: 200, localY: 200 },
        ],
      },
    ],
  }
  await show(legacy, { time: 0.75 })
  assert.equal(await page.locator(".ly-focus").count(), 1)
  assert.equal(await page.locator(".ly-notes path").getAttribute("d"), "M100 200L150 200")
})

test("morph preserves live DOM token identity", async () => {
  await show(showcase[23])
  assert.ok(
    await page.evaluate(() => {
      p.seek(3)
      const token = document.querySelector("[data-flip]")
      const range = document.createRange()
      range.selectNodeContents(token)
      window.getSelection().removeAllRanges()
      window.getSelection().addRange(range)
      p.seek(3.25)
      return token.isConnected && window.getSelection().toString() === "x"
    }),
  )
})
test("contrast accounts for coloured fills", async () => {
  const box = L.path(
    [
      [50, 20],
      [800, 20],
      [800, 400],
      [50, 400],
    ],
    { fill: "ink", closed: true },
  )
  await show(tape(box, L.tex("x")))
  assert.deepEqual(await page.evaluate(() => p.audit().contrast), ["x"])
})
test("cinema detects focus clipping", async () => {
  const t = tape(L.tex("x", [50, 50]))
  t.blocks[0].focus = [{ start: 0, duration: 1, center: [480, 270], zoom: 2 }]
  await show(t, { time: 2 })
  assert.ok((await page.evaluate(() => p.audit().clipped)).length)
})
test("print palette remains readable", async () => {
  await show(showcase[23], { theme: "warm-monograph", time: 10 })
  assert.deepEqual(await page.evaluate(() => p.audit().contrast), [])
})
test("canvas mesh has opaque centre", async () => {
  const pixel = await page.evaluate(() => {
    const canvas = document.createElement("canvas")
    const ctx = canvas.getContext("2d")
    new L.ThreeDStage({ phi: 1 }, [100, 60], 40).paint(
      ctx,
      L.heightField(() => 0, [-1, 1, -1, 1], 5),
    )
    return ctx.getImageData(100, 60, 1, 1).data[3]
  })
  assert.equal(pixel, 255)
})
test("adaptive subdivision keeps equation identity across slider sweeps", async () => {
  await show(showcase[7], { time: 10 })
  const stable = await page.evaluate(() => {
    const equation = document.querySelector("[data-latex]")
    for (const x of [0, 0.5, 1, 0.37, 0, 1]) {
      p.setSlider("alpha", x)
      if (
        !equation.isConnected ||
        equation.dataset.latex !== "f(z)=z^2" ||
        p.audit().clipped.length
      )
        return false
    }
    return true
  })
  assert.equal(stable, true)
})

test("classroom • revealing an earlier line preserves reading order and later DOM identity", async () => {
  const cue = { kind: "write", start: 1, duration: 1 }
  await show(
    tape(
      L.tex("a", [110, 100], { effects: [cue] }),
      L.tex("b", [220, 100]),
      L.tex("c", [330, 100], { effects: [cue] }),
      L.tex("d", [440, 100]),
    ),
  )
  const rows = await page.evaluate(() => {
    const nodes = () => [...p.root.querySelectorAll(".ly-type")]
    const last = nodes().at(-1)
    return [0, 2.5, 0.9, 1.5].map((t) => {
      p.seek(t)
      return [
        nodes()
          .map((e) => e.dataset.latex)
          .join(""),
        nodes().at(-1) === last,
      ]
    })
  })
  assert.deepEqual(rows, [
    ["bd", true],
    ["abcd", true],
    ["bd", true],
    ["abcd", true],
  ])
})

test("SVG pool restores drag, ink style, ball shading and inspector source on reverse seek", async () => {
  const fade = [{ kind: "fade", start: 1, duration: 1 }]
  await show(
    tape(
      L.dotAt([200, 220], {
        id: "v",
        color: "cyan",
        draggable: true,
        sourceSpan: { start: 17, end: 53 },
        effects: fade,
      }),
      L.ring([300, 230], 24, {
        ball: true,
        width: 0,
        fill: "amber",
        sourceSpan: { start: 64, end: 90 },
        effects: [{ kind: "fade", start: 2, duration: 1 }],
      }),
      L.path(
        [
          [230, 310],
          [530, 300],
        ],
        { color: "violet", width: 3, dash: "2 5", glow: true },
      ),
    ),
  )
  const [dot, ball, line, reverseBall, reverseDot] = await page.evaluate(() => {
    const first = document.querySelector(".ly-frame > svg > path")
    return [0, 2, 4, 2, 0].map((t) => {
      p.seek(t)
      if (first !== document.querySelector(".ly-frame > svg > path")) throw Error("Replaced slot")
      return {
        ...first.dataset,
        pointer: first.style.pointerEvents,
        fill: first.getAttribute("fill"),
        stroke: first.getAttribute("stroke"),
        dash: first.getAttribute("stroke-dasharray"),
        d: first.getAttribute("d"),
        filter: first.getAttribute("filter"),
      }
    })
  })
  assert.deepEqual([dot.drag, dot.pointer, dot.item, dot.source], ["v", "all", "0", "17:53"])
  assert.deepEqual([ball.drag, ball.pointer, ball.item, ball.source], [undefined, "", "1", "64:90"])
  assert.ok(ball.ball)
  assert.match(ball.fill, /^url\(/)
  assert.deepEqual(
    [line.drag, line.pointer, line.item, line.source, line.ball, line.dash, line.fill],
    [undefined, "", "2", undefined, undefined, "2 5", "none"],
  )
  assert.match(line.filter, /^url\(/)
  assert.deepEqual(reverseBall, ball)
  assert.deepEqual(reverseDot, dot)
})

for (const index of [21, 22, 24])
  test("worksheet • no glue before or after the resized picture in " + index, async () => {
    await show(showcase[index - 1])
    const source = await page.evaluate(() => p.exportPage("tex"))
    const declarations = source.match(/^(?:\\definecolor|\\renewcommand).+$/gm)
    assert.ok(declarations.length >= (index === 24 ? 4 : 100))
    assert.ok(declarations.every((row) => row.endsWith("%")))
    assert.match(source, /\\end\{tikzpicture\}%\n\}\\par/)
  })

test("v6 • zero-duration ink appears atomically on the exact millisecond", async () => {
  const t = tape(L.tex("n"))
  t.cues = [
    {
      blockId: "main",
      action: "draw_anchored_stroke",
      strokeId: "ink",
      tStartMs: 1001,
      tEndMs: 1001,
    },
  ]
  t.strokes = [
    {
      id: "ink",
      blockId: "main",
      color: "#ffffff",
      width: 2,
      points: [
        { localX: 88, localY: 50 },
        { localX: 180, localY: 50 },
      ],
    },
  ]
  await show(t)
  const poses = await page.evaluate(() =>
    [1, 1.001, 2, 1.001, 0.999].map((t) => {
      p.seek(t)
      return p.root.querySelector(".ly-notes path")?.getAttribute("d") ?? null
    }),
  )
  const ink = "M88 50L180 50"
  assert.deepEqual(poses, [null, ink, ink, ink, null])
})

test("v6 • narration is inert text with a narrow, trusted math surface", async () => {
  const t = {
    version: 6,
    title: "Formula",
    chapterId: "v",
    source: "https://example.org",
    viewport: { width: 960 },
    durationMs: 2000,
    blocks: [{ id: "b", title: "Title", kind: "text", height: 300, text: "Test" }],
    timeline: [
      {
        action: "reveal_block",
        blockId: "b",
        tStartMs: 0,
        tEndMs: 2000,
        narrationText: "<img src=no> $x$ and $\\href{https://example.org}{y}$.",
      },
    ],
    continuity: { macros: {}, colors: {} },
    strokes: [],
  }
  await show(t, { controls: true, captions: true })
  const line = page.locator(".ly-caption")
  assert.match(await line.textContent(), /^<img src=no>/)
  assert.equal(await line.locator("img, a").count(), 0)
  assert.equal(await line.locator(".katex").count(), 1)
  assert.equal(await line.locator("[data-broken]").count(), 1)
})

test("player • pause and scrub before font readiness take precedence over autoplay", async () => {
  const r = await page.evaluate(
    async (t) => {
      window.p?.destroy()
      const cases = []
      for (const kind of ["auto", "pause", "scrub", "manual play"]) {
        const a = L.player(document.querySelector("#mount"), t, { time: 2, autoplay: true })
        if (kind === "pause") a.pause()
        if (kind === "scrub") {
          const input = a.root.querySelector(".ly-controls input")
          input.value = input.max
          input.dispatchEvent(new Event("input"))
        }
        if (kind === "manual play") {
          a.pause()
          a.play()
        }
        await a.ready
        cases.push([a.playing, a.time])
        a.destroy()
      }
      return cases
    },
    tape(L.tex("q")),
  )
  assert.deepEqual(r, [
    [true, 2],
    [false, 2],
    [false, 5],
    [true, 2],
  ])
})

for (const theme of ["obsidian-cinema", "warm-monograph"])
  test(
    "Complete paths match inactive effect layers, including hit and audit ink • " + theme,
    async () => {
      const items = [
        L.path(
          L.hobbySpline([
            [100, 244],
            [280, 120],
            [400, 200],
          ]),
          {
            opacity: 0.82,
            width: 4,
            dash: "6 3",
            glow: true,
            sourceSpan: { start: 5, end: 73 },
          },
        ),
        L.path(
          [
            [410, 310],
            [530, 210],
            [620, 310],
          ],
          {
            closed: true,
            fill: { dark: "violet", light: "emerald" },
            fillOpacity: 0.55,
            width: 2,
            effects: [],
          },
        ),
        L.ring([790, 320], 32, { fill: "cyan", ball: true, width: 0 }),
        L.ring([60, 150], 15, { opacity: 0 }),
      ]
      const render = async (paths) => {
        await show({ ...tape(...paths, L.tex("x", [280, 120])), theme })
        const observed = await page.evaluate(async () => {
          const report = await at(0.1)
          const paths = [...document.querySelectorAll(".ly-frame > svg > path")]
          return {
            report,
            meta: paths.map((el) => [
              ...["d", "stroke-linecap", "stroke-linejoin"].map((k) => el.getAttribute(k)),
              { ...el.dataset },
            ]),
          }
        })
        return { observed, pixels: await page.screenshot() }
      }
      const direct = await render(items)
      const layered = await render(
        items.map((item) => ({
          ...item,
          effects: [{ kind: "indicate", start: 2, duration: 1 }],
        })),
      )
      assert.equal(direct.observed.meta.length, 3)
      assert.equal(direct.observed.meta[0][3].source, "5:73")
      assert.ok(direct.observed.report.overlaps.length)
      assert.deepEqual(direct.observed, layered.observed)
      assert.ok(direct.pixels.equals(layered.pixels))
    },
  )

for (const [name, scene, seconds] of [
  ["Ramsey triangle", showcase[19], 8.6],
  [
    "glowing wash without an outline",
    tape(
      L.ring([240, 320], 95, {
        color: "cyan",
        fill: "cyan",
        fillOpacity: 0.2,
        glow: true,
        width: 0,
        effects: [{ kind: "create", start: 0, duration: 1, ease: "smooth" }],
      }),
    ),
    1,
  ],
])
  test("Motion • no change in the interior of a closing " + name, async () => {
    await show({ ...scene, theme: "obsidian-cinema" })
    // Capture a patch inside the wash, clear of the moving tip and its halo.
    const sample = async (t) => {
      await page.evaluate((time) => p.seek(time), t)
      return page.screenshot({ clip: { x: 220, y: 306, width: 36, height: 24 } })
    }
    const opening = await sample(0)
    const before = await sample(seconds - 1 / 60)
    const complete = await sample(seconds)
    assert.ok(!opening.equals(complete), "The wash was never revealed")
    assert.ok(before.equals(complete), "The wash changed brightness on the closing frame")
    assert.ok((await sample(seconds - 1 / 60)).equals(complete), "Reverse playback flashed")
  })

for (const theme of ["obsidian-cinema", "warm-monograph"]) {
  test("Motion • the pen tapers without shifting its arc clock in " + theme, async () => {
    const item = {
      ...straight,
      width: 5,
      opacity: 0.75,
      effects: [{ kind: "create", start: 0, duration: 5, ease: "linear" }],
    }
    await show({ ...tape(item), theme })
    const result = await page.evaluate(() => {
      const row = []
      for (const t of [0, 0.01, 0.05, 0.1, 0.5, 2.5, 4.5, 4.9, 4.95, 4.99, 5, 4.95, 0.05]) {
        p.seek(t)
        const [ink, tip] = document.querySelectorAll(".ly-frame > svg > path")
        const n = (el) =>
          el
            .getAttribute("d")
            .match(/-?\d+(?:\.\d+)?/g)
            .map(Number)
        const pts = tip ? n(tip) : []
        row.push({
          t,
          x: ink ? n(ink).at(-2) : null,
          center: tip ? (pts[0] + pts[24]) / 2 : null,
          opacity: tip ? Number(tip.getAttribute("opacity")) : 0,
        })
      }
      return row
    })
    const alpha = result.map((r) => r.opacity)
    assert.deepEqual([alpha[0], alpha[4], alpha[5], alpha[6], alpha[10]], [0, 0.75, 0.75, 0.75, 0])
    for (let i = 1; i <= 4; i++) {
      assert.ok(alpha[i] > alpha[i - 1] && Math.abs(alpha[i] - alpha[10 - i]) < 1e-10)
    }
    assert.ok(alpha[1] < 0.02)
    assert.deepEqual(result[11], result[8])
    assert.deepEqual(result[12], result[2])
    for (const { t, x, center } of result) {
      const expected = 50 + (830 * t) / 5
      if (t > 0) assert.ok(Math.abs(x - expected) < 0.001)
      if (t > 0 && t < 5) assert.ok(Math.abs(center - expected) < 0.001)
    }
  })
}
test("Motion • glowing filled strokes keep their edge filter at rest", async () => {
  const style = {
    closed: true,
    fill: "cyan",
    fillOpacity: 0.25,
    opacity: 0.72,
    color: "amber",
    width: 6,
    glow: true,
  }
  const tri = L.path(
    [
      [125, 310],
      [515, 310],
      [255, 150],
    ],
    style,
  )
  const replay = async (effects) => {
    await show({ ...tape({ ...tri, effects }), theme: "obsidian-cinema" })
    const edge = async (seconds) => {
      await page.evaluate((t) => p.seek(t), seconds)
      return page.screenshot({ clip: { x: 255, y: 280, width: 80, height: 55 } })
    }
    const near = await edge(2 - 1 / 120)
    const end = await edge(2)
    assert.ok(near.equals(end), "Already painted edge changed on closure")
    return end
  }
  const settled = await replay([{ kind: "create", start: 0, duration: 2, ease: "smooth" }])
  assert.ok((await replay()).equals(settled), "A static fill and a finished one should look alike")
})

test("Motion • a shaded sphere keeps one radial wash as the rim grows", async () => {
  const ring = L.ring([245, 250], 105, {
    fill: "emerald",
    color: "cyan",
    width: 4,
    ball: true,
    glow: true,
    effects: [{ kind: "create", start: 0, duration: 2, ease: "linear" }],
  })
  await show(tape(ring))
  const states = await page.evaluate(() =>
    [1, 2, 1].map((t) => {
      p.seek(t)
      const svg = p.root.querySelector(".ly-frame > svg")
      const [wash, edge] = svg.querySelectorAll("path[data-item]")
      return [
        svg.querySelectorAll("radialGradient").length,
        wash.dataset.ball,
        wash.getAttribute("fill"),
        edge.getAttribute("fill"),
        edge.dataset.ball,
      ]
    }),
  )
  for (const [count, ball, gradient, rim, rimColor] of states) {
    assert.equal(count, 1)
    assert.ok(ball)
    assert.match(gradient, /^url\(#/)
    assert.equal(rim, "none")
    assert.equal(rimColor, undefined)
  }
  assert.deepEqual(states[0], states[2])
})

test("Motion • indicating an object returns to unlit ink at both ends", async () => {
  const effects = [{ kind: "indicate", start: 1, duration: 2, ease: "linear" }]
  const arc = L.ring([360, 230], 90, {
    color: "amber",
    fill: "cyan",
    fillOpacity: 0.2,
    width: 4,
    effects,
  })
  const dot = L.dotAt([550, 330], { color: "violet", radius: 9, effects })
  assert.equal(L.atTime(arc, 3).pulse, 0)
  await show({ ...tape(arc, dot), theme: "obsidian-cinema" })
  const states = await page.evaluate(() =>
    [0, 1, 1.01, 1.1, 1.5, 2, 2.5, 2.9, 2.99, 3, 3.02, 1].map((t) => {
      p.seek(t)
      return [...p.root.querySelectorAll(".ly-frame > svg > path")].map((el) => [
        el.getAttribute("d"),
        el.getAttribute("stroke-width"),
        getComputedStyle(el).filter,
      ])
    }),
  )
  for (const i of [1, 9, 10, 11]) assert.deepEqual(states[i], states[0])
  assert.deepEqual(
    states[0].map((item) => item[2]),
    ["none", "none"],
  )
  for (let i = 2; i < 5; i++) assert.deepEqual(states[i], states[10 - i])
  for (let k = 0; k < 2; k++) {
    const filters = states.slice(1, 6).map((s) => s[k][2])
    assert.equal(new Set(filters).size, 5)
  }
})
