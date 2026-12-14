import { after, before, test } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { tmpdir } from "node:os"
import { spawnSync } from "node:child_process"
import { pathToFileURL } from "node:url"
import { chromium } from "playwright"
import { portableFiles } from "../scripts/portable-files.mjs"
import { scene, cue, Write, tex, wait } from "lyranim"

const data = JSON.stringify(
  scene("Duplicate terms", function* () {
    yield cue("start")
    yield Write(tex("x+x", [480, 230], { size: 60 }))
    yield wait(1)
    yield cue("explain")
    yield wait(2)
  }),
)
const tikz = "\\begin{tikzpicture}\\node at (0,0) {$x^2$};\\end{tikzpicture}"
let browser
before(async () => {
  browser = await chromium.launch()
})
after(async () => {
  await browser.close()
})
async function offline(t, body) {
  const page = await browser.newPage({ offline: true })
  const errors = []
  page.setDefaultTimeout(6000)
  page.on("pageerror", (e) => errors.push(e.message))
  page.on("request", (req) => {
    if (/^https?:/.test(req.url())) errors.push(req.url())
  })
  t.after(async () => {
    await page.close()
    assert.deepEqual(errors, [])
  })
  if (body !== undefined) {
    await page.setContent(body)
    await page.addScriptTag({ path: resolve("dist/lyranim-autoload.global.js") })
  }
  return page
}
const fence = '<pre><code class="language-lyranim">' + data + "</code></pre>"
for (const [name, source, latex] of [
  ["Astro and HTML", fence, "x+x"],
  ["Quarto class on pre", '<pre class="lyranim"><code>' + data + "</code></pre>", "x+x"],
  ["Markdown pre language", '<pre class="language-lyranim"><code>' + data + "</code></pre>", "x+x"],
  ["highlighted JSON", fence.replace('{"version"', '<span>{</span>"version"'), "x+x"],
  ["TikZ inside code", fence.replace(data, tikz), "x^2"],
  ["PreTeXt script", '<script type="text/tikz-lyranim">' + tikz + "</script>", "x^2"],
])
  test("Single-tag upgrade • " + name, async (t) => {
    const page = await offline(t, source)
    const el = page.locator("lyranim-player")
    await el.locator(".katex").first().waitFor()
    assert.equal(await el.count(), 1)
    assert.equal(await el.locator(".ly-type").first().getAttribute("data-latex"), latex)
    assert.equal(await el.evaluate((e) => e.currentTime === e.tape.duration), true)
  })
