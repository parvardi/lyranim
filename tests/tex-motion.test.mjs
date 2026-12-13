import { test, before, after } from "node:test"
import assert from "node:assert/strict"
import * as L from "lyranim"
import { browserSession } from "../scripts/browser.mjs"
const source = String.raw`\frac{a+b}{c} = d`,
  dest = String.raw`a+b=c\cdot d`
const scene = (a = source, b = dest, opts = { trail: true }) =>
  L.scene("AST", function* () {
    const eq = L.tex(a, [480, 270], { size: 60 })
    yield L.wait(1)
    yield L.TransformMatchingTex(eq, b, { ...opts, duration: 3, ease: "linear" })
    yield L.wait(1)
  })
const fixtures = {
  "fraction denominator crosses equals": () =>
    assert.deepEqual(L.diffTex(source, dest).indices, [0, 1, 2, 4, 3, -1, 5]),
  "unbraced fraction": () => assert.deepEqual(L.diffTex("\\frac12", "2=1").indices, [1, -1, 0]),
  "prefer same superscript": () =>
    assert.deepEqual(L.diffTex("x^2+x^3", "x^3+x^2").indices, [3, 4, 2, 0, 1]),
  "prefer same fraction": () =>
    assert.deepEqual(
      L.diffTex("\\frac{a}{b}=\\frac{b}{a}", "\\frac{b}{a}=\\frac{a}{b}").indices,
      [3, 4, 2, 0, 1],
    ),
  "same subscript pairing": () =>
    assert.deepEqual(L.diffTex("x_i+x_j", "x_j+x_i").indices, [3, 4, 2, 0, 1]),
  "new operator": () => assert.equal(L.diffTex("ab", "a\\cdot b").indices[1], -1),
  "repeated expansion": () => assert.deepEqual(L.diffTex("x+y", "x+x+y").indices, [0, 1, 0, 1, 2]),
  "manual substitution": () =>
    assert.deepEqual(L.diffTex("a=b", "z=b", { a: "z" }).indices, [0, 1, 2]),
  "Greek symbols": () =>
    assert.deepEqual(L.diffTex("\\alpha+\\beta", "\\beta+\\alpha").indices, [2, 1, 0]),
  "macro offset cannot overwrite input": () =>
    assert.equal(L.texTree("\\R=2", { "\\R": "\\mathbb{R}" }).tokens[0].key, "="),
  "AST honors trust": () => assert.throws(() => L.texTree("\\href{https://example.org}{x}")),
  "AST respects expansion budget": () => assert.throws(() => L.texTree("\\R", { "\\R": "\\R" })),
  "invalid substitutions": () => assert.throws(() => scene("1", "2", { substitutions: { a: 3 } })),
  "explicit ids remain stable": () =>
    assert.equal(L.texTree("\\htmlId{a}{x}").marked, "\\htmlId{a}{x}"),
  "braced marks remain stable": () => assert.equal(L.texTree("{{x}}+{{y}}").marked, "{{x}}+{{y}}"),
}
for (const [key, fn] of Object.entries(fixtures)) test("TeX syntax • " + key, fn)
let session, page
before(async () => {
  session = await browserSession()
  page = session.page
})
after(async () => {
  await session?.close()
  assert.deepEqual(session?.errors, [])
})
const show = (t) => page.evaluate((t) => load(t), t)
test("GPU • fraction transfer has a clear lane and independent trail", async () => {
  await show(scene())
  const r = await page.evaluate(() => {
    p.seek(2.5)
    const flights = [...document.querySelectorAll("[data-flip]")]
    const y = (v) => flights.find((e) => e.textContent === v).getBoundingClientRect().y
    return {
      n: flights.length,
      lane: y("c") > y("=") + 54,
      matrices: flights.every((e) => e.style.transform.startsWith("matrix3d(")),
      trail: document.querySelectorAll(".ly-trail").length,
      rule: getComputedStyle(document.querySelector(".ly-old")).opacity,
    }
  })
  assert.equal(r.n, 6)
  assert.ok(r.lane && r.matrices && r.trail >= 5 && +r.rule < 0.3)
})
test("GPU • spacing glue never scales a letter", async () => {
  await show(scene())
  const scales = await page.evaluate(() => {
    p.seek(1)
    return [...document.querySelectorAll("[data-flip]")].map(
      (e) => new DOMMatrix(e.style.transform).a,
    )
  })
  for (const n of scales) assert.ok(Math.abs(n - 1) < 1e-4)
})
test("GPU • no synchronous layout reads over 180 seeks from a cold cue", async () => {
  await show(scene())
  const reads = await page.evaluate(() => {
    let reads = 0
    const restore = []
    for (const [proto, key] of [
      [Element.prototype, "getBoundingClientRect"],
      [Range.prototype, "getBoundingClientRect"],
      [window, "getComputedStyle"],
    ]) {
      const fn = proto[key]
      proto[key] = function (...args) {
        reads++
        return fn.apply(this, args)
      }
      restore.push(() => (proto[key] = fn))
    }
    for (let i = 0; i < 180; i++) p.seek(1 + i / 60)
    restore.forEach((f) => f())
    return reads
  })
  assert.equal(reads, 0)
})
test("GPU • Chromium keeps its layout count through a full opacity crossing in both directions", async () => {
  await show(scene())
  const cdp = await page.context().newCDPSession(page)
  const count = async () =>
    (await cdp.send("Performance.getMetrics")).metrics.find((m) => m.name === "LayoutCount").value
  try {
    await cdp.send("Performance.enable")
    await page.evaluate(async () => {
      p.seek(1.1)
      await document.fonts.ready
      for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame)
    })
    const before = await count()
    const trace = await page.evaluate(async () => {
      const c = document.querySelector('[data-flip="ly3"]')
      const poses = new Set()
      for (let n = 0; n <= 60; n++) {
        p.seek(1.1 + 2.8 * (1 - Math.abs(n - 30) / 30))
        poses.add(c.style.transform)
        await new Promise(requestAnimationFrame)
      }
      await new Promise(requestAnimationFrame)
      return [poses.size, c.isConnected]
    })
    assert.equal(await count(), before)
    assert.ok(trace[0] >= 30 && trace[1])
  } finally {
    await cdp.detach()
  }
})
test("GPU • actual text selection follows a moving c on pause", async () => {
  await show(scene())
  await page.evaluate(() => p.seek(2.5))
  const q = await page.locator('[data-flip="ly3"]').boundingBox()
  await page.mouse.move(q.x + 1, q.y + q.height / 2)
  await page.mouse.down()
  await page.mouse.move(q.x + q.width - 1, q.y + q.height / 2, { steps: 12 })
  await page.mouse.up()
  assert.ok((await page.evaluate(() => getSelection().toString())).includes("c"))
  assert.ok(
    await page.evaluate(() => {
      p.seek(2.6)
      p.pause()
      return getSelection().toString().includes("c")
    }),
  )
})
test("GPU • reverse seeks reuse the same geometry and restore clean KaTeX", async () => {
  await show(scene())
  const r = await page.evaluate(() => {
    const transforms = () =>
      [...document.querySelectorAll("[data-flip]")].map((el) => el.style.transform)
    p.seek(1.76)
    const a = transforms()
    p.seek(5)
    const end = [
      document.querySelector(".ly-type").dataset.latex,
      document.querySelectorAll(".ly-old,[data-flip],.ly-trail").length,
    ]
    p.seek(1.76)
    const b = transforms()
    p.seek(0.3)
    return { a, b, end, start: document.querySelector(".ly-type").dataset.latex }
  })
  assert.deepEqual(r.a, r.b)
  assert.deepEqual(r.end, [dest, 0])
  assert.equal(r.start, source)
})
test("GPU • stable clones after repeated reverse traversal", async () => {
  await show(scene("x(y+z)", "xy+xz"))
  assert.deepEqual(
    await page.evaluate(() =>
      [2.5, 4.5, 0.1, 2.5, 1, 3].map((t) => {
        p.seek(t)
        return document.querySelectorAll('[data-flip="ly0"]').length
      }),
    ),
    [2, 0, 0, 2, 2, 2],
  )
})
test("GPU • no untrusted markup in invalid transition", async () => {
  await show(scene("x", "\\htmlStyle{color:red}{x}"))
  assert.ok(
    await page.evaluate(() => {
      p.seek(2)
      return p.audit().broken.length
    }),
  )
})
test("GPU • live substitutions crossfade unlike terms", async () => {
  await show(scene("a=b", "z=b", { substitutions: { a: "z" } }))
  assert.ok(
    await page.evaluate(() => {
      p.seek(1.9)
      const el = document.querySelector('[data-flip="ly0"]')
      return el.textContent === "z" && +el.style.opacity > 0 && +el.style.opacity < 1
    }),
  )
})

