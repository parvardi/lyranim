import { chromium } from "playwright"
import { studio } from "./studio.mjs"
// Measure the editor's input handler through mounted, font-ready preview and
// a forced geometry read. The next display scan-out is a separate clock.
const server = await studio({ port: 0 })
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1350, height: 810 } })
  const errors = []
  page.on("pageerror", (e) => errors.push(e.message))
  await page.goto("http://127.0.0.1:" + server.address().port + "/")
  for (const lang of ["tikz", "ts", "json"]) {
    await page.locator("[data-lang=" + lang + "]").click()
    if (lang === "ts") await page.locator("#run").click()
    await page.waitForFunction(() =>
      document.querySelector("#status").textContent.startsWith("Preview updated"),
    )
    const result = await page.evaluate(async (lang) => {
      const input = document.querySelector("#code")
      const source = input.value
      const values = []
      let previous
      for (let i = 0; i < 110; i++) {
        const change = i % 2
        input.value =
          lang === "tikz"
            ? source.replace("2.4,3.2", change ? "2.8,3.2" : "2.3,3.2")
            : lang === "ts"
              ? source.replace("a+b=c", "a+" + (change ? "x" : "y") + "=c")
              : source.replace("i\\\\theta", "i\\\\" + (change ? "alpha" : "beta"))
        const start = performance.now()
        await new Promise((resolve, reject) => {
          const timer = setTimeout(
            () => reject(Error(document.querySelector("#status").textContent)),
            4000,
          )
          document.addEventListener(
            "lyranim-preview",
            () => {
              clearTimeout(timer)
              resolve()
            },
            { once: true },
          )
          input.dispatchEvent(new InputEvent("input"))
        })
        const el = document.querySelector(
          lang === "tikz" ? "#preview path[data-source]" : "#preview [data-latex]",
        )
        if (!el.getBoundingClientRect().width) throw Error("Missing rendered content")
        const signature = lang === "tikz" ? el.getAttribute("d") : el.dataset.latex
        if (signature === previous) throw Error("Edit did not reach the player")
        previous = signature
        if (i >= 10) values.push(performance.now() - start)
        await new Promise(requestAnimationFrame)
      }
      values.sort((a, b) => a - b)
      return {
        lang,
        samples: values.length,
        median: values[49],
        p95: values[94],
        max: values.at(-1),
      }
    }, lang)
    console.log(JSON.stringify(result))
    if (result.p95 >= 25) process.exitCode = 1
  }
  if (errors.length) throw Error(errors.join("\n"))
} finally {
  await browser.close()
  server.close()
}
