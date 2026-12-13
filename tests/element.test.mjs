import { test, before, after } from "node:test"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { chromium } from "playwright"
import { build } from "esbuild"
import * as L from "lyranim"
import { standaloneHTML } from "../scripts/standalone.mjs"
import { createLyranimPlayer } from "lyranim/react"
import * as React from "react"
import { renderToString } from "react-dom/server"
const file = join(process.cwd(), "dist/lyranim-embed.global.js")
const data = {
  version: 1,
  title: "Element",
  duration: 4,
  blocks: [
    {
      start: 0,
      id: "scene",
      height: 540,
      items: [
        L.tex("\\frac{a+b}{c}=d", [480, 270], {
          size: 48,
          effects: [{ kind: "match", tex: "a+b=c\\cdot d", start: 1, duration: 1 }],
        }),
        L.path([
          [98, 85],
          [700, 94],
        ]),
      ],
    },
  ],
}
const dir = mkdtempSync(join(tmpdir(), "ly-embed-"))
let browser
const errors = []
before(async () => {
  browser = await chromium.launch()
})
after(async () => {
  await browser.close()
  rmSync(dir, { force: true, recursive: true })
  assert.deepEqual(errors, [])
})
async function page(body = "<lyranim-player></lyranim-player>", script = true) {
  const p = await browser.newPage({ viewport: { width: 960, height: 720 } })
  p.setDefaultTimeout(5000)
  p.on("pageerror", (e) => errors.push(e.message.slice(0, 300)))
  await p.route(/^https?:/, (route) => {
    errors.push(route.request().url().slice(0, 300))
    return route.abort()
  })
  await p.setContent("<!doctype html><style>body{margin:0}</style>" + body)
  if (script) await p.addScriptTag({ path: file })
  return p
}
test("Embed • Node import and React server render need no DOM", async () => {
  assert.equal(L.defineLyranim(), undefined)
  assert.equal((await import("lyranim/element")).defineLyranim, L.defineLyranim)
  assert.equal((await import("lyranim/dist/adapters/lyran-ai-v6")).adaptTape, L.adaptTape)
  assert.equal((await import("lyranim/dist/adapters/lyran-ai-v6.js")).adaptTape, L.adaptTape)
  const Player = createLyranimPlayer(React)
  assert.match(
    renderToString(React.createElement(Player, { mode: "scroll", tape: data })),
    /<lyranim-player mode="scroll"/,
  )
})
test("Embed • one self-contained script and no external assets", async () => {
  const p = await page(
    "<style>.katex,.ly-type{display:none}</style><lyranim-player></lyranim-player><lyranim-player mode='scroll'></lyranim-player>",
    false,
  )
  await p.evaluate(
    (data) => document.querySelectorAll("lyranim-player").forEach((el) => (el.tape = data)),
    data,
  )
  await p.addScriptTag({ path: file })
  const r = await p.evaluate(async () => {
    const [a, b] = document.querySelectorAll("lyranim-player")
    const [u, v] = await Promise.all([a.ready, b.ready])
    const faces = [...document.fonts]
    return [
      u.root.className,
      v.root.className,
      a.shadowRoot.querySelector(".katex").getBoundingClientRect().width,
      document.querySelectorAll("[data-lyranim-fonts]").length,
      faces.length,
      faces.some((f) => f.status === "loaded"),
      u.audit().broken,
      v.audit().broken,
      customElements.get("lyranim-player") === Lyranim.defineLyranim(),
    ]
  })
  assert.equal(r[0], "ly-player ly-cinema")
  assert.equal(r[1], "ly-player ly-classroom")
  assert.ok(r[2] > 90)
  assert.deepEqual(r.slice(3), [1, 20, true, [], [], true])
  assert.match(readFileSync(file, "utf8"), /Reserved Font Names/)
  await p.close()
})
test("Embed • programmatic seek, switch modes, themes and preserve selection", async () => {
  const p = await page()
  const result = await p.evaluate(async (data) => {
    const el = document.querySelector("lyranim-player")
    const events = []
    el.addEventListener("lyranim-timeupdate", (e) => events.push(e.detail))
    const ready = el.ready
    el.tape = data
    const player = await ready
    el.currentTime = 2.8
    el.playbackRate = 1.5
    el.setAttribute("theme", "warm-monograph")
    el.setAttribute("mode", "scroll")
    const isScroll = player.root.classList.contains("ly-classroom")
    el.setAttribute("mode", "cinema")
    const math = player.root.querySelector("[data-latex]")
    const time = el.currentTime
    return [
      el.player === player,
      isScroll,
      time,
      el.playbackRate,
      events.includes(time),
      math.dataset.latex,
      getComputedStyle(math).userSelect,
      player.root.querySelector(".ly-frame").style.background,
    ]
  }, data)
  assert.deepEqual(result, [
    true,
    true,
    2.8,
    1.5,
    true,
    "a+b=c\\cdot d",
    "text",
    "rgb(250, 248, 243)",
  ])
  const formula = p.locator(".ly-type")
  const box = await formula.boundingBox()
  await p.mouse.move(box.x + 2, box.y + box.height / 2)
  await p.mouse.down()
  await p.mouse.move(box.x + box.width - 1, box.y + box.height / 2, { steps: 18 })
  await p.mouse.up()
  assert.ok((await p.evaluate(() => getSelection().toString())).includes("b"))
  await p.close()
})
test("Embed • disconnect destroys playback and reconnect seeks back", async () => {
  const p = await page()
  const r = await p.evaluate(async (t) => {
    const el = document.querySelector("lyranim-player")
    el.tape = t
    const a = await el.ready
    el.seek(2)
    await el.play()
    el.remove()
    const stopped = !a.playing && !a.root.isConnected && !el.player
    document.body.append(el)
    const b = await el.ready
    return [stopped, b !== a, el.shadowRoot.querySelectorAll(".ly-player").length, b.time]
  }, data)
  assert.deepEqual(r, [true, true, 1, 2])
  await p.close()
})
test("Embed • deferred JSON children never execute code", async () => {
  const p = await page()
  const r = await p.evaluate(async (t) => {
    const el = document.querySelector("lyranim-player")
    const script = document.createElement("script")
    script.type = "application/json"
    script.textContent = JSON.stringify(t)
    el.append(script)
    const b = await el.ready
    return [b.tape.title, el.shadowRoot.querySelectorAll(".ly-player").length]
  }, data)
  assert.deepEqual(r, ["Element", 1])
  await p.close()
})
test("Embed • abort stale fetch, recover from bad data and report errors once", async () => {
  const p = await page("", true)
  let requests = 0
  await p.route("https://scene.test/**", async (route) => {
    requests++
    if (route.request().url().endsWith("slow"))
      await new Promise((resolve) => setTimeout(resolve, 150))
    return route.fulfill({
      body: JSON.stringify({ ...data, title: "Stale" }),
      headers: { "Access-Control-Allow-Origin": "*" },
    })
  })
  const result = await p.evaluate(async (t) => {
    const el = document.createElement("lyranim-player"),
      events = []
    el.addEventListener("lyranim-error", () => events.push("error"))
    el.addEventListener("lyranim-ready", (e) => events.push(e.detail.tape.title))
    el.src = "https://scene.test/slow"
    document.body.appendChild(el)
    await new Promise((resolve) => setTimeout(resolve, 40))
    el.tape = t
    await el.ready
    await new Promise((resolve) => setTimeout(resolve, 180))
    el.src = "data:application/json,not_a_scene"
    await el.ready.catch(() => {})
    el.src =
      "data:application/json," + encodeURIComponent(JSON.stringify({ ...t, title: "Recovered" }))
    await el.ready
    return events
  }, data)
  assert.equal(requests, 1)
  assert.deepEqual(result, ["Element", "error", "Recovered"])
  await p.close()
})
test("Embed • src handles a TikZ picture and a single request before upgrade", async () => {
  const p = await page(
    '<lyranim-player src="https://scene.test/test.tex" mode="scroll" theme="warm-monograph"></lyranim-player>',
    false,
  )
  let requests = 0
  await p.route("https://scene.test/test.tex", (r) => {
    requests++
    return r.fulfill({
      body: "\\draw (0,0) -- (2,1);",
      headers: { "Access-Control-Allow-Origin": "*" },
    })
  })
  await p.addScriptTag({ path: file })
  assert.equal(
    await p.evaluate(async () => {
      const p = await document.querySelector("lyranim-player").ready
      return p.root.classList.contains("ly-classroom")
    }),
    true,
  )
  assert.equal(requests, 1)
  await p.close()
})
test("Embed • loop fires ended events without leaking extra frames", async () => {
  const p = await page('<lyranim-player loop autoplay controls="false"></lyranim-player>')
  await p.evaluate((t) => {
    const el = document.querySelector("lyranim-player")
    window.ends = 0
    el.addEventListener("lyranim-ended", () => {
      if (++ends === 2) el.removeAttribute("loop")
    })
    el.tape = { ...t, duration: 0.09 }
  }, data)
  await p.waitForFunction(() => ends === 2)
  assert.equal(
    await p.evaluate(() => document.querySelector("lyranim-player").player.playing),
    false,
  )
  await p.close()
})
test("Embed • exported SVG from shadow host retains styles and fonts", async () => {
  const p = await page()
  const r = await p.evaluate(async (t) => {
    document.querySelector("lyranim-player").tape = t
    await document.querySelector("lyranim-player").ready
    const result = await Lyranim.toSVG(t, 0)
    return [
      result.includes(".katex"),
      result.includes("data:font/woff2"),
      document.querySelectorAll(".ly-paper").length,
    ]
  }, data)
  assert.deepEqual(r, [true, true, 0])
  await p.close()
})
test("Standalone • safe JSON in local HTML with no network and no code evaluation", async () => {
  const p = await page("", false)
  const title = "</title><script>globalThis.injection=true</script>"
  const tape = {
    ...data,
    title,
    metadata: { note: "</script><script>globalThis.injection=true</script>" },
  }
  const html = standaloneHTML(tape, { theme: "warm-monograph", time: 2.5 })
  const name = join(dir, "offline.html")
  writeFileSync(name, html)
  await p.goto(pathToFileURL(name).href)
  await p.waitForFunction(() => document.querySelector("lyranim-player").player)
  const r = await p.evaluate(async () => {
    const p = await document.querySelector("lyranim-player").ready
    return [
      document.title,
      p.tape.title,
      p.time,
      !!globalThis.injection,
      p.audit().broken,
      document.fonts.size,
    ]
  })
  assert.deepEqual(r, [title, title, 2.5, false, [], 20])
  await p.close()
})
test("Standalone • CLI bundle-html and export agree", () => {
  const name = join(dir, "lesson.json"),
    out = join(dir, "lesson.html")
  writeFileSync(name, JSON.stringify(data))
  for (const cmd of ["export", "bundle-html"]) {
    execFileSync(process.execPath, [
      "scripts/lyranim.mjs",
      cmd,
      name,
      "-o",
      out,
      "--time",
      "1.5",
      "--mode",
      "scroll",
    ])
    assert.equal(readFileSync(out, "utf8"), standaloneHTML(data, { time: 1.5, mode: "scroll" }))
  }
})
test("React • real root, imperative ref, reactive properties and cleanup", async () => {
  const p = await page('<div id="mount"></div>')
  const entry = [
    'import * as React from "react";import {createRoot} from "react-dom/client";',
    'import {createLyranimPlayer} from "lyranim/react";const Player=createLyranimPlayer(React);',
    'const app=createRoot(document.getElementById("mount"));const ref=React.createRef();window.loaded=[];',
    "window.render=(tape,theme)=>app.render(React.createElement(Player,{ref,tape,theme,onReady:p=>loaded.push(p.tape.title)}));",
    "window.app=app;window.ref=ref;",
  ].join("\n")
  const buildResult = await build({
    stdin: { contents: entry, resolveDir: process.cwd() },
    bundle: true,
    write: false,
    format: "iife",
    minify: true,
  })
  await p.addScriptTag({ content: buildResult.outputFiles[0].text })
  await p.evaluate((t) => render(t, "obsidian-cinema"), data)
  await p.waitForFunction(() => loaded.length === 1)
  await p.evaluate((t) => {
    ref.current.seek(1)
    render({ ...t, title: "Another" }, "warm-monograph")
  }, data)
  await p.waitForFunction(() => loaded.length === 2)
  const r = await p.evaluate(() => {
    const player = ref.current.player
    app.unmount()
    return [
      loaded,
      ref.current,
      player.root.isConnected,
      player.root.style.getPropertyValue("--paper"),
    ]
  })
  assert.deepEqual(r, [["Element", "Another"], null, false, "#FAF8F3"])
  await p.close()
})