import { showcase } from "lyranim/showcase"

// The formula's outer box catches a moving term clipping the next row.
// Its internal geometry is a second test, including retiring operators
// and rules. A zero-width clone at birth has not painted any ink yet.
for (const n of [24, 28, 34])
  for (const theme of ["obsidian-cinema", "warm-monograph"]) {
    test(
      "GPU • " + showcase[n - 1].title + " clears glyphs and other rows at 60 Hz • " + theme,
      async () => {
        const result = await page.evaluate(
          async (tape) => {
            await load(tape)
            let moving = 0,
              rules = 0
            const failures = []
            for (let frame = 0; frame <= 600; frame++) {
              p.seek(frame / 60)
              const r = p.audit()
              if (r.overlaps.length || r.clipped.length || r.contrast.length || r.broken.length)
                failures.push({ frame, r })
              for (const el of document.querySelectorAll("[data-transition]")) {
                const previous = []
                for (const node of el.querySelectorAll(
                  "[data-term],.frac-line,.mbin,.mrel,.mopen,.mclose,.mpunct,.mord,.mop",
                )) {
                  if (
                    node.parentElement.closest("[data-term]") ||
                    (!node.dataset.term && node.childElementCount)
                  )
                    continue
                  let opacity = 1
                  for (let v = node; v !== el; v = v.parentElement) {
                    const style = getComputedStyle(v)
                    opacity *= style.visibility === "hidden" ? 0 : +style.opacity
                  }
                  if (!opacity) continue
                  const range = document.createRange()
                  range.selectNodeContents(node)
                  const rule = node.classList.contains("frac-line")
                  const a = rule ? node.getBoundingClientRect() : range.getBoundingClientRect()
                  if (!a.width || !a.height) continue
                  if (rule) rules++
                  else {
                    const paper = L.themes[tape.theme].paper
                    const ink =
                      "#" +
                      getComputedStyle(node)
                        .color.match(/\d+/g)
                        .slice(0, 3)
                        .map((c) => Number(c).toString(16).padStart(2, "0"))
                        .join("")
                    const ratio = L.contrast(
                      paper,
                      L.hexMix(paper, ink, opacity * Number(getComputedStyle(el).opacity)),
                    )
                    if (ratio < 4.5)
                      failures.push({ frame, text: node.textContent, opacity, ratio })
                  }
                  if (node.dataset.flip) moving++
                  const term = node.textContent || "fraction bar"
                  for (const [name, b] of previous) {
                    const dx = Math.min(b.right, a.right) - Math.max(b.left, a.left)
                    const dy = Math.min(b.bottom, a.bottom) - Math.max(b.top, a.top)
                    if (dx > 0.01 && dy > 0.01) failures.push({ frame, name, term, dx, dy })
                  }
                  previous.push([term, a])
                }
              }
            }
            return { failures: failures.slice(0, 2), moving, rules }
          },
          { ...showcase[n - 1], theme },
        )
        assert.deepEqual(result.failures, [])
        assert.ok(result.moving > 30)
        if (n !== 24) assert.ok(result.rules > 10)
      },
    )
  }

