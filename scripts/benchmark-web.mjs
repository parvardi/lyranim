import { chromium } from "playwright"
import assert from "node:assert/strict"
import { siteServer, observeErrors } from "./site-server.mjs"

const server = process.env.LYRANIM_SITE
  ? { url: process.env.LYRANIM_SITE, close() {} }
  : await siteServer()
const browser = await chromium.launch()
const errors = []
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 980 } })
  observeErrors(page, errors, server.url)
  const rows = []
  for (const language of ["tikz", "dsl", "ts"]) {
    await page.goto(server.url)
    await page.waitForSelector("#preview [data-latex]")
    await page.waitForFunction(() => /^\d/.test(document.querySelector("#fps").textContent))
    if (language !== "tikz") await page.click("[data-lang=" + language + "]")
    if (language === "ts") {
      await page.click("#run")
      await page.waitForFunction(() =>
        document.querySelector("#status").textContent.startsWith("Preview updated"),
      )
    }
    const row = await page.evaluate(async (lang) => {
      const input = document.querySelector("#code"),
        template = input.value
      if (!template.includes("P_3")) throw Error("Missing hero source")
      const samples = []
      let ready
      function onPreview() {
        // Include synchronous event handling and force styles and layout
        // for the changed equation before recording an edit as complete.
        const el = document.querySelector('#preview [data-latex^="B("]')
        const box = el?.getBoundingClientRect()
        ready({ text: el?.dataset.latex, width: box?.width, end: performance.now() })
      }
      document.addEventListener("lyranim-preview", onPreview)
      try {
        for (let i = 0; i < 110; i++) {
          await new Promise(requestAnimationFrame)
          const label = "P_" + (3 + ((i + 1) % 7))
          const updated = new Promise((res, rej) => {
            const timeout = setTimeout(
              () => rej(Error(document.querySelector("#status").textContent)),
              2500,
            )
            ready = (value) => {
              clearTimeout(timeout)
              res(value)
            }
          })
          input.value = template.replaceAll("P_3", label)
          const begin = performance.now()
          input.dispatchEvent(
            new InputEvent("input", {
              bubbles: true,
              inputType: "insertText",
              data: label.slice(-1),
            }),
          )
          const { text, width, end } = await updated
          if (!text?.includes(label) || !width)
            throw Error("Stale preview for " + lang + " " + label + " " + text)
          if (i >= 10) samples.push(end - begin)
        }
      } finally {
        document.removeEventListener("lyranim-preview", onPreview)
      }
      samples.sort((a, b) => a - b)
      return { lang, n: samples.length, median: samples[49], p95: samples[94], max: samples[99] }
    }, language)
    rows.push(row)
    console.log(JSON.stringify(row))
  }
  assert.deepEqual(errors, [])
  for (const r of rows) assert.ok(r.p95 < 25, r.lang + " live edit p95 must be under 25 ms")
} finally {
  await browser.close()
  server.close()
}