test("Embed • toggling controls keeps ink, live edits and manual classroom detachment", async () => {
  const p = await page('<lyranim-player mode="scroll"></lyranim-player>')
  await p.evaluate(async (t) => {
    const el = document.querySelector("lyranim-player")
    el.tape = {
      ...t,
      sliders: [{ name: "scale", min: 1, max: 4, step: 0.1, value: 1 }],
    }
    window.first = await el.ready
    first.seek(1.2)
    first.setSlider("scale", 3)
  }, data)
  await p.getByText("Pen", { exact: true }).click()
  await p.mouse.move(125, 174)
  await p.mouse.down()
  await p.mouse.move(194, 208, { steps: 6 })
  await p.mouse.up()
  const result = await p.evaluate(async () => {
    const el = document.querySelector("lyranim-player")
    const notes = first.notes
    el.setAttribute("controls", "false")
    const hidden = [".ly-controls", ".ly-sliders"].every((s) => first.root.querySelector(s).hidden)
    const pen = first.root.classList.contains("ly-pen")
    el.removeAttribute("controls")
    const second = await el.ready
    const visible = [".ly-controls", ".ly-sliders", ".ly-live"].every(
      (s) => !second.root.querySelector(s).hidden,
    )
    return [
      hidden,
      pen,
      visible,
      second === first,
      second.time,
      second.state.params.scale,
      second.notes.length,
      notes.length,
      JSON.stringify(second.notes) === JSON.stringify(notes),
      second.root.querySelectorAll(".ly-notes path").length,
    ]
  })
  assert.deepEqual(result, [true, false, true, true, 1.2, 3, 1, 1, true, 1])
  await p.close()
})