const linkTape = (align) => ({
  version: 1,
  title: "A moving premise",
  duration: 5,
  blocks: [
    {
      id: "test",
      start: 0,
      height: 540,
      focus: [{ start: 1, duration: 3, zoom: 1.03, center: [482, 265] }],
      items: [
        L.tex("\\htmlId{lhs}{x}+y", [414, 120], {
          size: 46,
          align,
          effects: [
            {
              kind: "match",
              start: 1,
              duration: 3,
              tex: "y+\\frac{1}{\\htmlId{lhs}{x}}",
              pathArc: -0.9,
            },
            { kind: "move", start: 0.25, duration: 4, to: [540, 168] },
            { kind: "indicate", start: 1, duration: 3 },
          ],
        }),
        L.tex("\\htmlId{rhs}{x}=1", [513, 390], {
          align,
          size: 39,
          effects: [
            { kind: "write", start: 0.15, duration: 0.55 },
            { kind: "move", start: 1, duration: 3, to: [432, 371] },
            { kind: "cancel", start: 4, duration: 0.9, ids: ["rhs"] },
          ],
        }),
        L.connect("lhs", "rhs"),
      ],
    },
  ],
})
test("GPU • no geometry reads from connected arrows or cancellation across cold and reversed cues", async () => {
  await show(linkTape("right"))
  const reads = await page.evaluate(() => {
    const reads = {},
      restore = []
    for (const [proto, key] of [
      [Element.prototype, "getBoundingClientRect"],
      [Range.prototype, "getBoundingClientRect"],
      [window, "getComputedStyle"],
      [HTMLElement.prototype, "offsetWidth"],
      [HTMLElement.prototype, "offsetHeight"],
      [Element.prototype, "clientWidth"],
      [Element.prototype, "clientHeight"],
    ]) {
      const d = Object.getOwnPropertyDescriptor(proto, key),
        f = d.get ? "get" : "value"
      Object.defineProperty(proto, key, {
        ...d,
        [f]: function (...args) {
          reads[key] = (reads[key] ?? 0) + 1
          return d[f].apply(this, args)
        },
      })
      restore.push(() => Object.defineProperty(proto, key, d))
    }
    try {
      for (let i = 0; i <= 600; i++) p.seek(5 - Math.abs(i - 300) / 60)
    } finally {
      restore.forEach((fn) => fn())
    }
    return reads
  })
  assert.deepEqual(reads, {})
})
for (const align of ["left", "center", "right"])
  test(
    "GPU • formula links follow " +
      align +
      " alignment under simultaneous scale, camera motion and transfer",
    async () => {
      await show(linkTape(align))
      const { max, travel } = await page.evaluate(() => {
        let max = 0,
          minX = Infinity,
          maxX = -Infinity
        for (let i = 10; i <= 300; i++) {
          p.seek(i / 60)
          const root = document.querySelector(".ly-frame")
          const terms = L.terms(root, root)
          const line = root.querySelector('path[data-item="2"]')
          const start = line.getPointAtLength(0),
            shaft = line.getPointAtLength(line.getTotalLength())
          // The apex docks at the original endpoint. Keep the cap buried under the head.
          const [x, y] = line.nextElementSibling
            .getAttribute("d")
            .split("L")[1]
            .split(" ")
            .map(Number)
          const end = { x, y }
          const a = terms.find((v) => v.id === "lhs"),
            b = terms.find((v) => v.id === "rhs")
          minX = Math.min(minX, start.x)
          maxX = Math.max(maxX, start.x)
          max = Math.max(
            max,
            Math.abs(Math.hypot(end.x - shaft.x, end.y - shaft.y) - 6.3),
            Math.abs(start.x - a.at[0]),
            Math.abs(start.y - (a.box.y + a.box.h + 12)),
            Math.abs(end.x - b.at[0]),
            Math.abs(end.y - (b.box.y - 12)),
          )
        }
        return { max, travel: maxX - minX }
      })
      assert.ok(travel > 160, String(travel))
      assert.ok(max < 0.06, "Dock error " + max + " CSS px")
    },
  )

