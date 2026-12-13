import { test, before, after } from "node:test"
import assert from "node:assert/strict"
import { chromium } from "playwright"
import { readFileSync } from "node:fs"
import { spawn } from "node:child_process"
import { once } from "node:events"
import { studio } from "../scripts/studio.mjs"
import { parseTape } from "lyranim"

let server, browser, url
before(async () => {
  server = await studio({ port: 0 })
  url = "http://127.0.0.1:" + server.address().port
  browser = await chromium.launch()
})
after(async () => {
  await browser?.close()
  server?.close()
})
async function visit(fn, lang = "tikz") {
  const page = await browser.newPage({ viewport: { width: 1340, height: 840 } })
  page.setDefaultTimeout(9500)
  const errors = []
  page.on("pageerror", (e) => errors.push(e.message))
  try {
    await page.goto(url)
    await page.waitForSelector("#preview [data-latex]")
    if (lang !== "tikz") await page.locator("[data-lang=" + lang + "]").click()
    await fn(page)
    assert.deepEqual(errors, [])
  } finally {
    await page.close()
  }
}
const selected = (p) =>
  p.locator("#code").evaluate((el) => el.value.slice(el.selectionStart, el.selectionEnd))
const setTime = (p, t) =>
  p.locator("#scrub").evaluate((s, t) => {
    s.value = t
    s.dispatchEvent(new Event("input"))
  }, t)
const time = (p) => p.locator("#scrub").evaluate((el) => el.valueAsNumber)
const waitForStatus = (p, word) =>
  p.waitForFunction((word) => document.querySelector("#status").textContent.includes(word), word)