test("Autoloader • host metadata, mode, defaults, attribute precedence and expression selection", async (t) => {
  const page = await offline(
    t,
    fence
      .replace(
        "<pre>",
        '<pre id="course" data-time="1" data-mode="scroll" data-rate="2" data-controls="false" data-autoplay="false" aria-label="Math">',
      )
      .replace("<code ", '<code data-time="1.25" data-theme="warm-monograph" '),
  )
  const el = page.locator("lyranim-player#course")
  await el.locator(".ly-classroom").waitFor()
  assert.equal(await el.getAttribute("aria-label"), "Math")
  assert.equal(await el.evaluate((e) => e.player.time), 1.25)
  assert.equal(await el.evaluate((e) => e.playbackRate), 2)
  assert.equal(await el.evaluate((e) => e.theme), "warm-monograph")
  assert.equal(await el.evaluate((e) => e.player.playing), false)
  assert.equal(await el.locator(".ly-controls").isVisible(), false)
  const terms = await el
    .locator(".ly-type [data-term]")
    .evaluateAll((xs) =>
      xs.map((x) => [x.dataset.term, x.textContent, getComputedStyle(x).userSelect]),
    )
  assert.equal(terms.filter(([, s]) => s === "x").length, 2)
  assert.equal(new Set(terms.map(([id]) => id)).size, terms.length)
  assert.ok(terms.every(([, , select]) => select !== "none"))
})
test("Autoloader • newly mounted and newly classified blocks load exactly once", async (t) => {
  const page = await offline(t, "<main></main>")
  await page.evaluate((s) => {
    const main = document.querySelector("main")
    main.innerHTML = s + "<pre><code></code></pre>"
    const el = main.querySelector("pre:last-child code")
    el.textContent = main.querySelector("code").textContent
    el.className = "language-lyranim"
  }, fence)
  await page.waitForFunction(() => document.querySelectorAll("lyranim-player").length === 2)
  const before = await page.evaluate(async () => {
    const e = document.querySelector("lyranim-player")
    const p = await e.ready
    p.seek(0.3)
    Lyranim.autoload()
    Lyranim.autoload()
    return e.player === p && p.time === 0.3
  })
  assert.equal(before, true)
  assert.equal(await page.locator("lyranim-player").count(), 2)
})
test("Autoloader • initial head fragments can be repaired without leaving duplicate diagnostics", async (t) => {
  const page = await offline(
    t,
    '<script type="text/tikz-lyranim">invalid</script><main>Lesson</main>',
  )
  assert.equal(await page.locator("body > [role=alert]").count(), 1)
  await page
    .locator('head > script[type="text/tikz-lyranim"]')
    .evaluate((s, value) => (s.textContent = value), tikz)
  await page.locator("body > lyranim-player .katex").first().waitFor()
  assert.equal(await page.locator("[data-lyranim-error]").count(), 0)
  assert.equal(await page.locator("body > lyranim-player + main").count(), 1)
})
test("Autoloader • ignores unrelated languages, descendants of opt-out hosts and executable code", async (t) => {
  const page = await offline(
    t,
    "<div data-lyranim-ignore>" +
      fence +
      "</div>" +
      fence.replace("language-lyranim", "language-js") +
      fence.replace(data, "window.touched = 1;"),
  )
  assert.equal(await page.locator("lyranim-player").count(), 0)
  assert.equal(await page.locator("pre").count(), 3)
  assert.equal(await page.locator("[data-lyranim-error]").count(), 1)
  assert.equal(await page.evaluate(() => window.touched), undefined)
  await page
    .locator("body > pre:last-of-type code")
    .evaluate((el, text) => (el.textContent = text), data)
  await page.locator("lyranim-player .katex").first().waitFor()
  assert.equal(await page.locator("[data-lyranim-error]").count(), 0)
})
test("Scoped observation • shadow root, disconnect and delayed construction", async (t) => {
  const page = await offline(t, "<section></section>")
  const result = await page.evaluate(async (s) => {
    const root = document.querySelector("section").attachShadow({ mode: "open" })
    const stop = Lyranim.autoload(root)
    root.innerHTML = s
    await new Promise(requestAnimationFrame)
    stop()
    const e = root.querySelector("lyranim-player")
    await e.ready
    const frag = document.createElement("aside")
    frag.innerHTML = s
    root.append(frag)
    await new Promise(requestAnimationFrame)
    return [root.querySelectorAll("lyranim-player").length, root.querySelectorAll("pre").length]
  }, fence)
  assert.deepEqual(result, [1, 1])
})
test("Word controller • click, backward seek, cue jump, safe text and replacement cleanup", async (t) => {
  const page = await offline(t, fence + "<nav></nav>")
  const result = await page.evaluate(async () => {
    const L = window.Lyranim,
      p = await document.querySelector("lyranim-player").ready
    const transcript = document.querySelector("nav")
    const words = [
      ...L.wordOffsets("First <em>word</em>", [0, 0.5], 1, "start"),
      ...L.wordOffsets("End", [1.5], 3.5, "explain"),
    ]
    const a = L.syncNarration(p, words, { transcript })
    const second = transcript.querySelectorAll("button")[1]
    second.click()
    const clicked = [a.activeWord, second.ariaCurrent, second.textContent, p.time]
    a.seekCue("explain")
    const forward = [p.time, p.tape.timeline[1].time, a.activeWord]
    p.seek(0)
    const reverse = a.activeWord
    const b = L.syncNarration(p, words, { transcript })
    second.click()
    const fresh = [
      p.time,
      b.activeWord,
      transcript.querySelectorAll("button").length,
      !!transcript.querySelector("em"),
    ]
    b.seekWord(2)
    p.destroy()
    return { clicked, forward, reverse, fresh, destroyed: !transcript.childNodes.length }
  })
  assert.deepEqual(result.clicked.slice(0, 3), [1, "true", "<em>word</em>"])
  assert.ok(result.clicked[3] > 0)
  assert.deepEqual(result.forward, [result.forward[1], result.forward[1], 2])
  assert.equal(result.reverse, 0)
  assert.deepEqual(result.fresh, [0, 0, 3, false])
  assert.ok(result.destroyed)
})
test("Batch CLI • partial diagnostics preserve later figures and the source, with no TeX execution", async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "lyranim-article-"))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  const file = join(folder, "article.tex"),
    out = join(folder, "article-lyranim")
  const manuscript = [
    "\\documentclass{article}",
    "\\begin{document}",
    "\\begin{tikzpicture}",
    "\\unknownDraw{A};",
    "\\end{tikzpicture}",
    "% @title <script>window.ran=true</script>",
    tikz,
    "\\end{document}",
  ].join("\n")
  writeFileSync(file, manuscript)
  const command = spawnSync(process.execPath, ["scripts/cli.mjs", "upgrade-tex", file], {
    encoding: "utf8",
    timeout: 30000,
  })
  assert.equal(command.status, 1, command.stderr)
  assert.match(command.stderr, /article\.tex:4: error.*unknownDraw/)
  assert.equal(readFileSync(file, "utf8"), manuscript)
  const manifest = JSON.parse(readFileSync(join(out, "manifest.json"), "utf8"))
  assert.deepEqual(
    manifest.figures.map((f) => f.status),
    ["failed", "passed"],
  )
  assert.equal(manifest.summary.errors, 1)
  assert.equal(readFileSync(join(out, "figure-002.source.tex"), "utf8"), tikz)
  const page = await offline(t)
  await page.goto(pathToFileURL(join(out, "index.html")).href)
  await page.locator("lyranim-player .katex").first().waitFor()
  assert.ok(!(await page.evaluate(() => window.ran)))
  assert.match(await page.locator("h2").last().textContent(), /window.ran/)
})
test("Batch CLI • a parameterized command reports the call line and retains adjacent figures", (t) => {
  const folder = mkdtempSync(join(tmpdir(), "lyranim-lines-"))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  const file = join(folder, "chapter.tex")
  const source = [
    "\\newcommand{\\DotAt}[1]{\\fill (#1,0) circle (2pt);}",
    tikz,
    "\\begin{tikzpicture}",
    "\\draw (0,0)--(6,0);",
    "\\DotAt{4}",
    "\\end{tikzpicture}",
    tikz,
  ].join("\n")
  writeFileSync(file, source)
  const command = spawnSync(process.execPath, ["scripts/cli.mjs", "upgrade-tex", file], {
    encoding: "utf8",
    timeout: 30000,
  })
  assert.equal(command.status, 1, command.stderr)
  assert.match(command.stderr, /chapter\.tex:5: error.*DotAt/)
  const output = join(folder, "chapter-lyranim")
  const manifest = JSON.parse(readFileSync(join(output, "manifest.json"), "utf8"))
  assert.deepEqual(
    manifest.figures.map((f) => f.status),
    ["passed", "failed", "passed"],
  )
  assert.equal(manifest.figures[1].diagnostics[0].line, 5)
  assert.equal(manifest.summary.errors, 1)
  assert.equal(readFileSync(file, "utf8"), source)
})
const digest = "a".repeat(64)
const trace = {
  format: 1,
  version: "v4",
  sha256: digest,
  module: "Example",
  theorems: [],
  tactics: [],
  states: [],
  kinds: [],
  syntax: [],
  types: [],
}
const manifest = {
  verification: { module: "Example", version: "v4" },
  sha256: digest,
  chapters: [{ chapterId: "c" }],
}
const corpus = (t, m = manifest) => {
  const records = {
    "proof/a.json": t,
    "proof/b.json": m,
    "proof/c.json": { version: 6, chapterId: "c" },
  }
  return portableFiles(Object.keys(records), (name) => Buffer.from(JSON.stringify(records[name])))
}
test("Read-only inventory • a validated companion keeps all hashes without becoming a playback tape", () => {
  const result = corpus(trace)
  assert.deepEqual(result.files, ["proof/c.json"])
  assert.equal(result.traces, 1)
  assert.equal(result.hashes.size, 3)
})
for (const [name, bad] of Object.entries({
  "tape lookalike": { timeline: [] },
  "unknown module": { module: "Wrong" },
  "other version": { version: "v3" },
  "altered digest": { sha256: "b".repeat(64) },
  "missing states": { states: undefined },
}))
  test("Inventory rejects " + name, () => assert.throws(() => corpus({ ...trace, ...bad })))