test("Embed • captions retain selected math until the next cue", async () => {
  const p = await page()
  const result = await p.evaluate(async (t) => {
    const el = document.querySelector("lyranim-player")
    el.tape = {
      ...t,
      cues: [
        { blockId: "scene", action: "read", tStartMs: 0, tEndMs: 2000, subtitleTex: "y=x^2" },
        {
          blockId: "scene",
          action: "read",
          tStartMs: 2000,
          tEndMs: 3900,
          narrationText: "The square of x",
        },
      ],
    }
    const first = await el.ready
    await el.play()
    el.toggleAttribute("captions", true)
    const isPlaying = first.playing
    first.pause()
    const line = first.root.querySelector(".ly-caption")
    const token = line.querySelector(".katex-html .mord")
    const range = document.createRange()
    range.selectNodeContents(token)
    const selection = window.getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
    for (let i = 0; i < 60; i++) first.seek(i / 30)
    const selected = selection.toString()
    el.toggleAttribute("captions", false)
    const hidden = line.hidden
    el.toggleAttribute("captions", true)
    const kept = token.isConnected
    first.seek(2)
    const plain = line.textContent
    const stale = !!line.querySelector("[data-latex]")
    first.seek(0.5)
    return [
      el.player === first,
      isPlaying,
      selected,
      hidden,
      kept,
      plain,
      stale,
      line.querySelector("[data-latex]")?.dataset.latex,
    ]
  }, data)
  assert.deepEqual(result, [true, true, "y", true, true, "The square of x", false, "y=x^2"])
  await p.close()
})

