// Inspect the production build through the same relative URLs as a visitor.
// Set LYRANIM_SITE to exercise a deployment without intercepting requests.
import { chromium } from "playwright"
import assert from "node:assert/strict"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { spawnSync } from "node:child_process"
import { join, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { decodeScene, encodeScene, fromTikz, parseTape } from "lyranim"
import { showcase } from "lyranim/showcase"
import { LYRANIM_CAPABILITIES as caps } from "lyranim/capabilities"
import { siteServer, observeErrors } from "./site-server.mjs"
import { checkTouch } from "./check-touch.mjs"

const browser = await chromium.launch()
const remote = process.env.LYRANIM_SITE
const directory = resolve("output/v2.1/web", remote ? "deployed" : "local")
await mkdir(directory, { recursive: true })
const errors = [],
  reports = []
const clean = (data) => JSON.parse(JSON.stringify(data))
const delayFrame = (page) =>
  page.evaluate(
    () =>
      new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
  )
async function selectText(page, locator) {
  await locator.scrollIntoViewIfNeeded()
  const box = await locator.boundingBox()
  assert.ok(box && box.width > 30)
  const y = box.y + box.height * 0.48
  await page.mouse.move(box.x + 2, y)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.65, y, { steps: 24 })
  await page.mouse.up()
  const text = await page.evaluate(() => getSelection().toString())
  assert.ok(text.trim(), "Mouse must select part of the live formula")
  await page.evaluate(() => getSelection().removeAllRanges())
  return text
}
async function playerReady(el) {
  await el.waitFor({ state: "attached" })
  await el.evaluate(async (p) => {
    await customElements.whenDefined("lyranim-player")
    await p.ready
  })
  return el.evaluate((el) => {
    const p = el.player
    return {
      time: p.time,
      rate: p.playbackRate,
      tape: p.tape,
      state: p.state,
      mode: p.mode,
      theme: el.theme,
    }
  })
}
async function changed(page, action) {
  const n = await page.evaluate(() => window.previews.length)
  await action()
  await page.waitForFunction(
    (n) =>
      window.previews.length > n || document.querySelector("#status").classList.contains("problem"),
    n,
  )
  const message = await page.locator("#status.problem").allTextContents()
  assert.deepEqual(message, [])
  return page.evaluate(() => window.previews.at(-1))
}
async function share(page) {
  await page.bringToFront()
  const n = await page.evaluate(() => window.copies)
  await page.click("#share")
  await page.waitForFunction(
    (n) =>
      window.copies > n &&
      location.hash.startsWith("#scene=") &&
      document.querySelector("#toast").textContent === "Scene link copied",
    n,
  )
  const href = await page.evaluate(() => location.href)
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), href)
  return decodeScene(new URL(href).hash)
}
async function download(page, format, suffix) {
  await page.click("#export")
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    page.click("[data-format=" + format + "]"),
  ])
  assert.ok(file.suggestedFilename().endsWith("." + format))
  const path = join(directory, suffix + "." + format)
  await file.saveAs(path)
  return { path, text: await readFile(path, "utf8") }
}
async function openStudio(page, url) {
  const response = await page.goto(url)
  if (response) assert.equal(response.status(), 200, "HTTP " + url)
  await page.waitForSelector("#preview .ly-type")
  await page.waitForFunction(() => document.querySelector("#issues").textContent === "0 collisions")
  assert.ok(
    await page.evaluate(
      () =>
        document.fonts.check('24px "KaTeX_Main"') &&
        [...document.fonts].some((f) => f.family.includes("KaTeX") && f.status === "loaded"),
    ),
  )
}
async function home(page, url, context, report) {
  await openStudio(page, url)
  await page.keyboard.press("Tab")
  assert.ok(await page.locator("#skip:focus-visible").count())
  await page.keyboard.press("Enter")
  assert.ok(await page.locator("#preview:focus").count())
  assert.equal(page.url(), url)
  await page.waitForSelector(".tile")
  assert.equal(await page.locator(".tile").count(), 36)
  assert.equal(await page.locator("#domain option").count(), 7)
  const seen = []
  for (let n = 1; n <= 6; n++) {
    await page.selectOption("#domain", { index: n })
    const ids = await page
      .locator(".tile:visible")
      .evaluateAll((xs) => xs.map((x) => Number(x.dataset.study)))
    assert.ok(ids.length)
    seen.push(...ids)
  }
  assert.deepEqual(
    seen.sort((a, b) => a - b),
    showcase.map((_, i) => i + 1),
  )
  await page.selectOption("#domain", { index: 0 })
  await page.fill("#search", "secant")
  assert.ok(await page.locator('.tile[data-study="1"]').isVisible())
  await page.fill("#search", "_nothing_matches_")
  assert.ok(await page.isVisible("#empty"))
  await page.fill("#search", "")
  const handle = page.locator('[data-drag="P1"]')
  const input = page.locator("#code")
  await handle.click()
  const selection = () => input.evaluate((el) => el.value.slice(el.selectionStart, el.selectionEnd))
  assert.match(await selection(), /\\coordinate \(P1\)/)
  const old = await handle.boundingBox()
  const x = old.x + old.width / 2,
    y = old.y + old.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 47, y + 36, { steps: 16 })
  await page.mouse.up()
  await page.waitForFunction(
    (x) => Math.abs(document.querySelector('[data-drag="P1"]').getBoundingClientRect().x - x) < 2,
    old.x + 47,
  )
  const slider = page.locator("#preview .ly-sliders input:visible")
  await slider.focus()
  await slider.press("ArrowRight")
  await page.waitForFunction(() =>
    document.querySelector(".ly-sliders output").textContent.includes("0.33"),
  )
  await delayFrame(page)
  const math = page.locator('[data-latex^="B("] .katex-html')
  const selected = await selectText(page, math)
  assert.match(selected, /B/)
  assert.ok(!selected.includes("P3") || !selected.includes("B(t)"))
  await page.click("#theme")
  await page.selectOption("#rate", "1.5")
  const first = await share(page)
  assert.equal(first.theme, "warm-monograph")
  assert.equal(first.rate, 1.5)
  assert.equal(first.draft.lang, "tikz")
  assert.ok(first.state.points.P1)
  assert.equal(first.state.params.t, 0.33)
  const saved = page.url()
  await page.reload()
  await page.waitForSelector("#preview .ly-type")
  await page.focus("#skip")
  await page.keyboard.press("Enter")
  assert.ok(await page.locator("#preview:focus").count())
  assert.equal(page.url(), saved)
  assert.equal(
    await page.locator("#skip").evaluate((el) => getComputedStyle(el).pointerEvents),
    "none",
  )
  const after = await share(page)
  assert.deepEqual(after, first)
  assert.equal(page.url(), saved)
  await page.click("#export")
  await page.click("[data-format=embed]")
  await page.waitForFunction(
    () => document.querySelector("#toast").textContent === "Player HTML copied",
  )
  const embed = await page.evaluate(() => navigator.clipboard.readText())
  assert.match(embed, /lyranim-embed\.global\.js/)
  assert.match(embed, /data-lyranim-view/)
  const viewer = await context.newPage()
  observeErrors(viewer, errors, url)
  // Local clipboard HTML intentionally points to the public distribution.
  await viewer.setContent(embed.replace("https://parvardi.github.io/lyranim/", url))
  const copied = await playerReady(viewer.locator("lyranim-player"))
  assert.deepEqual(copied.state, first.state)
  assert.deepEqual(copied.tape, first.tape)
  assert.equal(copied.rate, 1.5)
  await viewer.close()
  const offline = await download(page, "html", "bezier")
  const disconnected = await browser.newContext({ offline: true })
  try {
    const local = await disconnected.newPage()
    observeErrors(local, errors, url)
    await local.goto(pathToFileURL(offline.path).href)
    const player = await playerReady(local.locator("lyranim-player"))
    assert.deepEqual(player.state, first.state)
    assert.equal(player.time, first.time)
    assert.equal(player.theme, first.theme)
    await local.locator(".ly-play").click()
    await local.waitForFunction(() => document.querySelector("lyranim-player").player.time < 1)
  } finally {
    await disconnected.close()
  }
  const svg = await download(page, "svg", "bezier")
  assert.match(svg.text, /<svg/)
  assert.match(svg.text, /katex/)
  const tex = await download(page, "tex", "bezier")
  assert.equal(
    fromTikz(tex.text, { animate: false, draggable: false }).blocks[0].items.filter(
      (x) => x.kind === "tex",
    ).length,
    5,
  )
  const json = await download(page, "json", "bezier")
  assert.deepEqual(parseTape(json.text), { ...first.tape, theme: first.theme })
  report.formats = 5
  console.log("  Inspector, selection, drag, slider, share and five exports")
  await page.click("#reference")
  await page.fill("#query", "fromTikz")
  await page.waitForSelector("#matches article")
  await page.click("#api [aria-label=Close]")
  await page.click("#theme")
  await page.click("[data-lang=dsl]")
  const initial = JSON.parse(await input.inputValue())
  initial.title = "Review π"
  await changed(page, () => input.fill(JSON.stringify(initial, null, 2)))
  assert.equal(await page.textContent("#title"), initial.title)
  await handle.click()
  assert.match(await selection(), /"model"/)
  await input.fill("{")
  await page.waitForSelector("#status.problem")
  assert.equal(await page.textContent("#title"), initial.title)
  await changed(page, () => input.fill(JSON.stringify(initial)))
  const compact = await share(page)
  assert.equal(compact.draft.lang, "dsl")
  assert.equal(compact.draft.source, JSON.stringify(initial))
  await page.click("[data-lang=ts]")
  await handle.click()
  assert.match(await selection(), /"model"/)
  await changed(page, () => page.click("#run"))
  await handle.click()
  assert.match(await selection(), /"model"/)
  await page.click("[data-lang=tikz]")
  await page.waitForSelector("#preview .ly-type")
  assert.ok((await input.inputValue()).includes("\\begin{tikzpicture}"))
  await changed(page, async () => input.fill((await input.inputValue()).replace("P_0", "Q_0")))
  await page.waitForSelector('[data-latex="Q_0"]')
  await page.click("#choose")
  await page.click("#example")
  const sample = await input.inputValue()
  assert.equal(await page.locator("iframe").count(), 0)
  await changed(page, () => page.click("#run"))
  assert.equal(await page.textContent("#title"), "The distributive law")
  await changed(page, () => input.fill(sample.replace("xy+xz", "xy+xz+1")))
  const expression = page.locator('[data-latex="xy+xz+1"]')
  await expression.click()
  assert.match(await selection(), /L\.(?:tex|TransformMatchingTex)/)
  const shared = await share(page)
  assert.equal(shared.draft.lang, "ts")
  assert.equal(shared.tape.timeline.length, 2)
  const inactive = await encodeScene(shared.tape, {
    ...shared,
    draft: { lang: "ts", source: 'throw Error("only on explicit run")' },
  })
  await page.evaluate((hash) => {
    location.hash = hash
  }, inactive)
  await page.waitForFunction(() => document.querySelector("#status").textContent.includes("paused"))
  assert.equal(await page.locator("iframe").count(), 0)
  assert.match(await page.textContent("#status"), /paused/)
  await page.click("#run")
  await page.waitForSelector("#status.problem")
  assert.match(await page.textContent("#status"), /only on explicit run/)
  await page.setInputFiles("#file", {
    name: "import.json",
    mimeType: "application/json",
    buffer: Buffer.from(json.text),
  })
  await page.waitForFunction(
    () =>
      document.querySelector("#title").textContent === "Cubic Bézier curve" &&
      document.querySelector("#status.problem") === null,
  )
  console.log(
    "  DSL, TikZ and sandboxed TypeScript edits, error recovery, inert drafts and file input",
  )
}
async function verify(server) {
  const url = server.url
  if (!url.endsWith("/")) throw Error("Pass a site URL with a trailing slash")
  const context = await browser.newContext({
    viewport: { width: 1440, height: 980 },
    permissions: ["clipboard-read", "clipboard-write"],
  })
  const page = await context.newPage()
  page.setDefaultTimeout(14000)
  const report = { base: url, assets: 0, formats: 0, studies: 0 }
  const requests = new Set()
  context.on("response", (r) => {
    if (r.url().startsWith(url)) requests.add(r.url())
  })
  observeErrors(page, errors, url)
  await page.addInitScript(() => {
    window.previews = []
    window.copies = 0
    document.addEventListener("DOMContentLoaded", () => {
      const toast = document.querySelector("#toast")
      if (toast) new MutationObserver(() => window.copies++).observe(toast, { childList: true })
    })
    document.addEventListener("lyranim-preview", (e) => window.previews.push(e.detail))
  })
  console.log("Opening", url)
  try {
    await home(page, url, context, report)
    await embeds(page, url, context, report)
    await browse(page, url, report)
    report.touch = []
    for (const width of [320, 375, 768])
      report.touch.push(await checkTouch(browser, url, errors, width))
    assert.deepEqual(errors, [])
    report.assets = requests.size
    reports.push(report)
    console.log(report)
  } catch (e) {
    console.error(
      "Error on",
      page.url().slice(0, 90),
      await page.locator("#status,#issues,#toast").allTextContents(),
      errors.slice(0, 10),
    )
    await page.screenshot({ path: join(directory, "error.png") })
    throw e
  } finally {
    await context.close()
    server.close()
  }
}
try {
  if (remote) await verify({ url: remote, close() {} })
  else for (const path of ["/lyranim/", "/"]) await verify(await siteServer(path))
} finally {
  await browser.close()
  await writeFile(join(directory, "report.json"), JSON.stringify({ reports, errors }, null, 2))
}