test("Studio • CLI opens only the named project and honors ephemeral ports", async () => {
  const cli = spawn(process.execPath, [
    "scripts/lyranim.mjs",
    "studio",
    "examples/projection.tex",
    "--port",
    "0",
    "--no-open",
  ])
  try {
    const [out] = await once(cli.stdout, "data")
    const local = String(out).match(/http:\/\/127\.0\.0\.1:\d+\//)[0]
    const project = await (await fetch(local + "project")).json()
    assert.equal(project.lang, "tikz")
    assert.equal(project.source, readFileSync("examples/projection.tex", "utf8"))
  } finally {
    cli.kill()
    await once(cli, "exit")
  }
})
test("Studio • asset whitelist, origin and sandbox policies", async () => {
  assert.equal((await fetch(url + "/package.json")).status, 404)
  assert.equal(
    (await fetch(url + "/project", { headers: { origin: "https://example.org" } })).status,
    403,
  )
  assert.equal((await fetch(url + "/strip", { method: "POST", body: "{}" })).status, 403)
  const r = await fetch(url + "/sandbox")
  assert.match(r.headers.get("content-security-policy"), /default-src 'none'/)
  assert.doesNotMatch((await fetch(url)).headers.get("content-security-policy"), /unsafe-eval/)
})
test("Studio • reverse inspect TikZ vertices, curves and native math", () =>
  visit(async (p) => {
    await p.locator('[data-latex="A"]').click()
    assert.match(await selected(p), /^\\node\[left\].*\$A\$/)
    await p.locator("[data-drag=P]").click()
    assert.match(await selected(p), /^\\coordinate \(P\) at/)
    const [x, y] = await p
      .locator("path[data-source]")
      .first()
      .evaluate((path) => {
        const q = path.getPointAtLength(100).matrixTransform(path.getScreenCTM())
        return [q.x, q.y]
      })
    await p.mouse.click(x, y)
    assert.match(await selected(p), /^\\draw\[blue/)
    await p.locator("#code").evaluate((el) => {
      const i = el.value.indexOf("node[right]")
      el.setSelectionRange(i, i)
      el.dispatchEvent(new Event("keyup"))
    })
    assert.equal(await p.locator(".origin").getAttribute("data-latex"), "B")
    await p.locator("#inspect").click()
    assert.equal(await p.locator(".origin").count(), 0)
  }))
test("Studio • velocity, keyframes, stepping, rate, theme, HUD", () =>
  visit(async (p) => {
    assert.ok((await p.locator("#ticks button").count()) >= 5)
    await p.locator("#ticks button").first().click()
    assert.equal(await time(p), 0)
    await p.locator("#next").click()
    assert.ok(Math.abs((await time(p)) - 1 / 60) < 1e-8)
    await p.locator("#stage").click({ position: { x: 5, y: 5 } })
    await p.keyboard.press(",")
    assert.equal(await time(p), 0)
    await p.keyboard.press(".")
    assert.ok(Math.abs((await time(p)) - 1 / 60) < 1e-8)
    await setTime(p, 0.75)
    assert.match(await p.locator("#velocity").textContent(), /1\.25/)
    await p.selectOption("#rate", "2")
    assert.match(await p.locator("#velocity").textContent(), /2\.50/)
    await p.locator("#play").click()
    await p.waitForFunction(() => +document.querySelector("#scrub").value > 1)
    await p.locator("#play").click()
    await p.selectOption("#theme", "warm-monograph")
    assert.equal(
      await p.locator(".ly-frame").evaluate((el) => getComputedStyle(el).backgroundColor),
      "rgb(250, 248, 243)",
    )
    await p.waitForFunction(() => document.querySelector("#fps").textContent.includes("FPS"))
    assert.equal(await p.locator("#issues").textContent(), "0 collisions")
  }))
test("Studio • JSON ranges survive escaped strings, a failed parse and repeated labels", () =>
  visit(async (p) => {
    const q = { kind: "tex", value: "a_{1}", at: [150, 200], size: 32 }
    const tape = {
      version: 1,
      title: '"}:]',
      duration: 3,
      blocks: [{ id: "first", start: 0, height: 540, items: [q, { ...q, at: [450, 200] }] }],
    }
    const src = JSON.stringify(tape)
    await p.fill("#code", src)
    await p.locator("[data-latex]").nth(1).click()
    assert.deepEqual(JSON.parse(await selected(p)), tape.blocks[0].items[1])
    await p.fill("#code", src.slice(0, -1))
    await p.waitForSelector("#status.problem")
    assert.equal(await p.locator("[data-latex]").count(), 2)
    tape.blocks[0].items[1].at = q.at
    await p.fill("#code", JSON.stringify(tape))
    await p.waitForSelector("#issues.problem")
    assert.match(await p.locator("#issues").getAttribute("title"), /overlaps/)
  }, "json"))
test("Studio • TypeScript is opt-in and source spans follow active and reversed matches", () =>
  visit(async (p) => {
    assert.equal(await p.locator("iframe").count(), 0)
    await p.locator("#run").click()
    await p.waitForSelector("#preview [data-latex]")
    await p.locator("[data-latex]").first().click()
    assert.match(await selected(p), /^L\.TransformMatchingTex\(.*c\\\\cdot d/s)
    await setTime(p, 1)
    await p.locator("[data-latex]").first().click()
    assert.match(await selected(p), /^L\.tex\(.*frac/s)
    const src = await p.inputValue("#code")
    await p.fill(
      "#code",
      src.replace("return L.scene", "export default L.scene").replace("52", "40"),
    )
    await p.waitForFunction(() => document.querySelector("[data-latex]").style.fontSize === "40px")
    assert.equal(await time(p), 1)
  }, "ts"))
test("Studio • worker program has no page or server access and runaway code can be replaced", () =>
  visit(async (p) => {
    const requests = []
    p.on("request", (r) => {
      if (r.url().endsWith("/worker-probe")) requests.push(r.url())
    })
    await p.fill(
      "#code",
      'fetch("' +
        url +
        '/worker-probe").catch(()=>{});throw Error(typeof document+" "+typeof process+" "+typeof localStorage)',
    )
    await p.locator("#run").click()
    await waitForStatus(p, "undefined undefined undefined")
    assert.deepEqual(requests, [])
    await p.fill("#code", "while(true){}")
    await waitForStatus(p, "Execution exceeded")
    await p.fill(
      "#code",
      'const s:string="v"; return L.scene(s,function*(){ yield L.Write(L.tex(s)) })',
    )
    await p.waitForSelector('[data-latex="v"]')
    assert.deepEqual(requests, [])
  }, "ts"))
for (const type of ["html", "tex", "svg", "json", "source"])
  test("Studio • download " + type, () =>
    visit(async (p) => {
      await setTime(p, 4.7)
      await p.selectOption("#theme", "warm-monograph")
      const promise = p.waitForEvent("download")
      if (type === "source") await p.locator("#save").click()
      else
        await p
          .locator("#exports button")
          .filter({ hasText: new RegExp(type, "i") })
          .click()
      const file = await promise
      const body = readFileSync(await file.path(), "utf8")
      if (type === "source") assert.equal(body, await p.inputValue("#code"))
      if (type === "json") assert.equal(parseTape(body).theme, "warm-monograph")
      if (type === "tex") assert.match(body, /\\documentclass.*standalone/)
      if (type === "svg") assert.match(body, /<svg.*960/)
      if (type === "html") {
        assert.match(body, /lyranim-player.*time="4.7"/)
        assert.match(body, /data:font\/woff2;base64,/)
      }
    }),
  )
test("Studio • compact split view has no horizontal page overflow", () =>
  visit(async (p) => {
    for (const width of [1360, 1024, 900, 780, 390, 360, 320]) {
      await p.setViewportSize({ width, height: 820 })
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), width)
      assert.ok(await p.locator("#save").isVisible())
    }
  }))

test("Studio • search reads actual installed declarations without opting into code execution", () =>
  visit(async (p) => {
    const code = await p.inputValue("#code")
    await p.locator("#code").evaluate((el) => {
      el.focus()
      const s = el.value.indexOf("L.TransformMatchingTex")
      el.setSelectionRange(s, s + "L.TransformMatchingTex".length)
    })
    await p.keyboard.press("Control+k")
    const first = p.locator("#matches article").first()
    assert.match(await first.textContent(), /L\.TransformMatchingTex.*pathArc in radians/)
    await p.fill("#query", "Options")
    assert.match(await first.textContent(), /internal.*duration/)
    await p.fill("#query", "L.rk45")
    assert.match(await first.textContent(), /rk45Trajectory/)
    await p.fill("#query", "L.noSuchMethod")
    assert.equal(await p.textContent("#matches"), "No matching names")
    await p.keyboard.press("Control+Enter")
    assert.equal(await p.locator("iframe").count(), 0)
    await p.locator("#api button").click()
    assert.equal(await p.inputValue("#code"), code)
    await p.locator("#reference").click()
    await p.fill("#query", "")
    const found = await p.locator("#matches strong").allTextContents()
    for (const name of Object.keys(await import("lyranim")))
      assert.ok(found.includes("L." + name), name)
    await p.keyboard.press("Escape")
    assert.ok(await p.locator("#api").isHidden())
  }, "ts"))

test("Studio • loop instances select the generating statement, including draggable handles", () =>
  visit(async (p) => {
    const source = String.raw`\foreach \i in {1,10}{
      \coordinate (P\i) at (\i,0);
      \draw (P\i)--++(0,1);
      \node[above] at (\i,1) {$p_{\i}$};
    }`
    await p.locator("#code").fill(source)
    await p.locator("[data-drag=P10]").click()
    assert.equal(await selected(p), String.raw`\coordinate (P\i) at (\i,0);`)
    await setTime(p, 5)
    await p.locator('[data-latex="p_{1}"]').click()
    assert.equal(await selected(p), String.raw`\node[above] at (\i,1) {$p_{\i}$};`)
    const [x, y] = await p
      .locator("path[data-source]")
      .first()
      .evaluate((path) => {
        const pt = path
          .getPointAtLength(path.getTotalLength() / 2)
          .matrixTransform(path.getScreenCTM())
        return [pt.x, pt.y]
      })
    await p.mouse.click(x, y)
    assert.equal(await selected(p), String.raw`\draw (P\i)--++(0,1);`)
  }))

test("Studio • quoted text edits preserve annotations, escapes and shifted source columns", () =>
  visit(async (p) => {
    const requests = []
    p.on("request", (r) => {
      if (r.url().endsWith("/strip")) requests.push(r.postDataJSON().source)
    })
    const source = (title, formula, kind = "number") =>
      "// Other quotes ' and \" do not count\n" +
      "const n:" +
      kind +
      "=40; return L.scene(" +
      JSON.stringify(title) +
      ",function*(){yield L.Write(L.tex(" +
      JSON.stringify(formula) +
      ",[480,200],{size:n}))})"
    const edit = async (title, formula, kind, first = false) => {
      const s = source(title, formula, kind)
      await p.fill("#code", s)
      if (first) await p.locator("#run").click()
      const math = p.locator("#preview [data-latex]").first()
      await p.waitForFunction(
        (value) => document.querySelector("#preview [data-latex]")?.dataset.latex === value,
        formula,
      )
      await math.click()
      assert.equal(await selected(p), "L.tex(" + JSON.stringify(formula) + ",[480,200],{size:n})")
      return s
    }
    const initial = await edit("a", "x", undefined, true)
    await edit('A longer "title" // text', "\\frac{b}{c}")
    await edit("Quote ' 🧮", "y^2")
    assert.deepEqual(requests, [initial])
    const changed = await edit("a", "z", "number | undefined")
    assert.deepEqual(requests, [initial, changed])
  }, "ts"))

test("Studio • full erasure on complex lexical changes and string-valued types", () =>
  visit(async (p) => {
    const requests = []
    p.on("request", (r) => {
      if (r.url().endsWith("/strip")) requests.push(r.postDataJSON().source)
    })
    const programs = [
      'const title: "a" = "a";',
      'const title: "b" = "b";',
      "const title = `x`;",
      'const title = 6 / 2 + "x";',
      '/* " */ const title: string="a";',
      '/* " */ const title: string="b";',
      "const title: string='a';",
      'const title: string="a";',
      '// first\nconst title: string="a";',
      '// second\nconst title: string="b";',
    ].map(
      (pre, i) =>
        pre + ' return L.scene(title,function*(){ yield L.Write(L.tex("u_{' + i + '}")) })',
    )
    for (const [i, s] of programs.entries()) {
      await p.fill("#code", s)
      if (!i) await p.locator("#run").click()
      await p.waitForFunction(
        (i) => document.querySelector("#preview [data-latex]")?.dataset.latex === "u_{" + i + "}",
        i,
      )
    }
    assert.deepEqual(requests, programs)
  }, "ts"))

test("Studio • reveal the selected item in a long line without scrolling through the gutter", () =>
  visit(async (p) => {
    const data = {
      version: 1,
      title: "A wide source line",
      duration: 4,
      blocks: [
        {
          id: "demo",
          start: 0,
          height: 540,
          items: [
            { kind: "tex", value: "x", at: [230, 248] },
            { kind: "tex", value: "y", at: [490, 248] },
            { kind: "tex", value: "z", at: [740, 248] },
          ],
        },
      ],
    }
    const [first, focal, last] = data.blocks[0].items
    data.blocks[0].items = [
      first,
      { kind: "path", points: Array.from({ length: 2100 }, (_, i) => [80 + i / 3, 430]) },
      focal,
      last,
    ]
    const json = JSON.stringify(data)
    await p.fill("#code", json)
    await p.waitForSelector('[data-latex="y"]')
    for (const item of [focal, last, first, focal]) {
      await p.locator('[data-latex="' + item.value + '"]').click()
      assert.deepEqual(JSON.parse(await selected(p)), item)
      const metrics = await p.evaluate(() => {
        const editor = document.getElementById("code"),
          ink = document.getElementById("highlight")
        let n = editor.selectionStart
        for (const node of ink.childNodes) {
          const t = node.firstChild ?? node
          if (t.length <= n) {
            n -= t.length
            continue
          }
          const range = document.createRange()
          range.setStart(t, n)
          range.setEnd(t, n + 1)
          const bounds = range.getBoundingClientRect()
          const gutter = document.getElementById("numbers").getBoundingClientRect().right
          return {
            x: bounds.left,
            left: editor.getBoundingClientRect().left,
            right: editor.getBoundingClientRect().right,
            gutter,
            offset: editor.scrollLeft - ink.scrollLeft,
          }
        }
        throw Error("No ink at source offset")
      })
      assert.ok(
        metrics.x >= metrics.gutter && metrics.x < metrics.right - 12,
        JSON.stringify(metrics),
      )
      assert.ok(metrics.left >= metrics.gutter, JSON.stringify(metrics))
      assert.equal(metrics.offset, 0)
    }
  }, "json"))

test("Studio • hovering over a file replacement before its fonts are ready", () =>
  visit(async (p) => {
    const changed = await p.evaluate(async () => {
      const preview = document.getElementById("preview")
      let touched = 0
      const observer = new MutationObserver(() => {
        const el = preview.querySelector("[data-item]")
        if (!el || touched) return
        touched++
        for (const type of ["pointerover", "pointerdown", "pointerup"])
          el.dispatchEvent(new PointerEvent(type, { bubbles: true }))
      })
      observer.observe(preview, { childList: true, subtree: true })
      await new Promise((resolve) => {
        document.addEventListener("lyranim-preview", resolve, { once: true })
        document.querySelector("[data-lang=json]").click()
      })
      observer.disconnect()
      return touched
    })
    assert.equal(changed, 1)
    await p.locator("#preview [data-latex]").click()
    assert.equal(JSON.parse(await selected(p)).value, "e^{i\\theta}")
  }))

test("Studio • long drafts keep gutter, syntax and selection aligned across viewport changes", () =>
  visit(async (p) => {
    const item = (value, x) => ({ kind: "tex", value, at: [x, 212] })
    const points = Array.from({ length: 3300 }, (_, i) => [i / 4, 440])
    const path = JSON.stringify({ kind: "path", points }).replaceAll("],[", "],\n\t\t[")
    const targets = [item("u", 200), item("\\pi", 480), item("w", 740)]
    const rows = targets.map((x) => "\t" + JSON.stringify(x)).join(",\n" + path + ",\n")
    const source =
      '{"version":1,"title":"π and λ","duration":2,"blocks":[{"id":"a","height":540,"start":0,"items":[\n' +
      rows +
      "\n]}]}"
    // Chromium's synthetic insertText dispatches two events per line. Open the
    // actual document, then use native keyboard input at the selected item.
    await p.locator("#open").setInputFiles({
      name: "draft.json",
      mimeType: "application/json",
      buffer: Buffer.from(source),
    })
    await p.waitForSelector('[data-latex="w"]')
    for (const [i, height] of [
      [2, 720],
      [1, 950],
      [0, 820],
      [1, 750],
    ]) {
      await p.setViewportSize({ width: 1300, height })
      const target = targets[i]
      await p.locator("[data-latex]").nth(i).click()
      assert.deepEqual(JSON.parse(await selected(p)), target)
      const line = source.slice(0, source.indexOf(JSON.stringify(target))).split("\n").length
      const view = await p.evaluate(() => {
        const code = document.getElementById("code"),
          ink = document.getElementById("highlight")
        const gutter = document.getElementById("numbers"),
          mark = gutter.querySelector("mark")
        let pos = code.selectionStart
        const walk = document.createTreeWalker(ink, NodeFilter.SHOW_TEXT)
        while (walk.nextNode()) {
          const text = walk.currentNode
          if (pos >= text.length) {
            pos -= text.length
            continue
          }
          const range = document.createRange()
          range.setStart(text, pos)
          range.setEnd(text, pos + 1)
          const r = range.getBoundingClientRect()
          const g = mark.getBoundingClientRect(),
            editor = code.getBoundingClientRect()
          return {
            line: Number(mark.textContent),
            mirror: ink.textContent === code.value + "\n",
            offset: Math.abs(r.top + r.height / 2 - g.top - g.height / 2),
            scroll: [ink.scrollTop - code.scrollTop, gutter.scrollTop - code.scrollTop],
            shown: r.left > g.right && r.top >= editor.top && r.bottom <= editor.bottom,
            tokens: ink.childElementCount,
          }
        }
        throw Error("Missing character")
      })
      assert.equal(view.line, line)
      assert.deepEqual(view.scroll, [0, 0])
      assert.ok(view.mirror && view.shown && view.offset < 1.5, JSON.stringify(view))
      assert.ok(view.tokens < 500)
    }
    await p.locator("#code").evaluate((el) => {
      const value = el.value.indexOf('"value":', el.selectionStart) + 9
      el.setSelectionRange(value, value + 4)
    })
    await p.keyboard.insertText("q")
    await p.waitForSelector('[data-latex="q"]')
    assert.deepEqual(JSON.parse(await p.inputValue("#code")).blocks[0].items[2], item("q", 480))
  }, "json"))

test("Studio • a comment retains its syntax when only the middle is visible", () =>
  visit(async (p) => {
    const rows = Array.from({ length: 360 }, (_, i) => "\tπ " + i + " const a = 2")
    const source = "/*\n" + rows.join("\n") + "\n*/\nreturn L.scene('τ',function* () {})"
    await p.fill("#code", source)
    const result = await p.evaluate(async () => {
      const code = document.getElementById("code"),
        ink = document.getElementById("highlight")
      code.scrollTop = code.scrollHeight / 2
      code.dispatchEvent(new Event("scroll"))
      await new Promise(requestAnimationFrame)
      return [
        ink.textContent === code.value + "\n",
        ink.querySelectorAll("em,u,b").length,
        ink.querySelector("small")?.textContent.includes("π 180 const"),
        document.querySelector("#run").textContent,
      ]
    })
    assert.deepEqual(result, [true, 0, true, "Run"])
  }, "ts"))

async function revise(p, tape) {
  return p.locator("#code").evaluate(async (el, text) => {
    const current = () => document.querySelector("#preview .ly-frame")
    const oldFrame = current()
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(
        () => reject(Error(document.querySelector("#status").textContent)),
        5000,
      )
      document.addEventListener(
        "lyranim-preview",
        () => {
          clearTimeout(timeout)
          resolve()
        },
        { once: true },
      )
      el.value = text
      el.dispatchEvent(new InputEvent("input", { bubbles: true }))
    })
    return {
      retained: oldFrame === current(),
      count: document.querySelectorAll("#preview .ly-frame").length,
    }
  }, JSON.stringify(tape))
}
const kept = { retained: true, count: 1 }
const replaced = { retained: false, count: 1 }