for (const theme of ["obsidian-cinema", "warm-monograph"]) {
  test(
    "v6 • dependency arrow follows two classroom blocks and web font metrics • " + theme,
    async () => {
      await page.evaluate(
        (theme) =>
          load(
            {
              version: 6,
              viewport: { width: 960 },
              title: "Terms",
              source: "https://example.org",
              chapterId: "terms",
              durationMs: 3000,
              continuity: { macros: {}, colors: {} },
              strokes: [],
              blocks: [
                {
                  id: "a",
                  height: 260,
                  title: "Term A",
                  kind: "latex_derivation",
                  tex: "x+\\htmlId{lhs}{yz}=m",
                },
                {
                  id: "b",
                  height: 330,
                  title: "Term B",
                  kind: "latex_derivation",
                  tex: "\\htmlId{rhs}{yz}=m-x",
                },
              ],
              timeline: [
                { blockId: "a", action: "reveal_block", tStartMs: 0, tEndMs: 3000 },
                { blockId: "b", action: "reveal_block", tStartMs: 600, tEndMs: 3000 },
                {
                  blockId: "b",
                  action: "connect_terms_arrow",
                  termIds: ["lhs", "rhs"],
                  tStartMs: 850,
                  tEndMs: 2900,
                },
              ],
            },
            { theme },
          ),
        theme,
      )
      const r = await page.evaluate(() => {
        const f = Element.prototype.getBoundingClientRect
        let reads = 0
        Element.prototype.getBoundingClientRect = function (...args) {
          reads++
          return f.apply(this, args)
        }
        try {
          for (let i = 0; i < 120; i++) p.seek(2.85 - i / 60)
        } finally {
          Element.prototype.getBoundingClientRect = f
        }
        const page = document.querySelector(".ly-page")
        const line = page.querySelector(".ly-arrows path")
        const terms = L.terms(page, page)
        const a = terms.find((t) => t.id === "lhs"),
          b = terms.find((t) => t.id === "rhs")
        const start = line.getPointAtLength(0),
          shaft = line.getPointAtLength(line.getTotalLength())
        const [x, y] = line.nextElementSibling
          .getAttribute("d")
          .split("L")[1]
          .split(" ")
          .map(Number)
        const end = { x, y }
        return {
          reads,
          color: getComputedStyle(a.node).color,
          heights: line
            .getAttribute("d")
            .match(/^M[\d.]+ ([\d.]+)H.* V[\d.]+ Q20 ([\d.]+) /)
            ?.slice(1)
            .map(Number),
          err: Math.max(
            Math.abs(Math.hypot(end.x - shaft.x, end.y - shaft.y) - 6.3),
            Math.abs(start.x - a.at[0]),
            Math.abs(start.y - a.box.y - a.box.h - 7),
            Math.abs(end.x - b.at[0]),
            Math.abs(end.y - b.box.y + 7),
          ),
        }
      })
      assert.equal(r.reads, 0)
      assert.equal(r.heights?.length, 2)
      assert.deepEqual(
        r.heights,
        r.heights.map((v) => Math.round(v * 1000) / 1000),
      )
      assert.ok(r.err < 0.05, JSON.stringify(r))
      assert.equal(r.color, theme === "warm-monograph" ? "rgb(139, 76, 3)" : "rgb(255, 202, 115)")
    },
  )
  test("GPU • cancellation slash has non-text contrast on " + theme, async () => {
    await show({ ...linkTape("center"), theme })
    const r = await page.evaluate(() => {
      p.seek(5)
      const node = document.querySelector(".ly-cancel")
      const c = getComputedStyle(node, "::after").backgroundColor
      const bg = getComputedStyle(document.querySelector(".ly-frame")).backgroundColor
      const hex = (s) =>
        "#" +
        s
          .match(/\d+/g)
          .map((v) => (+v).toString(16).padStart(2, "0"))
          .join("")
      return L.contrast(hex(bg), L.hexMix(hex(bg), hex(c), +getComputedStyle(node).opacity))
    })
    assert.ok(r >= 3, String(r))
  })
}