test("Embed • pending requests survive configuration changes without a second fetch", async () => {
  const p = await page()
  let requests = 0
  let release
  const pending = new Promise((resolve) => {
    release = resolve
  })
  await p.route("https://scene.test/config.json", async (route) => {
    requests++
    await pending
    return route.fulfill({
      body: JSON.stringify(data),
      headers: { "Access-Control-Allow-Origin": "*" },
    })
  })
  const started = p.waitForRequest("https://scene.test/config.json")
  await p.evaluate(() => {
    window.el = document.querySelector("lyranim-player")
    el.src = "https://scene.test/config.json"
    window.loading = el.ready
  })
  await started
  await p.evaluate(() => {
    el.setAttribute("controls", "false")
    el.toggleAttribute("captions", true)
    el.theme = "warm-monograph"
    el.currentTime = 2.5
  })
  release()
  const r = await p.evaluate(async () => {
    const player = await el.ready
    return [
      el.ready === loading,
      player.time,
      player.root.querySelector(".ly-controls").hidden,
      player.root.style.getPropertyValue("--paper"),
    ]
  })
  assert.deepEqual(r, [true, 2.5, true, "#FAF8F3"])
  assert.equal(requests, 1)
  await p.close()
})

test("Embed • the host may use its own host, input and pending properties", async () => {
  const p = await page("<div></div>")
  try {
    const state = await p.evaluate(async (t) => {
      const el = document.createElement("lyranim-player")
      el.host = "container"
      el.input = "chapter"
      el.pending = "review"
      el.tape = t
      document.body.append(el)
      const player = await el.ready
      player.seek(1.5)
      return [
        el.host,
        el.input,
        el.pending,
        el.currentTime,
        el.shadowRoot.querySelectorAll("[data-flip]").length,
      ]
    }, data)
    assert.deepEqual(state, ["container", "chapter", "review", 1.5, 6])
  } finally {
    await p.close()
  }
})

