// Test the render archive directly from disk with network access disabled.
// Run once in gallery/renders, then against a clean extraction of the zip.
import assert from "node:assert/strict"
import { access, mkdir, readFile } from "node:fs/promises"
import { resolve, join } from "node:path"
import { pathToFileURL } from "node:url"
import { chromium } from "playwright"
import { checkpoints, colors } from "./review.mjs"

const root = resolve(process.argv[2] || "gallery/renders")
const dir = "output/v2/review-check/"
const base = pathToFileURL(root + "/").href
const telemetry = JSON.parse(await readFile(join(root, "telemetry.json"), "utf8"))
assert.equal(telemetry.length, 36)
await mkdir(dir, { recursive: true })
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 930 } })
  page.setDefaultTimeout(7500)
  const errors = []
  page.on("pageerror", (e) => errors.push(e.message))
  page.on("request", (r) => {
    if (!r.url().startsWith(base)) errors.push(r.url())
  })
  await page.context().setOffline(true)
  await page.goto(base + "index.html")
  const click = (selector) => page.locator(selector).click()
  const text = (selector) => page.locator(selector).textContent()
  const decode = () =>
    page.evaluate(async () => {
      for (const img of document.images) if (img.getClientRects().length) await img.decode()
    })
  const shot = async (name) => {
    await decode()
    const size = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth])
    assert.equal(size[0], size[1], "Overflow at " + name + " " + size)
    await page.screenshot({ path: dir + name + ".png", fullPage: true })
  }
  const paired = await page.locator("#compare").isVisible()
  const widths = [1440, 1280, 1101, 1100, 820, 390, 320]
  const resize = (width) => page.setViewportSize({ width, height: width > 1100 ? 900 : 800 })
  assert.equal(await text("#title"), telemetry[24].title)
  for (const width of widths) {
    await resize(width)
    await shot("frame-" + width)
  }
  await resize(1440)
  await page.fill("#find", "perspective1024")
  assert.equal(await page.locator("#studies button:visible").count(), 0)
  await page.fill("#find", "snake")
  await page.press("#find", "Enter")
  assert.equal(await text("#title"), telemetry[28].title)
  await page.keyboard.press("ArrowDown")
  assert.equal(await text("#title"), telemetry[29].title)
  await page.keyboard.press("ArrowUp")
  await page.keyboard.press("t")
  await page.keyboard.press("ArrowLeft")
  assert.equal(await page.locator("#frame").getAttribute("src"), "29/warm-monograph/45.png")
  await click("#boxes")
  await shot("boxes")
  if (paired) {
    await click("#compare")
    await decode()
    assert.equal(await page.locator("#thumbs button").count(), 6)
    const options = await page.locator(".pane select").first().locator("option").allTextContents()
    const choose = async (left, right) => {
      for (const [k, name] of [left, right].entries())
        await page.locator(".pane select").nth(k).selectOption({ label: name })
      await decode()
    }
    if (await page.locator("#difference").isEnabled()) {
      await click("#difference")
      assert.ok(["Frame changed", "Same pixels · audit changed"].includes(await text("#change")))
    }
    if (options.includes("Pass 4") && options.includes("Pass 4b")) {
      await choose("Pass 4", "Pass 4b")
      await click("#studies button:nth-child(2)")
      await click("#dark")
      await click("#thumbs button:first-child")
      assert.equal(await text(".pane:first-child .flag"), "1")
      assert.equal(await text(".pane:last-child .ok"), "0")
      const matches = await Promise.all(
        ["pass-4", "pass-4b"].map(async (pass) => {
          const path = join(root, "reviews", pass, "report.json")
          return JSON.parse(await readFile(path, "utf8")).reports[1].themes[colors[0]][0]
        }),
      )
      assert.equal(matches[0].sha256, matches[1].sha256)
      assert.deepEqual(
        matches.map((r) => r.contrast.length),
        [1, 0],
      )
      assert.equal(await text("#change"), "Same pixels · audit changed")
      for (const width of widths) {
        await resize(width)
        await shot("contrast-" + width)
      }
    }
    await resize(1440)
    if (options.includes("Pass 12") && options.includes("Pass 13")) {
      await choose("Pass 12", "Pass 13")
      assert.equal(await text("#change"), "Identical frames")
      assert.equal(await page.locator("#difference").isDisabled(), true)
    }
    await choose(options[0], options.at(-1))
    await click("#studies button:nth-child(25)")
    await click("#light")
    await click("#thumbs button:last-child")
    await shot("pair")
    await click("#frames")
    console.log("Compared", options.length, "passes")
  }
  await resize(820)
  await page.selectOption("#mobile", "26")
  assert.equal(await text("#title"), telemetry[26].title)
  await shot("mobile")

  let boxes = 0,
    frames = 0
  for (const [i, report] of telemetry.entries()) {
    const { id, title, themes } = report
    await page.selectOption("#mobile", String(i))
    assert.equal(await text("#title"), title)
    for (const [t, theme] of colors.entries()) {
      await click(t ? "#light" : "#dark")
      await decode()
      const result = await page.evaluate(async () => {
        const items = []
        for (const btn of document.querySelectorAll("#thumbs button")) {
          btn.click()
          const img = document.getElementById("frame")
          await img.decode()
          const rects = Array.from(document.querySelectorAll("#overlay rect"), (r) => {
            const value = (key) => Number(r.getAttribute(key))
            return [value("x"), value("y"), value("width"), value("height")]
          })
          items.push([img.getAttribute("src"), img.naturalWidth, img.naturalHeight, rects])
        }
        const links = Array.from(document.links, (a) => a.getAttribute("href")).filter(Boolean)
        return { items, links }
      })
      for (const href of result.links) await access(join(root, href))
      assert.equal(result.items.length, checkpoints.length)
      for (const [j, percent] of checkpoints.entries()) {
        const measured = themes[theme][j]
        assert.equal(Math.round(measured.at * 100), percent)
        assert.deepEqual(result.items[j], [
          id + "/" + theme + "/" + percent + ".png",
          1920,
          1080,
          measured.boxes.map(({ x, y, w, h }) => [x, y, w, h]),
        ])
        frames++
        boxes += measured.boxes.length
      }
    }
  }
  assert.equal(frames, 648)
  assert.equal(
    boxes,
    telemetry.flatMap((r) =>
      Object.values(r.themes).flatMap((group) => group.flatMap((f) => f.boxes)),
    ).length,
  )
  assert.deepEqual(errors, [])
  console.log({ frames, boxes, widths, errors })
} finally {
  await browser.close()
}