async function embeds(page, url, context, report) {
  const response = await page.goto(url + "embed.html")
  assert.equal(response.status(), 200)
  await page.waitForSelector("#transcript button")
  assert.equal(await page.locator("footer span").textContent(), "Lyranim " + caps.engineVersion)
  assert.equal(
    (await page.locator("#cli").innerText()).trim().split("\n")[0],
    "npm install lyranim@" + caps.engineVersion,
  )
  const notebook = await page.request.get(url + "lyranim.ipynb")
  assert.ok(notebook.ok())
  const { cells } = await notebook.json()
  const cell = (id) => cells.find((c) => c.id === id).source.join("")
  assert.ok(cell("install").includes("lyranim-" + caps.engineVersion + "-py3-none-any.whl"))
  assert.ok(cell("install").includes("lyranim==" + caps.engineVersion))
  assert.ok(cell("install").includes("lyranim-autoload.global.js"))
  assert.ok(cell("theorem").includes("TheoremStage"))
  assert.ok(cell("poster").includes("render_poster_svg"))
  assert.equal(await page.locator("lyranim-player").count(), 3)
  const factor = await playerReady(page.locator("#factor"))
  assert.equal(factor.time, 4)
  assert.equal((await playerReady(page.locator("#projection"))).theme, "warm-monograph")
  assert.ok((await selectText(page, page.locator("#factor .katex-html").first())).includes("x"))
  for (const [id, pattern] of [
    [
      "script-tag",
      /^<script defer src="https:\/\/parvardi\.github\.io\/lyranim\/lyranim-autoload\.global\.js"><\/script>$/,
    ],
    ["fence", /^\x60\x60\x60lyranim/],
    ["tikz", /^<script type="text\/tikz-lyranim".*>\s*\\begin\{tikzpicture\}/],
    ["py", /^from lyranim import Scene/],
    ["cli", /npx lyranim upgrade-tex manuscript\.tex/],
  ]) {
    const before = await page.evaluate(() => window.copies)
    await page.click("[data-copy=" + id + "]")
    await page.waitForFunction(
      (n) => window.copies > n && document.querySelector("#toast").textContent.includes("Copied"),
      before,
    )
    assert.match(await page.evaluate(() => navigator.clipboard.readText()), pattern)
  }
  // Real media transport, including a reverse seek and an audio-driven frame.
  await page.waitForFunction(() => document.querySelector("#audio").readyState >= 2)
  assert.equal(await page.locator(".ly-word").count(), 4)
  for (const [word, time] of [
    ["fifth", 3],
    ["third", 1.5],
    ["octave", 4.5],
    ["root", 0],
  ]) {
    await page.click('[data-cue="' + word + '"]')
    await page.waitForFunction(
      ([word, time]) => {
        const el = document.querySelector("#octave")
        return (
          document.querySelector('.ly-word[aria-current="true"]')?.dataset.cue === word &&
          Math.abs(el.player.time - time) < 0.01 &&
          Math.abs(document.querySelector("#audio").currentTime - time) < 0.01
        )
      },
      [word, time],
    )
  }
  await page.evaluate(() => {
    document.querySelector("#audio").currentTime = 1.37
  })
  await page.locator("#octave .ly-play").click()
  await page.waitForFunction(
    () =>
      document.querySelector(".ly-word[aria-current]")?.dataset.cue === "third" &&
      document.querySelector("#octave").player.time > 1.82,
  )
  const delta = await page.evaluate(() => {
    const player = document.querySelector("#octave").player,
      audio = document.querySelector("#audio")
    const drift = Math.abs(player.time - audio.currentTime)
    player.pause()
    if (!audio.paused) throw Error("Player pause did not pause the recording")
    return drift
  })
  assert.ok(delta < 0.15, "Playback drift " + delta + " s")
  await page.evaluate(() => {
    document.querySelector("#octave").player.seek(4.63)
  })
  await page.waitForFunction(
    () => document.querySelector(".ly-word[aria-current]")?.dataset.cue === "octave",
  )
  console.log("  Markdown, TikZ, mouse selection, cue clicks, audio and reverse seeks")
  const demo = await context.newPage()
  observeErrors(demo, errors, url)
  // Python constructs data in an isolated process. No supplied code is run.
  const code = [
    "from lyranim import Scene,from_manim",
    "from pathlib import Path",
    "s=Scene('Lesson').tex('x+x',name='x').match('x','2x',duration=1).wait(1)",
    "m=from_manim(Path('examples/distribute.py'))",
    "for clip in (s,m): print(clip.html(script=Path('dist/lyranim-embed.global.js')))",
    remote
      ? "for clip in (s,m): print(clip._repr_html_())"
      : "for clip in (s,m): print(clip.html(script=Path('dist/lyranim-autoload.global.js')))",
  ].join("\n")
  const proc = spawnSync("python3", ["-c", code], {
    encoding: "utf8",
    maxBuffer: 8 * 1024 * 1024,
    env: { ...process.env, PYTHONPATH: resolve("python"), PYTHONDONTWRITEBYTECODE: "1" },
  })
  assert.equal(proc.status, 0, proc.stderr)
  await demo.setViewportSize({ width: 768, height: 2320 })
  await demo.setContent(proc.stdout)
  const outputs = demo.frames().slice(1)
  assert.equal(outputs.length, 4)
  for (const frame of outputs) {
    const display = await playerReady(frame.locator("lyranim-player"))
    assert.ok(display.tape.duration > 0)
    assert.ok(await frame.locator(".ly-type[data-latex]").count())
  }
  // A clean math audit does not catch a toolbar below the iframe's fold.
  // Reuse the same two notebook cells so resize handling is also exercised.
  let fits = 0
  for (const width of [1440, 768, 375, 320, 960]) {
    await demo.setViewportSize({ width, height: 2320 })
    for (const frame of outputs.slice(2)) {
      const result = await frame.evaluate(async () => {
        await document.fonts.ready
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
        const root = document.querySelector("lyranim-player").shadowRoot
        const rect = (s) => root.querySelector(s).getBoundingClientRect()
        const aperture = rect(".ly-viewport")
        const controls = rect(".ly-controls")
        const board = rect(".ly-frame")
        return {
          overflow:
            document.documentElement.scrollHeight > innerHeight ||
            document.documentElement.scrollWidth > innerWidth,
          overlap: aperture.bottom > controls.top + 0.5,
          clipped:
            controls.bottom > innerHeight + 0.5 ||
            controls.left < 0 ||
            controls.right > innerWidth ||
            board.top < -0.5 ||
            board.left < -0.5 ||
            board.right > innerWidth + 0.5 ||
            board.bottom > controls.top + 0.5,
          scaleError: Math.abs(
            board.width - Math.min(innerWidth, ((innerHeight - controls.height) * 16) / 9),
          ),
        }
      })
      assert.ok(
        !result.overflow && !result.overlap && !result.clipped && result.scaleError <= 1,
        "Notebook at " + width + " px " + JSON.stringify(result),
      )
      fits++
    }
  }
  await demo.close()
  report.notebooks = 2
  report.notebookLayouts = fits
  const gallery = await page.goto(url + "manuscript/")
  assert.equal(gallery.status(), 200)
  await page.waitForFunction(
    () => [...document.querySelectorAll("lyranim-player")].filter((x) => x.player).length === 4,
  )
  assert.equal(await page.locator("main > section > article").count(), 4)
  const manifest = await page.evaluate(async () => {
    const r = await fetch("./manifest.json")
    if (!r.ok) throw Error("Missing manuscript manifest")
    return r.json()
  })
  assert.equal(manifest.summary.passed, 4)
  assert.equal(manifest.summary.errors, 0)
  for (const file of ["manifest.json", "manifest.tex"]) {
    const embedded = await page.locator('[download="' + file + '"]').getAttribute("href")
    const hosted = await page.evaluate(async (f) => (await fetch(f)).text(), file)
    assert.equal(decodeURIComponent(embedded.slice(embedded.indexOf(",") + 1)), hosted)
  }
  for (const row of manifest.figures) {
    const scene = await playerReady(page.locator("#" + row.id + " lyranim-player"))
    assert.equal(row.status, "passed")
    assert.deepEqual(scene.tape.blocks[0].lines, row.lines)
    assert.equal(scene.tape.title, row.title)
    assert.equal(row.audit.failed, 0)
  }
  await page.click("#theme")
  assert.equal(
    (await playerReady(page.locator("#figure-001 lyranim-player"))).theme,
    "obsidian-cinema",
  )
  await page.locator("summary").first().click()
  assert.match(
    await page.locator("details[open] pre").first().textContent(),
    /\\begin\{tikzpicture\}/,
  )
  report.figures = manifest.summary.passed
  const files = [
    "index.html",
    "mark.svg",
    "embed.html",
    "catalogue.json",
    ...showcase.map((_, i) => "posters/" + String(i + 1).padStart(2, "0") + ".webp"),
    "sandbox.html",
    "kernel.js",
    "api.txt",
    "NOTICES.txt",
    "KaTeX-FONTS.txt",
    "lyranim.ipynb",
    "lyranim-autoload.global.js",
    "lyranim-embed.global.js",
    "octave.wav",
    "octave.vtt",
    "manuscript.tex",
    "manuscript/index.html",
    "manuscript/manifest.tex",
    "manuscript/manifest.json",
    ...manifest.figures.flatMap((x) => [x.original, x.tex, x.tape].map((f) => "manuscript/" + f)),
  ]
  const resources = await page.evaluate(
    async ([url, files]) => {
      const urls = new Set(files.map((name) => new URL(name, url).href))
      const results = []
      for (const address of urls) {
        const response = await fetch(address)
        if (response.status !== 200) throw Error(response.status + " " + address)
        results.push([address, response.status])
        if (address.endsWith(".html") || address.endsWith(".css")) {
          const body = await response.text()
          const add = (s) => {
            const file = new URL(s, address)
            if (!s.startsWith("data:") && file.href.startsWith(url) && !file.hash)
              urls.add(file.href)
          }
          if (address.endsWith(".css")) {
            for (const m of body.matchAll(/url\(["']?([^"')]+)["']?\)/g)) add(m[1])
          } else {
            const doc = new DOMParser().parseFromString(body, "text/html")
            for (const el of doc.querySelectorAll("link[href], [src],a[href]"))
              add(el.getAttribute("src") || el.getAttribute("href"))
          }
        } else if (!(await response.arrayBuffer()).byteLength)
          throw Error("Empty resource " + address)
      }
      return results
    },
    [url, files],
  )
  report.resources = resources.length
  assert.ok(resources.some(([file]) => file.endsWith(".woff2")))
  console.log(
    "  Both notebook display paths, manuscript gallery and",
    resources.length,
    "HTTP 200 resources",
  )
}