test("GPU • scale unmatched terms and retire the fraction rule independently", async () => {
  const tape = scene(source, dest, { unmatched: "scale" })
  await show(tape)
  const result = await page.evaluate(() => {
    const read = (t) => {
      p.seek(t)
      const dot = [...document.querySelectorAll(".ly-type [data-term]")].find(
        (v) => v.textContent === "⋅" || v.textContent === "·",
      )
      let fade = 1
      for (let v = document.querySelector(".ly-old .frac-line"); v; v = v.parentElement)
        fade *= Number(getComputedStyle(v).opacity)
      return {
        bar: fade,
        dot: new DOMMatrix(dot.style.transform).a,
        alpha: +getComputedStyle(dot).opacity,
      }
    }
    return [read(1.65), read(3), read(3.95), read(1.65)]
  })
  assert.ok(result[0].bar > 0 && result[0].bar < 1)
  assert.equal(result[0].dot, 0)
  assert.ok(result[1].dot > 0 && result[1].dot < 1)
  assert.equal(result[1].bar, 0)
  assert.equal(result[2].dot, 1)
  assert.ok(result.every((r) => r.alpha === 1))
  assert.deepEqual(result[0], result[3])
})
test("GPU • reject unknown unmatched transitions and text reveal modes", () => {
  assert.throws(() => scene(source, dest, { unmatched: "fly" }))
  assert.throws(() =>
    L.scene("bad", function* () {
      yield L.Write(L.tex("x", [500, 300], { reveal: "fly" }))
    }),
  )
})

