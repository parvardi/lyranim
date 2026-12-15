import { chromium } from "playwright"
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { preview } from "vite"
import { pathToFileURL } from "node:url"
import pkg from "../package.json" with { type: "json" }

const browser = await chromium.launch()
const built = process.argv.includes("--built")
const offline = process.argv.includes("--offline")
const standalone = pathToFileURL("dist/lyranim-gallery-" + pkg.version + ".html").href
let server
try {
  if (built)
    server = await preview({
      root: "gallery",
      base: "/course/animations/",
      configFile: false,
      logLevel: "error",
      preview: { host: "127.0.0.1", port: 0 },
    })
  const url = offline
    ? standalone
    : (server?.resolvedUrls.local[0] ?? process.env.LYRANIM_URL ?? "http://127.0.0.1:5194")
  const p = await browser.newPage({ viewport: { width: 1440, height: 970 } })
  const errors = []
  const loaded = new Set()
  if (offline) {
    await p.context().setOffline(true)
    p.context().on("request", (req) => {
      const u = req.url()
      if (u !== standalone && !/^(data|blob):/.test(u))
        errors.push(["Unexpected request", u.slice(0, 100)])
    })
  }
  p.on("pageerror", (e) => errors.push(String(e)))
  p.on("response", (response) => {
    if (!response.url().startsWith("http")) return
    if (response.status() >= 400 || (built && !response.url().startsWith(url)))
      errors.push([response.status(), response.url()])
    loaded.add(new URL(response.url()).pathname.split("/").pop())
  })
  p.on("console", (msg) => {
    if (msg.type() === "error") console.log(msg.text().slice(0, 260))
  })
  await p.goto(url)
  p.setDefaultTimeout(10000)
  await p.waitForSelector(".ly-type")
  await p.evaluate(() => document.fonts.ready)
  await p.screenshot({ path: "/tmp/lyranim-gallery.png" })
  assert.equal(await p.locator(".tile:visible").count(), 36)
  const partial = await p.locator("#list").evaluate((list) => {
    const { top, bottom } = list.getBoundingClientRect()
    return [...list.children]
      .filter((t) => {
        const box = t.getBoundingClientRect()
        return box.bottom > top && box.top < bottom && (box.bottom > bottom || box.top < top)
      })
      .map((t) => t.innerText)
  })
  assert.deepEqual(partial, [])
  for (const [query, id] of [
    ["mobius", "26"],
    ["{7,3}", "26"],
    ["Fourier π", "27"],
    ["TikZ-cd", "29"],
    ["attention QKV", "33"],
    ["lean inequality", "34"],
    ["01", "01"],
    ["BFS", "18"],
  ]) {
    await p.fill("#search", query)
    const visible = p.locator(".tile:visible")
    assert.equal(await visible.count(), 1, query)
    assert.match(await visible.innerText(), new RegExp("^" + id))
  }
  await p.fill("#search", "not-present")
  assert.equal(await p.textContent("#studies"), "0 studies")
  await p.fill("#search", "")
  // Exercise the actual menu and seek controls, including production chunks
  // and the offline bundle. No direct imports from the development runtime.
  const visited = await p.evaluate(async () => {
    const seen = []
    for (const tile of document.querySelectorAll(".tile")) {
      tile.click()
      const bar = document.querySelector("#stage .ly-controls input[type=range]")
      bar.value = bar.max
      bar.dispatchEvent(new Event("input"))
      await document.fonts.ready
      const frame = document.querySelector("#stage .ly-frame")
      const id = frame.dataset.block
      if (
        frame.querySelector("[data-broken]") ||
        !frame.querySelector("[data-latex] .katex") ||
        !frame.querySelector("svg path") ||
        !frame.getBoundingClientRect().height ||
        !tile.innerText.includes(frame.closest(".ly-viewport").getAttribute("aria-label"))
      ) {
        throw Error(
          "Bad gallery frame " +
            JSON.stringify({
              id,
              title: frame.closest(".ly-viewport").getAttribute("aria-label"),
              label: tile.innerText,
              broken: frame.querySelector("[data-broken]")?.dataset.broken,
              math: frame.querySelectorAll("[data-latex] .katex").length,
              svg: frame.querySelectorAll("svg path").length,
              height: frame.getBoundingClientRect().height,
            }),
        )
      }
      seen.push(id)
    }
    return seen
  })
  assert.deepEqual(
    visited,
    Array.from({ length: 36 }, (_, i) => "plate-" + String(i + 1).padStart(2, "0")),
  )
  await p.evaluate(() => (location.hash = "26"))
  await p.waitForFunction(() => document.querySelector("#counter").textContent === "26 / 36")
  await p.click("#edit")
  await p.click("#example")
  const run = async () => {
    await p.click("#run")
    await p.waitForSelector("#run:enabled")
    return p.textContent("#status")
  }
  assert.match(await run(), /Distribution/)
  const code = await p.inputValue("#source")
  await p.selectOption("#language", "TikZ")
  const projection = (await p.inputValue("#source")).replace("(2,3);", "(1,3);")
  await p.fill("#source", projection)
  assert.match(await run(), /TikZ diagram/)
  assert.equal(await p.locator("[data-drag]").count(), 3)
  await p.selectOption("#language", "JSON")
  assert.equal(JSON.parse(await p.inputValue("#source")).title, "TikZ diagram")
  await p.fill("#source", "not json")
  assert.match(await run(), /SyntaxError/)
  await p.selectOption("#language", "TypeScript")
  assert.equal(await p.inputValue("#source"), code)
  await p.click("#next")
  await p.click("#prev")
  await p.selectOption("#language", "TikZ")
  assert.equal(await p.inputValue("#source"), projection)
  await p.fill("#source", "\\input{disallowed.tex}")
  assert.match(await run(), /Unsafe/)
  await p.click("#proof")
  assert.match(await run(), /A square gives the bound/)
  const poster = p.waitForEvent("download")
  await p.click("#poster")
  const svg = await readFile(await (await poster).path(), "utf8")
  assert.match(svg, /data-issues="0"/)
  assert.match(svg, /Q\.E\.D\./)
  await p.click("#revert")
  await p.click("#gallery")
  await p.click("#classroom")
  await p.waitForSelector(".ly-classroom")
  await p.locator(".ly-viewport").hover()
  await p.mouse.wheel(0, -230)
  await p.click(".ly-live")
  await p.click("#cinema")
  await p.click("#theme")
  await p.fill("#search", "nine-point")
  await p.locator(".tile:visible").click()
  await p.click(".ly-play")
  await p.fill("#search", "")
  const downloaded = p.waitForEvent("download")
  await p.click("#download")
  const tape = JSON.parse(await readFile(await (await downloaded).path(), "utf8"))
  assert.equal(tape.theme, "warm-monograph")
  assert.equal(tape.metadata.number, "13")
  await p.evaluate(() => window.scrollTo(0, 0))
  await p.setViewportSize({ width: 390, height: 850 })
  await p.screenshot({ path: "/tmp/lyranim-mobile.png" })
  await p.setViewportSize({ width: 320, height: 740 })
  await p.fill("#search", "Miller 110")
  await p.locator(".tile:visible").click()
  assert.match(p.url(), /#32$/)
  assert.ok((await p.locator("#stage").boundingBox()).y >= 0)
  await p.evaluate(() => (location.hash = "26"))
  await p.waitForFunction(() => document.querySelector("#counter").textContent === "26 / 36")
  await p.click("#edit")
  const overflow = await p.evaluate(() =>
    [
      document.documentElement,
      ...document.querySelectorAll(".tools,#stage,nav,.ly-controls,#counter,.info"),
    ]
      .filter((x) => x.scrollWidth > x.clientWidth)
      .map((x) => x.id || x.className || x.nodeName),
  )
  assert.deepEqual(overflow, [])
  await p.click("#classroom")
  await p.waitForSelector("#pan")
  assert.equal(
    await p.locator(".ly-viewport").evaluate((el) => {
      el.scrollLeft = 300
      return el.scrollLeft
    }),
    300,
  )
  assert.equal(await p.locator(".ly-page").evaluate((el) => el.getBoundingClientRect().width), 960)
  if (offline) {
    const assets = await p.evaluate(async () => {
      const logo = document.querySelector(".brand img")
      const sprite = new Image()
      sprite.src = getComputedStyle(document.querySelector(".preview")).backgroundImage.slice(5, -2)
      await Promise.all([logo.decode(), sprite.decode(), document.fonts.ready])
      return [
        logo.src.startsWith("data:image/svg+xml"),
        sprite.src.startsWith("data:image/webp"),
        sprite.width,
        sprite.height,
        [...document.fonts].some((f) => f.family.startsWith("KaTeX") && f.status === "loaded"),
      ]
    })
    assert.deepEqual(assets, [true, true, 204, 186 * 36, true])
  } else {
    for (const asset of ["previews.webp", "mark.svg", "kernel.js"])
      assert.ok(loaded.has(asset), asset)
  }
  assert.deepEqual(errors, [])
  console.log(
    url,
    "· 36 scenes, topic search, TypeScript / TikZ / JSON, classroom, themed download and 320px navigation passed",
  )
} finally {
  await browser.close()
  if (server) await server.close()
}
