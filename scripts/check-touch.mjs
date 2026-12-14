import assert from "node:assert/strict"
import { decodeScene } from "lyranim"
import { observeErrors } from "./site-server.mjs"

// Mouse events do not exercise Chromium's native touch panning threshold.
// Dispatch a changing contact and check the last sample, not just the first.
export async function checkTouch(browser, url, errors, width) {
  const context = await browser.newContext({
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
    viewport: { width, height: width === 768 ? 1024 : 812 },
    permissions: ["clipboard-read", "clipboard-write"],
  })
  try {
    const page = await context.newPage()
    observeErrors(page, errors, url)
    const input = await context.newCDPSession(page)
    const settle = () =>
      page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
    async function swipe(selector, dx, dy, position = 0.5) {
      const item = page.locator(selector).first()
      await item.scrollIntoViewIfNeeded()
      await settle()
      const box = await item.boundingBox()
      const x = box.x + box.width * position
      const y = box.y + box.height / 2
      const send = (type, fraction = 0) =>
        input.send("Input.dispatchTouchEvent", {
          type,
          touchPoints:
            type === "touchEnd"
              ? []
              : [
                  {
                    x: x + fraction * dx,
                    y: y + fraction * dy,
                    id: 7,
                    radiusX: 3,
                    radiusY: 3,
                  },
                ],
        })
      await send("touchStart")
      for (let step = 1; step <= 9; step++) await send("touchMove", step / 9)
      await send("touchEnd")
      await settle()
      const after = await item.boundingBox()
      return { x: after.x - box.x, y: after.y - box.y }
    }
    async function drag(dx, dy) {
      const at = await swipe("[data-drag=P1]", dx, dy)
      assert.ok(
        Math.abs(at.x - dx) < 1 && Math.abs(at.y - dy) < 1,
        JSON.stringify({ width, dx, dy, at }),
      )
      return at
    }
    await page.goto(url)
    await page.waitForFunction(
      () => document.querySelector("#issues").textContent === "0 collisions",
    )
    const cinema = await drag(24, 14)
    const field = "#preview .ly-sliders input:visible"
    const initial = await page.inputValue(field)
    await swipe(field, 46, 0, 0.32)
    const value = await page.inputValue(field)
    assert.ok(+value > +initial)
    await page.tap("#share")
    await page.waitForFunction(
      () =>
        location.hash.startsWith("#scene=") &&
        document.querySelector("#toast").textContent === "Scene link copied",
    )
    const { state } = await decodeScene(new URL(page.url()).hash)
    assert.equal(state.params.t, +value)
    assert.ok(state.points.P1)
    await page.reload()
    await page.waitForSelector("[data-drag=P1]")
    assert.equal(await page.inputValue(field), value)
    await page.tap("#classroom")
    await page.waitForSelector(".ly-classroom .ly-viewport")
    const classroom = await drag(16, 12)
    assert.equal(
      await page.isVisible(".ly-live"),
      false,
      "A drag must preserve the live explanation",
    )

    // An ordinary swipe on a board must still scroll, detach and allow return.
    await page.tap('.tile[data-study="13"]')
    const atStudy = () =>
      page.waitForFunction(
        () => Math.abs(document.querySelector(".ly-viewport").scrollTop - 13 * 540) < 1,
      )
    await atStudy()
    // Tapping during a fling stops the inertial scroll on a mobile device.
    // Wait for the browser to finish that gesture before tapping Return.
    await page.locator(".ly-viewport").evaluate((el) => {
      window.didScroll = false
      el.addEventListener("scrollend", () => (window.didScroll = true), { once: true })
    })
    await swipe(".ly-viewport", 0, 92, 0.05)
    await page.waitForSelector(".ly-live:visible")
    await page.waitForFunction(
      () => window.didScroll && document.querySelector(".ly-viewport").scrollTop < 13 * 540 - 30,
    )
    await page.tap(".ly-live")
    await atStudy()
    await page.tap("#export")
    await page.waitForSelector("#formats")
    assert.equal(await page.locator("#formats button:visible").count(), 5)
    return { width, cinema, classroom, initial, value }
  } finally {
    await context.close()
  }
}