test("Embed • the most recent action takes over a long introduction at the exact millisecond", async () => {
  const p = await page("<lyranim-player captions></lyranim-player>")
  const frames = await p.evaluate(async (t) => {
    const el = document.querySelector("lyranim-player")
    el.tape = {
      ...t,
      cues: [
        {
          blockId: "scene",
          action: "reveal_block",
          tStartMs: 0,
          tEndMs: 4000,
          narrationText: "Read the diagram",
        },
        {
          blockId: "scene",
          action: "highlight_terms",
          tStartMs: 1001,
          tEndMs: 2002,
          subtitleTex: "\\beta",
        },
        {
          blockId: "scene",
          action: "highlight_terms",
          tStartMs: 1500,
          tEndMs: 1700,
          subtitleTex: "\\alpha",
        },
      ],
    }
    const player = await el.ready
    const line = player.root.querySelector(".ly-caption")
    return [0, 1000.99, 1001, 1550, 1700, 2002, 1701, 1500, 1499, 1001, 1000, 4000].map((ms) => {
      player.seek(ms / 1000)
      return line.hidden
        ? null
        : (line.querySelector("[data-latex]")?.dataset.latex ?? line.textContent)
    })
  }, data)
  const n = "Read the diagram",
    b = "\\beta",
    a = "\\alpha"
  assert.deepEqual(frames, [n, n, b, a, b, n, b, a, b, b, n, null])
  await p.close()
})