const matrix = (contents) => "\\begin{pmatrix}" + contents + "\\end{pmatrix}"
const groupCases = [
  ["swap rows", matrix("a&b\\\\c&d"), matrix("c&d\\\\a&b"), [2, 3, 0, 1]],
  [
    "swap repeated labels with their rows",
    matrix("p&q\\\\p&r"),
    matrix("p&r\\\\p&q"),
    [2, 3, 0, 1],
  ],
  ["swap columns", matrix("a&b\\\\c&d"), matrix("b&a\\\\d&c"), [1, 0, 3, 2]],
  ["transpose", matrix("a&b\\\\c&d"), matrix("a&c\\\\b&d"), [0, 2, 1, 3]],
  [
    "transpose three rows",
    matrix("1&2&3\\\\4&5&6\\\\7&8&9"),
    matrix("1&4&7\\\\2&5&8\\\\3&6&9"),
    [0, 3, 6, 1, 4, 7, 2, 5, 8],
  ],
  ["diagonal", matrix("a&b\\\\c&d"), matrix("d&b\\\\c&a"), [3, 1, 2, 0]],
  ["wide capitals", matrix("V&W\\\\X&Y"), matrix("X&Y\\\\V&W"), [2, 3, 0, 1]],
  ["subscript versus exponent", "x_i+x^i", "x^i+x_i", [3, 4, 2, 0, 1]],
  ["unbraced accent arguments", "\\hat y+\\vec x", "\\vec x+\\hat y", [2, 1, 0]],
]
for (const [name, a, b, ids] of groupCases) {
  test("TeX syntax • " + name, () => {
    const diff = L.diffTex(a, b)
    assert.deepEqual(diff.indices, ids)
    for (const term of [diff.from, diff.to]) {
      const markup = L.markup(term.marked)
      assert.equal(markup.match(/\bid="ly\d+"/g)?.length, ids.length)
    }
  })
  test("GPU • " + name + " keeps separate glyphs in both directions", async () => {
    await show(scene(a, b))
    const result = await page.evaluate(() => {
      let minGap = Infinity,
        minEdge = Infinity,
        minTerms = Infinity,
        fences = 0
      for (let frame = 0; frame < 360; frame++) {
        const i = frame < 180 ? frame : 359 - frame
        p.seek(1 + i / 60)
        const boxes = []
        for (const el of document.querySelectorAll("[data-flip]")) {
          const range = document.createRange()
          range.selectNodeContents(el)
          boxes.push(range.getBoundingClientRect())
        }
        minTerms = Math.min(minTerms, boxes.length)
        const extras = []
        for (const el of document.querySelectorAll(".mopen,.mclose")) {
          let opacity = 1
          for (let a = el; a; a = a.parentElement) opacity *= Number(getComputedStyle(a).opacity)
          if (opacity > 0) {
            const r = el.getBoundingClientRect()
            if (r.width) {
              extras.push(r)
              fences++
            }
          }
        }
        boxes.forEach((q, j) => {
          minEdge = Math.min(minEdge, q.left, q.top, 960 - q.right, 540 - q.bottom)
          for (const r of [...boxes.slice(0, j), ...extras])
            minGap = Math.min(
              minGap,
              Math.max(q.left - r.right, r.left - q.right, q.top - r.bottom, r.top - q.bottom),
            )
        })
      }
      return { minGap, minEdge, minTerms, fences }
    })
    assert.equal(result.minTerms, ids.length)
    assert.ok(result.minEdge > 0, JSON.stringify(result))
    assert.ok(result.minGap >= -0.001, JSON.stringify(result))
    if (a.startsWith("\\begin")) assert.ok(result.fences > 0)
  })
}

