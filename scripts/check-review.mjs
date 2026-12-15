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
          items.push([
            img.getAttribute("src"),
            img.naturalWidth,
            img.naturalHeight,
            rects,
            Array.from(document.querySelectorAll("#stats b"), (el) => el.textContent),
          ])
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
          [
            String(measured.boxes.length),
            measured.minContrast.toFixed(2) + "∶1",
            ...(measured.minCvdContrast
              ? ["deuteranopia", "protanopia"].map(
                  (vision) => measured.minCvdContrast[vision].toFixed(2) + "∶1",
                )
              : []),
            String(
              measured.overlaps.length +
                measured.clipped.length +
                measured.broken.length +
                measured.contrast.length +
                (measured.cvdContrast?.length ?? 0),
            ),
          ],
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
  const films = await page.locator("#film").isVisible()
  if (process.argv.includes("--films")) assert.ok(films, "Missing review of decoded movies")
  let cells = 0
  if (films) {
    await click("#film")
    assert.ok(await page.locator("#footage").isVisible())
    assert.equal(
      await page
        .locator("#single, #dual, #theme, #thumbs")
        .evaluateAll((nodes) => nodes.every((n) => n.hidden)),
      true,
    )
    for (const [i, { id, title }] of telemetry.entries()) {
      await page.selectOption("#mobile", String(i))
      assert.equal(await text("#title"), title)
      const file = "transitions/" + id
      const records = "playback/" + id + ".json"
      const source = JSON.parse(await readFile(join(root, file + ".json"), "utf8"))
      const playback = JSON.parse(await readFile(join(root, records), "utf8"))
      assert.equal(source.videoSHA256, playback.videoSHA256)
      const result = await page.evaluate(async () => {
        const node = (key) => document.getElementById(key)
        const photo = node("photo")
        await photo.decode()
        const selectors = Array.from(node("reasonButtons").children)
        const thumbs = Array.from(node("neighbors").children)
        const rows = selectors.map((btn) => {
          btn.click()
          const initial = node("clock").textContent
          const points = thumbs.map((thumb) => {
            thumb.click()
            return [
              thumb.textContent,
              node("clock").textContent,
              photo.alt,
              photo.style.top,
              photo.style.left,
              node("quality").querySelector("b").textContent,
              Number(node("locator").getAttribute("x1")),
              Number(node("locator").getAttribute("x2")),
              node("position").textContent,
              thumb.getAttribute("aria-pressed"),
            ]
          })
          return { center: btn.querySelector("span").textContent, initial, points }
        })
        return {
          src: photo.getAttribute("src"),
          size: [photo.naturalWidth, photo.naturalHeight],
          rows,
          links: ["sheet", "filmArt", "details", "scores"].map((k) => node(k).getAttribute("href")),
          graph: node("trace").getAttribute("d"),
        }
      })
      assert.equal(result.src, file + ".png")
      assert.deepEqual(result.size, [1920, 1080])
      assert.deepEqual(result.links, [file + ".png", file + ".png", file + ".json", records])
      const high = Math.max(...source.delta)
      assert.equal(
        result.graph,
        "M0 100 L" +
          source.delta.map((v, j) => j + " " + (99 - (96 * v) / high).toFixed(2)).join(" L") +
          " L599 100 Z",
      )
      assert.equal(result.rows.length, 3)
      const clock = (t) => "Frame " + t + " · " + (t / 60).toFixed(3) + " s"
      for (const [row, { center, initial, points }] of result.rows.entries()) {
        const pick = source.centers[row]
        const start = Math.max(0, Math.min(597, pick - 1))
        assert.equal(center, "#" + pick)
        assert.equal(initial, clock(pick))
        assert.equal(points.length, 3)
        for (const [col, point] of points.entries()) {
          const t = start + col
          assert.deepEqual(point, [
            "Frame " + t,
            clock(t),
            title + ", decoded frame " + t,
            -100 * row + "%",
            -100 * col + "%",
            "RGB SSIM " + playback.scores[t].toFixed(6),
            t,
            t,
            ((source.delta[t] * 100) / high).toFixed(1) + "% of peak",
            "true",
          ])
          cells++
        }
      }
    }
    assert.equal(cells, 324)
    await page.selectOption("#mobile", "7")
    await click("#neighbors button:first-child")
    const time = await text("#clock")
    await page.keyboard.press("ArrowLeft")
    assert.notEqual(await text("#clock"), time)
    assert.equal(
      await page.locator("#neighbors button:last-child").getAttribute("aria-pressed"),
      "true",
    )
    await page.keyboard.press("ArrowRight")
    assert.equal(await text("#clock"), time)
    await page.keyboard.press("ArrowDown")
    assert.equal(await text("#title"), telemetry[8].title)
    for (const width of widths) {
      await resize(width)
      await shot("film-" + width)
    }
    await page.keyboard.press("Escape")
    assert.ok(await page.locator("#single").isVisible())
    assert.equal(await page.locator("#frames").getAttribute("aria-pressed"), "true")
  }
  assert.deepEqual(errors, [])
  console.log({ frames, boxes, cells, widths, errors })
} finally {
  await browser.close()
}