test("Studio • isolated formula edits keep time and refresh selection, copy and exported JSON", () =>
  visit(async (p) => {
    await p.waitForSelector('[data-latex="e^{i\\\\theta}"]')
    const tape = JSON.parse(await p.inputValue("#code"))
    const items = tape.blocks[0].items
    await setTime(p, 1.375)
    await p.locator("#preview [data-latex]").click()
    assert.equal(await p.locator(".ly-copy").evaluate((e) => e.hidden), false)
    items[1].value = "x^2+y^2"
    assert.deepEqual(await revise(p, tape), kept)
    assert.equal(await p.locator(".ly-copy").evaluate((e) => e.hidden), true)
    assert.equal(await time(p), 1.375)
    const math = p.locator('[data-latex="x^2+y^2"]')
    assert.ok(await math.locator(".katex").count())
    await math.click()
    assert.deepEqual(JSON.parse(await selected(p)), items[1])
    const saved = p.waitForEvent("download")
    await p.locator("#exports button").filter({ hasText: "json" }).click()
    const data = JSON.parse(readFileSync(await (await saved).path(), "utf8"))
    assert.deepEqual(data.blocks, tape.blocks)
    await p.fill("#code", JSON.stringify(tape).slice(0, -2))
    await p.waitForSelector("#status.problem")
    assert.equal(await math.count(), 1)
    items[1].value = "z"
    items[0].points[0][0] += 2
    assert.deepEqual(await revise(p, tape), replaced)
    assert.equal(await time(p), 1.375)
    tape.duration = 4
    items[1].value = "w"
    assert.deepEqual(await revise(p, tape), replaced)
    assert.equal(await p.locator("#scrub").getAttribute("max"), "4")
    items[1].effects = [{ kind: "write", start: 0, duration: 1 }]
    assert.deepEqual(await revise(p, tape), replaced)
    items[1].value = "u"
    assert.deepEqual(await revise(p, tape), replaced)
  }, "json"))

