import { chromium } from "playwright"
import assert from "node:assert/strict"
const browser = await chromium.launch()
try {
  const p = await browser.newPage({ viewport: { width: 1440, height: 970 } })
  const errors = []
  p.on("pageerror", (e) => {
    console.error(e)
    errors.push(e)
  })
  p.on("console", (msg) => {
    if (msg.type() === "error") console.log(msg.text().slice(0, 260))
  })
  await p.goto(process.env.LYRANIM_URL ?? "http://127.0.0.1:5194")
  p.setDefaultTimeout(6500)
  await p.waitForSelector(".ly-type")
  await p.evaluate(() => document.fonts.ready)
  await p.screenshot({ path: "/tmp/lyranim-gallery.png" })
  await p.click("#edit")
  await p.click("#example")
  await p.click("#run")
  await p.waitForSelector("#run:enabled")
  console.log(await p.textContent("#status"))
  assert.match(await p.textContent("#status"), /Distribution/)
  await p.click("#revert")
  await p.click("#classroom")
  await p.waitForSelector(".ly-classroom")
  await p.locator(".ly-viewport").hover()
  await p.mouse.wheel(0, -230)
  await p.click(".ly-live")
  await p.click("#cinema")
  await p.fill("#search", "nine-point")
  await p.locator(".tile:visible").click()
  await p.click(".ly-play")
  await p.fill("#search", "")
  await p.evaluate(() => window.scrollTo(0, 0))
  await p.setViewportSize({ width: 390, height: 850 })
  await p.screenshot({ path: "/tmp/lyranim-mobile.png" })
  console.log(
    await p.evaluate(() => [document.body.scrollWidth, document.documentElement.scrollWidth]),
  )
  assert.equal(errors.length, 0)
} finally {
  await browser.close()
}