test("Embed • v6 captions preserve inline mathematics and restore narration after a transfer", async () => {
  const p = await page('<lyranim-player mode="scroll" captions></lyranim-player>')
  const result = await p.evaluate(async () => {
    const el = document.querySelector("lyranim-player")
    el.tape = {
      version: 6,
      viewport: { width: 960 },
      source: "https://example.org/lesson",
      chapterId: "chapter",
      title: "Ledger",
      durationMs: 3900,
      blocks: [{ id: "s", kind: "text", height: 540, title: "Equivalence", text: "Two forms" }],
      continuity: { macros: { "\\xx": "x^2" }, colors: {} },
      strokes: [],
      timeline: [
        {
          blockId: "s",
          action: "reveal_block",
          tStartMs: 0,
          tEndMs: 3900,
          narrationText: "Compare $\\xx$ and $x\\cdot x$.",
        },
        {
          blockId: "s",
          action: "highlight_terms",
          tStartMs: 1001,
          tEndMs: 2002,
          subtitleTex: "\\htmlId{expr}{\\xx}=x\\cdot x",
        },
      ],
    }
    const player = await el.ready
    const line = player.root.querySelector(".ly-caption")
    return [0, 1.001, 1.8, 2.002, 1.002, 0].map((t) => {
      player.seek(t)
      if (line.querySelector("[data-broken]")) throw Error("Broken caption")
      return [...line.querySelectorAll("[data-latex]")].map((el) => el.dataset.latex)
    })
  })
  const n = ["\\xx", "x\\cdot x"],
    s = ["{\\xx}=x\\cdot x"]
  assert.deepEqual(result, [n, s, s, n, s, n])
  await p.close()
})

test("Embed • a scrub at mount stays paused after fonts settle", async () => {
  const tab = await page("<lyranim-player autoplay></lyranim-player>")
  try {
    const pose = await tab.evaluate(async (t) => {
      const el = document.querySelector("lyranim-player")
      el.tape = t
      const input = el.shadowRoot.querySelector(".ly-controls input")
      input.value = input.max
      input.dispatchEvent(new Event("input"))
      const p = await el.ready
      await new Promise(requestAnimationFrame)
      return [p.playing, p.time]
    }, data)
    assert.deepEqual(pose, [false, data.duration])
  } finally {
    await tab.close()
  }
})
test("Embed • pausing during a request cancels pending autoplay and a queued play", async () => {
  const tab = await page("<lyranim-player autoplay></lyranim-player>")
  try {
    const results = await tab.evaluate(async (t) => {
      const el = document.querySelector("lyranim-player")
      const observed = []
      for (const action of ["auto", "play", "normal"]) {
        const blob = new Blob([JSON.stringify(t)], { type: "application/json" })
        const url = URL.createObjectURL(blob)
        el.src = url
        const pending = action === "play" ? el.play() : null
        if (action !== "normal") el.pause()
        const p = await el.ready
        await pending
        observed.push(p.playing)
        URL.revokeObjectURL(url)
      }
      return observed
    }, data)
    assert.deepEqual(results, [false, false, true])
  } finally {
    await tab.close()
  }
})

const inherited =
  "font:italic 800 22px/2 serif;text-transform:uppercase;letter-spacing:1px;word-spacing:4px;direction:rtl"
const outside =
  "<style>body{" +
  inherited +
  '}.ly-type,.katex,svg,path{display:none!important}</style><p id="host">Gallery</p>'