test("Studio • reuse a kinetic plan only for equal fixed metrics and compare placement with a fresh load", () =>
  visit(async (p) => {
    const items = [
      { kind: "text", value: "21", family: "mono", size: 20, at: [488, 200] },
      { kind: "tex", value: "x", prefer: "avoid", at: [546, 200] },
      {
        kind: "dot",
        radius: 10,
        at: [585, 160],
        effects: [{ kind: "move", start: 0, duration: 2, to: [585, 250] }],
      },
    ]
    const tape = {
      version: 1,
      title: "Moving obstacle",
      duration: 2,
      blocks: [{ id: "a", height: 540, start: 0, items }],
    }
    const sample = () =>
      p.evaluate(() => {
        const scrub = document.querySelector("#scrub")
        return [0, 0.55, 1, 1.1, 1.5, 2, 1].map((t) => {
          scrub.valueAsNumber = t
          scrub.dispatchEvent(new Event("input"))
          const label = document.querySelector("#preview [data-latex]")
          return [label.style.left, label.style.top]
        })
      })
    assert.deepEqual(await revise(p, tape), replaced)
    const before = await sample()
    items[0].value = "22"
    assert.deepEqual(await revise(p, tape), kept)
    assert.equal(await p.locator('.ly-type[data-item="0"]').textContent(), "22")
    assert.deepEqual(await sample(), before)
    items[0].value = "LONGER LABEL"
    assert.deepEqual(await revise(p, tape), replaced)
    const after = await sample()
    assert.notDeepEqual(after, before)
    tape.title = "From scratch"
    assert.deepEqual(await revise(p, tape), replaced)
    assert.deepEqual(await sample(), after)
    items[1].value = "q"
    assert.deepEqual(await revise(p, tape), replaced)
    items[0].value = "SHORT"
    items[1].value = "r"
    assert.deepEqual(await revise(p, tape), replaced)
    await p.waitForSelector('[data-latex="r"]')
  }, "json"))