async function browse(page, url, report) {
  await openStudio(page, url + "#showcase")
  await page.waitForFunction(() => scrollY > 0)
  await page.evaluate(() => {
    window.lastFrame = undefined
    const issues = document.querySelector("#issues")
    const observer = new MutationObserver(() => {
      window.lastFrame = {
        title: document.querySelector("#title").textContent,
        theme: document.documentElement.dataset.theme,
        mode: document.querySelector("#classroom").ariaPressed === "true" ? "classroom" : "cinema",
        badge: issues.textContent,
        details: issues.title,
      }
    })
    observer.observe(issues, { childList: true })
  })
  const ms = []
  for (const mode of ["cinema", "classroom"]) {
    if (mode === "classroom") {
      await page.click("#classroom")
      await page.waitForSelector(".ly-classroom .ly-viewport")
      assert.equal(await page.locator(".ly-viewport").evaluate((el) => el.scrollHeight), 37 * 540)
    }
    for (const theme of ["obsidian-cinema", "warm-monograph"]) {
      if ((await page.locator("html").getAttribute("data-theme")) !== theme)
        await page.click("#theme")
      for (const [i, t] of showcase.entries()) {
        const n = i + 1
        const event = await changed(page, () =>
          page.locator('.tile[data-study="' + n + '"]').click(),
        )
        ms.push(event.ms)
        await page.waitForFunction(
          ({ title, theme, mode }) =>
            window.lastFrame?.title === title &&
            window.lastFrame.theme === theme &&
            window.lastFrame.mode === mode,
          { title: t.title, theme, mode },
        )
        const frame = await page.evaluate(() => window.lastFrame)
        assert.equal(frame.badge, "0 collisions", JSON.stringify(frame))
        const shown = page.locator('#preview .ly-frame[data-block="' + t.blocks[0].id + '"]')
        assert.ok(await shown.isVisible(), t.title)
        assert.ok((await shown.locator(".ly-type").count()) > 0, t.title + " no live text")
        const s = await share(page)
        assert.equal(s.theme, theme)
        assert.equal(s.mode, mode)
        assert.ok(Math.abs(s.time - t.duration * 0.75) < 1e-6, t.title + " frame " + s.time)
        assert.deepEqual(s.tape, JSON.parse(await page.inputValue("#code")))
        if (!remote) assert.deepEqual(s.tape, clean(t))
        report.studies++
        if (url.endsWith("/lyranim/") && mode === "cinema" && theme === "obsidian-cinema") {
          const name = "study-" + String(n).padStart(2, "0")
          const tex = await download(page, "tex", name)
          assert.match(tex.text, /\\end\{document\}/)
          assert.ok(
            fromTikz(tex.text, { animate: false, draggable: false }).blocks[0].items.length > 0,
          )
          const file = await download(page, "html", name)
          assert.match(file.text, /<lyranim-player /)
          assert.ok(file.text.includes('"application/json"'))
          await page.click("#export")
          await page.click("[data-format=embed]")
          await page.waitForFunction(
            () => document.querySelector("#toast").textContent === "Player HTML copied",
          )
          const copied = await page.evaluate(() => navigator.clipboard.readText())
          assert.ok(copied.includes('lyranim-player mode="cinema"'))
          assert.equal(JSON.parse(copied.match(/application\/json">([^<]*)</)[1]).title, t.title)
        }
      }
      console.log("  All 36", mode, theme, "previews and links")
    }
  }
  assert.equal(report.studies, 144)
  ms.sort((a, b) => a - b)
  report.switchMs = { median: ms[71], p95: ms[136] }
  const win = page.locator(".ly-viewport")
  const end = await win.evaluate((el) => el.scrollTop)
  await win.hover()
  await page.mouse.wheel(0, -840)
  await page.waitForSelector(".ly-live:visible")
  assert.equal(await page.textContent(".ly-live"), "↓ Back to live explanation")
  await page.waitForFunction(
    (end) => document.querySelector(".ly-viewport").scrollTop < end - 250,
    end,
  )
  await page.click(".ly-live")
  await page.waitForFunction(
    (end) => document.querySelector(".ly-viewport").scrollTop >= end - 1,
    end,
  )
  await page.click("#cinema")
  await page.waitForSelector(".ly-cinema")
  await page.click("#choose")
  await page.fill("#filter", "secant")
  await changed(page, () => page.press("#filter", "Enter"))
  assert.equal(await page.textContent("#title"), showcase[0].title)
  await page.click("#play")
  await page.waitForFunction(() => document.querySelector("#play").dataset.action === "Pause")
  await page.click("#play")
  await page.click("#restart")
  assert.equal(await page.inputValue("#scrub"), "0")
  await page.focus("#scrub")
  await page.keyboard.press("ArrowRight")
  assert.ok(Number(await page.inputValue("#scrub")) > 0)
  console.log("  Classroom detachment and return, filter, playback and seeking")
  const templates = caps.studioTemplates.filter((t) => t.source)
  for (const t of templates) {
    await page.click("#choose")
    await page.fill("#filter", t.title)
    await changed(page, () =>
      page.locator("#options").getByRole("button", { name: t.title, exact: true }).click(),
    )
    assert.equal(await page.textContent("#title"), t.title)
    const code = await page.inputValue("#code")
    if (t.lang === "tikz") assert.equal(code, t.source)
    else assert.deepEqual(JSON.parse(code), JSON.parse(t.source))
    await page.waitForFunction((title) => window.lastFrame?.title === title, t.title)
    assert.equal(await page.textContent("#issues"), "0 collisions")
  }
  console.log("  " + templates.length + " standalone Studio templates")
}
