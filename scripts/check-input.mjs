// Exercise packaged HTML lessons using actual pointer and keyboard input at three widths.
import { chromium, firefox, webkit } from "playwright"
import { readFileSync, mkdirSync } from "node:fs"
import { createHash } from "node:crypto"
import { pathToFileURL } from "node:url"
import { join, resolve } from "node:path"
import assert from "node:assert/strict"

const engine = process.argv[2] ?? "chromium"
assert.ok(["chromium", "firefox", "webkit"].includes(engine))
const src = resolve(process.argv[3] ?? "output/v2/lessons")
const dir = resolve(process.argv[4] ?? "output/v2/inputs", engine)
mkdirSync(dir, { recursive: true })
const manifest = JSON.parse(readFileSync(join(src, "report.json"), "utf8"))
assert.equal(manifest.lessons.length, 36)
assert.deepEqual(manifest.errors, [])
assert.deepEqual(manifest.different, [])
const browser = await { chromium, firefox, webkit }[engine].launch()
const errors = []
let url
try {
  const page = await browser.newPage({ deviceScaleFactor: 2 })
  page.setDefaultTimeout(10000)
  page.on("pageerror", (err) => errors.push(err.message))
  page.on("request", (r) => {
    if (r.url() !== url && !/^(?:data|blob):/.test(r.url())) errors.push(r.url().slice(0, 100))
  })
  await page.context().route(/^https?:/i, (r) => r.abort())
  for (const width of [960, 390, 320]) {
    await page.setViewportSize({ width, height: 830 })
    const open = async (id, time = 4) => {
      const lesson = manifest.lessons[id - 1]
      assert.equal(+lesson.id, id)
      assert.match(lesson.stem, /^\d\d-[a-z0-9-]+$/)
      const path = join(src, lesson.stem + ".html")
      assert.equal(createHash("sha256").update(readFileSync(path)).digest("hex"), lesson.htmlSHA256)
      url = pathToFileURL(path).href
      await page.goto(url)
      const title = await page.evaluate(async (t) => {
        const p = (window.p = await document.querySelector("lyranim-player").ready)
        p.playbackRate = 0.25
        p.seek(t)
        await document.fonts.ready
        await new Promise(requestAnimationFrame)
        return p.tape.title
      }, time)
      assert.equal(title, lesson.title)
      await page.waitForFunction(
        () =>
          Math.abs(p.root.querySelector(".ly-frame").getBoundingClientRect().width - innerWidth) <
          1,
      )
    }
    const capture = async (key) => {
      const result = await page.evaluate(() => {
        const { boxes, clipped, overlaps, contrast, cvdContrast, broken } = p.audit()
        return {
          boxes: boxes.length,
          clipped,
          overlaps,
          contrast,
          cvdContrast,
          broken,
          overflow: document.documentElement.scrollWidth - innerWidth,
        }
      })
      console.log(width, key, JSON.stringify(result))
      await page.screenshot({ path: dir + "/" + key + "-" + width + ".png" })
      for (const k of ["clipped", "overlaps", "contrast", "cvdContrast", "broken"])
        assert.deepEqual(result[k], [])
      assert.equal(result.overflow, 0)
      assert.ok(result.boxes)
    }
    await open(2)
    const slider = page.locator('.ly-sliders input[aria-label="N"]')
    await slider.focus()
    await page.evaluate(() => p.play())
    await page.keyboard.press("End")
    await page.waitForFunction(() => p.state.params.N > 24)
    await page.keyboard.press("Home")
    await page.waitForFunction(() => p.state.params.N === 3)
    assert.equal(await page.evaluate(() => p.playing), true)
    await page.evaluate(() => p.pause())
    await capture("rectangles")
    await page.locator(".ly-sliders button").click()
    assert.equal(await page.evaluate(() => Object.hasOwn(p.state.params, "N")), false)
    for (const [id, handle, dx, dy] of [
      [13, "A", 12, 26],
      [31, "seed", 20, -23],
    ]) {
      await open(id)
      const point = page.locator('[data-drag="' + handle + '"]')
      assert.equal(await point.count(), 1)
      const box = await point.boundingBox()
      const cx = box.x + box.width / 2,
        cy = box.y + box.height / 2,
        s = width / 960
      const goal = [cx + dx * s, cy + dy * s]
      await page.mouse.move(cx, cy)
      await page.evaluate(() => p.play())
      await page.evaluate(() => {
        window.goal = undefined
        window.addEventListener(
          "pointermove",
          (e) => {
            window.goal = [e.clientX, e.clientY]
          },
          true,
        )
      })
      await page.mouse.down()
      await page.mouse.move(cx - (dx * s) / 2, cy + (dy * s) / 2, { steps: 3 })
      await page.mouse.move(...goal, { steps: 4 })
      await page.mouse.up()
      // Drivers can quantize coordinates to whole CSS pixels. Separate that
      // input rounding from the distance to the observed spring target.
      const pointer = await page.evaluate(() => window.goal)
      assert.ok(pointer && pointer.every((v, i) => Math.abs(v - goal[i]) < 1))
      await page.waitForFunction((id) => {
        const q = p.state.points[id]
        const frame = p.root.querySelector(".ly-frame").getBoundingClientRect()
        return (
          q &&
          Math.abs((q[0] * frame.width) / 960 + frame.x - window.goal[0]) < 1e-5 &&
          Math.abs((q[1] * frame.height) / 540 + frame.y - window.goal[1]) < 1e-5
        )
      }, handle)
      assert.equal(await page.evaluate(() => p.playing), true)
      await page.evaluate(() => p.pause())
      await capture(handle)
    }
    await open(22)
    const s = width / 960
    const curve = page.locator(".ly-frame > svg:first-child > path").nth(5)
    const before = await curve.getAttribute("d")
    await page.mouse.move(245 * s, 270 * s)
    await page.mouse.down()
    await page.mouse.move(300 * s, 295 * s, { steps: 6 })
    await page.mouse.up()
    assert.notEqual(await curve.getAttribute("d"), before)
    assert.equal(await page.evaluate(() => p.state.orbit.some((x) => x !== 0)), true)
    await capture("orbit")
    await open(34, 8.1)
    const reasons = page.locator("[data-reason]")
    const n = await reasons.count()
    assert.equal(n, 5)
    for (let j = 0; j < n; j++) {
      const action = reasons.nth(j)
      const name = await action.getAttribute("aria-label")
      if (j === 0) await action.click()
      else await action.press(j % 2 ? "Enter" : "Space")
      const dialog = page.locator("dialog[open]")
      await dialog.waitFor()
      const title = await dialog.locator("h3").textContent()
      assert.ok(title && name?.endsWith(title))
      assert.equal(await dialog.getAttribute("aria-label"), title)
      assert.equal(await page.evaluate(() => p.playing), false)
      const rect = await dialog.boundingBox()
      assert.ok(rect.x >= -0.01 && rect.x + rect.width <= width + 0.01)
      if (!j) await page.screenshot({ path: dir + "/reason-" + width + ".png" })
      await page.keyboard.press("Escape")
      await dialog.waitFor({ state: "detached" })
    }
    console.log(width, n, "proof explanations")
    await capture("proof")
    assert.deepEqual(errors, [])
  }
  console.log("Passed in", engine, browser.version())
} finally {
  await browser.close()
}