for (const [name, expr, keys] of [
  ["double-braced denominator", "\\frac{p}{{q}}", "pq"],
  ["expression in a nested denominator", "\\frac{p}{{x}+{y}}", "px+y"],
  ["binomial arguments", "\\binom{{a}}{{b}}", "ab"],
  ["root after whitespace", "\\sqrt {{x}}", "x"],
  ["braced scripts", "a_{{i}}^{{j}}", "aij"],
  ["outer sum of grouped terms", "{{x}+{y}}", "x+y"],
]) {
  test("TeX arguments • " + name, () => {
    assert.equal(L.instrument(expr), expr)
    const { tokens, marked } = L.texTree(expr)
    assert.equal(tokens.map((p) => p.key).join(""), keys)
    assert.equal((L.markup(marked).match(/id="ly/g) ?? []).length, keys.length)
  })
}
test("TeX arguments • deliberate marks around a whole fraction and a scripted base", () => {
  assert.equal(
    L.instrument("{{\\frac{1}{{x}}}}^2+\\left({{y}}\\right)"),
    "\\htmlId{ly0}{\\frac{1}{{x}}}^2+\\left(\\htmlId{ly1}{y}\\right)",
  )
})
test("TeX arguments • a macro inside a mark resolves with the active continuity", () => {
  const input = "\\frac{a}{{b}}+{{\\mySum}}"
  const markup = L.markup(input, { "\\mySum": "x+y" })
  assert.match(markup, /mfrac/)
  assert.equal((markup.match(/id="ly/g) ?? []).length, 1)
  assert.throws(() => L.markup(input, { "\\mySum": "\\href{https://example.com}{x}" }))
})
test("GPU • nested denominators remain separate terms in a selective transfer", async () => {
  const from = "\\frac{a}{{b+c}}=d"
  await show(scene(from, "a=(b+c)d"))
  const counts = await page.evaluate(() =>
    [0, 2.5, 5, 2.5, 0].map((t) => {
      p.seek(t)
      if (p.root.querySelector("[data-broken]")) throw Error("Invalid nested fraction")
      return [
        p.root.querySelectorAll("[data-flip]").length,
        p.root.querySelector(".ly-type")?.dataset.latex,
      ]
    }),
  )
  assert.deepEqual(
    counts.map(([n]) => n),
    [0, 6, 0, 6, 0],
  )
  assert.equal(counts[0][1], from)
  assert.equal(counts[4][1], from)
})
