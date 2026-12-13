// Serve the two-line example verbatim from a nested, static course site.
// It should work with only the two downloads beside the page. Use a local
// build or a release whose checksums you verified before executing the script.
import assert from "node:assert/strict"
import { createServer } from "node:http"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { once } from "node:events"
import { join } from "node:path"
import { chromium, firefox, webkit } from "playwright"

const name = process.argv[2] ?? "chromium"
assert.ok(["chromium", "firefox", "webkit"].includes(name))
const root = process.argv[3] ?? "output/v2/release"
const js = "lyranim-embed.global.js"
const json = "lyranim-demo.json"
const path = "/course/Lesson%202/"
const source = `<!doctype html>
<meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Mathematics in motion</title>
<style>body{margin:0}</style>
<script defer src="./lyranim-embed.global.js"></script>
<lyranim-player src="./lyranim-demo.json" mode="cinema"></lyranim-player>`

const files = new Map([
  [path, ["text/html", Buffer.from(source)]],
  [path + js, ["text/javascript", readFileSync(join(root, js))]],
  [path + json, ["application/json", readFileSync(join(root, json))]],
])
const sha = (data) => createHash("sha256").update(data).digest("hex")
const server = createServer((req, res) => {
  const asset = files.get(req.url)
  if (!asset || req.method !== "GET") return res.writeHead(404).end()
  res.writeHead(200, {
    "Content-Type": asset[0] + "; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "no-store",
  })
  res.end(asset[1])
})
server.listen(0, "127.0.0.1")
await once(server, "listening")
let browser
try {
  const origin = "http://127.0.0.1:" + server.address().port
  browser = await { chromium, firefox, webkit }[name].launch()
  const page = await browser.newPage({
    viewport: { width: 960, height: 820 },
    deviceScaleFactor: 2,
  })
  page.setDefaultTimeout(15000)
  const errors = [],
    requests = []
  page.on("pageerror", (e) => errors.push(e.message))
  await page.route(/^https?:/, async (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== origin || !files.has(url.pathname)) {
      errors.push(url.pathname)
      return route.abort()
    }
    requests.push(url.pathname)
    return route.continue()
  })
  await page.goto(origin + path)
  await page.waitForFunction(() => !!document.querySelector("lyranim-player").player)
  const tape = await page.evaluate(async () => {
    const el = document.querySelector("lyranim-player")
    const player = await el.ready
    if (el.currentTime || player.playing || !el.shadowRoot || !window.Lyranim)
      throw Error("Initial state")
    return player.tape
  })
  assert.deepEqual(tape, JSON.parse(files.get(path + json)[1]))
  const samples = []
  for (const width of [960, 390, 320]) {
    await page.setViewportSize({ width, height: 820 })
    // ResizeObserver runs after the frame callback, before paint. Sample
    // geometry in the next callback, after that first paint has settled.
    await page.evaluate(() => new Promise(requestAnimationFrame))
    for (const frame of [0, 60, 180, 300, 420, 492, 540, 599, 300, 0]) {
      const sample = await page.evaluate(async (i) => {
        const el = document.querySelector("lyranim-player")
        el.seek(i / 60)
        await document.fonts.ready
        await new Promise(requestAnimationFrame)
        const { root } = el.player
        const { width, height } = root.querySelector(".ly-frame").getBoundingClientRect()
        const { boxes, clipped, broken, overlaps, contrast } = el.player.audit()
        const math = [...root.querySelectorAll("[data-latex] .katex")]
        if (!math.length || math.some((n) => getComputedStyle(n).userSelect !== "text"))
          throw Error("Formula selection")
        return {
          width,
          height,
          time: el.currentTime,
          boxes: boxes.length,
          issues: clipped.length + broken.length + overlaps.length + contrast.length,
          overflow: document.documentElement.scrollWidth - innerWidth,
        }
      }, frame)
      assert.equal(sample.issues, 0)
      assert.equal(sample.overflow, 0)
      assert.equal(sample.boxes, 9)
      assert.ok(
        Math.abs(sample.width - width) < 0.1 && Math.abs(sample.height - (width * 9) / 16) < 0.1,
        JSON.stringify({ viewport: width, frame, ...sample }),
      )
      assert.ok(Math.abs(sample.time - frame / 60) < 1e-9)
      if (frame === 492 && width === 960 && name === "chromium") {
        const png = await page.screenshot({
          clip: { x: 0, y: 0, width: 960, height: 540 },
          animations: "disabled",
        })
        assert.equal(sha(png), sha(readFileSync("docs/cover.png")))
      }
      samples.push(sample)
    }
    const slider = page.locator("lyranim-player .ly-sliders input").first()
    await slider.focus()
    const before = await slider.inputValue()
    await slider.press("ArrowRight")
    assert.notEqual(await slider.inputValue(), before)
    await page.locator("lyranim-player .ly-sliders button").click()
    assert.equal(await slider.inputValue(), before)
  }
  assert.deepEqual(errors, [])
  assert.deepEqual(requests, [...files.keys()])
  console.log(
    JSON.stringify({
      engine: name,
      version: browser.version(),
      requests,
      samples: samples.length,
      issues: 0,
      bundle: sha(files.get(path + js)[1]),
      tape: sha(files.get(path + json)[1]),
    }),
  )
} finally {
  await browser?.close()
  server.close()
}