test("Embed • the host keeps its typography and cannot reorder or capitalize a formula", async () => {
  const tab = await page(outside + "<lyranim-player></lyranim-player>")
  try {
    const checks = await tab.evaluate(async (t) => {
      const el = document.querySelector("lyranim-player")
      el.tape = t
      const p = await el.ready
      return [0, 1.45, 2, 1.45, 0].map((time) => {
        p.seek(time)
        const style = getComputedStyle(p.root.querySelector(".katex-html"))
        const host = getComputedStyle(document.querySelector("#host"))
        return [
          style.direction,
          style.textTransform,
          style.letterSpacing,
          style.wordSpacing,
          style.fontStyle,
          style.userSelect,
          host.direction,
          host.textTransform,
          host.letterSpacing,
          host.fontStyle,
        ]
      })
    }, data)
    for (const check of checks)
      assert.deepEqual(check, [
        "ltr",
        "none",
        "normal",
        "0px",
        "normal",
        "text",
        "rtl",
        "uppercase",
        "1px",
        "italic",
      ])
  } finally {
    await tab.close()
  }
})
test("Embed • SVG export before the first player includes only its own styles and typefaces", async () => {
  const tab = await page(outside)
  try {
    const { svg, faceCount, unchanged, metrics } = await tab.evaluate(async (t) => {
      const before = document.body.innerHTML
      const svg = await Lyranim.toSVG(t, 0)
      const unchanged = before === document.body.innerHTML
      const faceCount = document.fonts.size
      const el = document.createElement("lyranim-player")
      document.body.append(el)
      el.tape = t
      const p = await el.ready
      const b = p.root.querySelector(".katex").getBoundingClientRect()
      const c = p.root.querySelector(".katex .katex-base").getBoundingClientRect()
      return { svg, faceCount, unchanged, metrics: [b.width, b.height, c.width, c.height] }
    }, data)
    assert.equal(faceCount, 20)
    assert.equal(unchanged, true)
    assert.equal(svg.match(/data:font\/woff2/g)?.length, 20)
    assert.doesNotMatch(svg, /\.ly-type,\s*\.katex,\s*svg,\s*path/)
    const file = join(dir, "first-export.svg")
    writeFileSync(file, svg)
    await tab.goto(pathToFileURL(file).href)
    const r = await tab.evaluate(async () => {
      const math = document.querySelector(".katex")
      math.getBoundingClientRect()
      await document.fonts.ready
      const b = math.getBoundingClientRect()
      const c = math.querySelector(".katex-base").getBoundingClientRect()
      return [
        b.width,
        b.height,
        c.width,
        c.height,
        document.querySelector("path").getBoundingClientRect().width,
      ]
    })
    assert.deepEqual(r.slice(0, 4), metrics)
    assert.ok(r[0] > 90 && r[3] > 70 && r[4] > 500, JSON.stringify(r))
  } finally {
    await tab.close()
  }
})
test("Embed • a host site's styles cannot change vector metrics or Fourier outlines", async () => {
  const tab = await page("<p class='katex'>Outside the player</p>")
  try {
    const r = await tab.evaluate(
      async ({ t, html }) => {
        const outside = document.querySelector("p")
        const before = getComputedStyle(outside).fontFamily
        async function sample() {
          const pending = Lyranim.toTikzTexMeasured(t, 1450)
          const during = getComputedStyle(outside).fontFamily
          const tex = await pending
          const contours = await Lyranim.glyphContours("\\pi", { resolution: 96 })
          return { during, tex, contours }
        }
        const a = await sample()
        document.body.insertAdjacentHTML("beforeend", html)
        const b = await sample()
        return [
          before,
          a.during,
          a.tex === b.tex,
          a.contours[0].length,
          JSON.stringify(a.contours) === JSON.stringify(b.contours),
          document.querySelectorAll(".ly-frame,.ly-paper").length,
        ]
      },
      { t: data, html: outside },
    )
    assert.equal(r[0], r[1])
    assert.ok(r[2] && r[3] > 30 && r[4], JSON.stringify(r))
    assert.equal(r[5], 0)
  } finally {
    await tab.close()
  }
})
test("Embed • only the isolated worksheet is visible during browser printing", async () => {
  const tab = await page(outside + "<lyranim-player></lyranim-player>")
  try {
    await tab.emulateMedia({ media: "print" })
    const r = await tab.evaluate(async (t) => {
      const el = document.querySelector("lyranim-player")
      el.tape = t
      const p = await el.ready
      const host = document.querySelector("#host")
      const states = []
      window.print = () => {
        const paper = document.querySelector(".ly-paper").shadowRoot
        const view = paper.querySelector(".ly-frame")
        states.push(
          getComputedStyle(host).display,
          view.getBoundingClientRect().width,
          paper.querySelector(".katex").getBoundingClientRect().width,
          getComputedStyle(view).direction,
        )
      }
      await p.exportPage("pdf")
      return [...states, getComputedStyle(host).display, !!document.querySelector(".ly-paper")]
    }, data)
    assert.equal(r[0], "none")
    assert.ok(Math.abs(r[1] - 960 * 0.68) < 0.1 && r[2] > 50, JSON.stringify(r))
    assert.deepEqual(r.slice(3), ["ltr", "block", false])
  } finally {
    await tab.close()
  }
})