test("Studio • a very wide offscreen row still controls horizontal scrolling on short rows", () =>
  visit(async (p) => {
    const item = { kind: "tex", value: "m", at: [210, 170] }
    const source = JSON.stringify(
      {
        version: 1,
        title: "x".repeat(320),
        duration: 4,
        blocks: [{ id: "wide", start: 0, height: 540, items: [item] }],
      },
      null,
      2,
    ).replace('"items": [', '"items": [' + "\n".repeat(150))
    await p
      .locator("#open")
      .setInputFiles({
        name: "wide.json",
        mimeType: "application/json",
        buffer: Buffer.from(source),
      })
    await p.locator('[data-latex="m"]').click()
    assert.deepEqual(JSON.parse(await selected(p)), item)
    const deltas = await p.evaluate(() => {
      const code = document.querySelector("#code"),
        ink = document.querySelector("#highlight")
      return [0, 50, 400, code.scrollWidth, 420, 0].map((x) => {
        code.scrollLeft = x
        code.dispatchEvent(new Event("scroll"))
        return [code.scrollLeft, code.scrollLeft - ink.scrollLeft, code.scrollTop - ink.scrollTop]
      })
    })
    assert.ok(deltas[3][0] > 500)
    assert.deepEqual(
      deltas.map((a) => a.slice(1)),
      deltas.map(() => [0, 0]),
    )
  }, "json"))
