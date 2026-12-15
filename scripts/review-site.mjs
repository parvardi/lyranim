import { chromium } from "playwright"
import { mkdir, writeFile } from "node:fs/promises"
import { createHash } from "node:crypto"
import { resolve } from "node:path"
import { siteServer, observeErrors } from "./site-server.mjs"

const pass = process.argv[2] ?? "current"
if (!/^[\w-]+$/.test(pass)) throw Error("Expected a review name")
const folder = "output/v2.1/visual/" + pass
await mkdir(folder, { recursive: true })
const results = [],
  switches = [],
  errors = []
const server = process.env.LYRANIM_SITE
  ? { url: process.env.LYRANIM_SITE, close() {} }
  : await siteServer()
const browser = await chromium.launch()
try {
  for (const [width, height] of [
    [1440, 980],
    [768, 1024],
    [375, 812],
  ]) {
    const page = await browser.newPage({
      viewport: { width, height },
      deviceScaleFactor: 1,
      reducedMotion: "reduce",
    })
    observeErrors(page, errors, server.url)
    page.setDefaultTimeout(12000)
    async function switchTheme() {
      // Check in the click task. Waiting for fonts and screenshots can hide
      // a caption that has changed color before its background catches up.
      const sample = await page.evaluate(async () => {
        document.querySelector("#theme").click()
        const report = await axe.run(document.querySelector("#collection"), {
          runOnly: ["color-contrast"],
        })
        return {
          theme: document.documentElement.dataset.theme,
          passed: report.passes.flatMap((r) => r.nodes).length,
          failures: report.violations.flatMap((r) =>
            r.nodes.map((n) => [n.target, n.failureSummary]),
          ),
        }
      })
      switches.push({ width, ...sample })
      if (sample.failures.length || sample.passed !== 72)
        errors.push("Theme switch at " + width + " px: " + JSON.stringify(sample).slice(0, 360))
    }
    async function capture(name, fullPage = false) {
      await page.evaluate(async () => {
        await document.fonts.ready
        await Promise.all(
          [...document.images]
            .filter((img) => img.getBoundingClientRect().top < innerHeight)
            .map((img) => img.decode()),
        )
        await new Promise(requestAnimationFrame)
      })
      const clip = ["studio", "paper", "typescript"].includes(name)
        ? {
            x: 0,
            y: 0,
            width,
            height: Math.ceil(await page.locator("#showcase").evaluate((el) => el.offsetTop)),
          }
        : undefined
      const png = await page.screenshot({
        path: folder + "/" + name + "-" + width + ".png",
        fullPage: fullPage || !!clip,
        clip,
        animations: "disabled",
      })
      const metrics = await page.evaluate(async () => {
        const issues = [],
          overlaps = [],
          clipped = [],
          math = []
        const tooWide = document.documentElement.scrollWidth > innerWidth
        const roots = [
          document,
          ...Array.from(document.querySelectorAll("lyranim-player"), (el) => el.shadowRoot).filter(
            Boolean,
          ),
        ]
        const shown = (el) =>
          el.getClientRects().length && getComputedStyle(el).visibility !== "hidden"
        const label = (el) =>
          el.id || el.getAttribute("aria-label") || el.innerText?.trim().slice(0, 45) || el.tagName
        const boxes = (el) => el.getBoundingClientRect()
        const outside = (a, b) =>
          a.left < b.left - 1 ||
          a.right > b.right + 1 ||
          a.top < b.top - 1 ||
          a.bottom > b.bottom + 1
        for (const root of roots) {
          const controls = [
            ...root.querySelectorAll(
              "button,select,input:not([type=hidden]),a:not(.skip),summary,output:not([hidden]),h1,h2,h3,.preview-label,#fps,#position",
            ),
          ].filter(shown)
          for (const [i, a] of controls.entries()) {
            const box = boxes(a)
            if (
              box.left < -1 ||
              box.right > innerWidth + 1 ||
              (a.scrollWidth > a.clientWidth + 2 && !a.matches("select,input") && a.clientWidth > 0)
            )
              clipped.push(label(a))
            for (const b of controls.slice(0, i)) {
              if (a.contains(b) || b.contains(a) || a.closest("dialog") !== b.closest("dialog"))
                continue
              const q = boxes(b)
              if (
                Math.min(box.right, q.right) - Math.max(box.left, q.left) > 1 &&
                Math.min(box.bottom, q.bottom) - Math.max(box.top, q.top) > 1
              )
                overlaps.push([label(a), label(b)])
            }
          }
          for (const f of root.querySelectorAll(".ly-frame")) {
            if (!shown(f)) continue
            if (f.closest(".sheet-view")) {
              const view = boxes(f.closest(".sheet-view"))
              if (
                f.offsetWidth !== 960 ||
                boxes(f).left < view.left - 1 ||
                boxes(f).right > view.right + 1
              )
                clipped.push("Classroom · " + f.dataset.block)
            }
            for (const node of f.querySelectorAll(".ly-type,.katex-html")) {
              if (shown(node) && outside(boxes(node), boxes(f)))
                clipped.push("Math: " + label(node))
            }
          }
          for (const broken of root.querySelectorAll("[data-broken]"))
            issues.push(broken.dataset.broken)
          if (root.host?.player) {
            const {
              overlaps,
              clipped,
              contrast,
              broken,
              minContrast,
              cvdContrast,
              minCvdContrast,
            } = root.host.player.audit()
            math.push({
              overlaps,
              clipped,
              contrast,
              broken,
              minContrast,
              cvdContrast,
              minCvdContrast,
            })
          }
        }
        const badge = document.querySelector("#issues")
        if (badge && !badge.textContent.includes("0 collisions"))
          issues.push(badge.textContent + " " + badge.title)
        if (document.querySelector("[data-lyranim-error]")) issues.push("Fence failed")
        return { tooWide, overlaps, clipped, issues, math }
      })
      await page.addScriptTag({ path: resolve("node_modules/axe-core/axe.min.js") })
      const contrast = await page.evaluate(async () => {
        const report = await axe.run({ runOnly: ["color-contrast"] })
        const failures = report.violations.flatMap((r) =>
          r.nodes.map((n) => [n.target, n.failureSummary]),
        )
        // axe cannot resolve some highlighted text behind a transparent textarea
        // or transformed KaTeX spans. Independently measure actual computed
        // foregrounds and the nearest opaque backing, crossing shadow roots.
        const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true })
        const cache = new Map()
        function rgba(str) {
          if (!cache.has(str)) {
            ctx.clearRect(0, 0, 1, 1)
            ctx.fillStyle = str
            ctx.fillRect(0, 0, 1, 1)
            cache.set(
              str,
              Array.from(ctx.getImageData(0, 0, 1, 1).data, (x) => x / 255),
            )
          }
          return cache.get(str)
        }
        const over = (a, b) => b.slice(0, 3).map((x, i) => (1 - a[3]) * x + a[3] * a[i])
        function background(el) {
          if (!el) return [1, 1, 1]
          const fg = rgba(getComputedStyle(el).backgroundColor)
          if (fg[3] === 1) return fg.slice(0, 3)
          return over(fg, background(el.parentElement ?? el.getRootNode().host))
        }
        function luminance(rgb) {
          const [r, g, b] = rgb.map((f) =>
            f <= 0.04045 ? f / 12.92 : ((f + 0.055) / 1.055) ** 2.4,
          )
          return 0.2126 * r + 0.7152 * g + 0.0722 * b
        }
        let minimum = 21,
          count = 0
        for (const root of [
          document,
          ...Array.from(document.querySelectorAll("lyranim-player"), (el) => el.shadowRoot).filter(
            Boolean,
          ),
        ]) {
          for (const el of root.querySelectorAll("*")) {
            if (
              !el.getClientRects().length ||
              ![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())
            )
              continue
            const cs = getComputedStyle(el)
            if (cs.visibility === "hidden" || el.matches("style,script,textarea")) continue
            const bg = background(el),
              fg = rgba(cs.color)
            const a = luminance(bg),
              b = luminance(over(fg, bg))
            const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
            count++
            minimum = Math.min(minimum, ratio)
            const large = parseFloat(cs.fontSize) >= (+cs.fontWeight >= 700 ? 18.667 : 24)
            if (ratio < (large ? 3 : 4.5)) failures.push([el.outerHTML.slice(0, 130), ratio])
          }
        }
        return {
          passed: report.passes.flatMap((r) => r.nodes).length,
          manual: report.incomplete.flatMap((r) => r.nodes.map((n) => n.target)),
          computed: { count, minimum },
          failures,
        }
      })
      const row = {
        width,
        name,
        sha256: createHash("sha256").update(png).digest("hex"),
        ...metrics,
        contrast,
      }
      results.push(row)
      console.log(
        name,
        width,
        "overlaps",
        metrics.overlaps.length,
        "clipped",
        metrics.clipped.length,
        "contrast",
        contrast.failures.length,
        "other",
        metrics.issues,
      )
    }
    await page.goto(server.url)
    await page.waitForSelector("#preview [data-latex]")
    await page.waitForSelector(".tile")
    await page.waitForFunction(
      () =>
        !!document.querySelector("#issues").textContent &&
        /^\d/.test(document.querySelector("#fps").textContent),
    )
    await capture("studio", width !== 1440)
    await page.locator("#showcase").evaluate((el) => el.scrollIntoView())
    await capture("showcase")
    await page.evaluate(() => window.scrollTo(0, 0))
    await switchTheme()
    await capture("paper", width !== 1440)
    await page.click("#export")
    await capture("export")
    await page.keyboard.press("Escape")
    await switchTheme()
    await page.click("[data-lang=dsl]")
    await page.click("#choose")
    await capture("chooser")
    await page.keyboard.press("Escape")
    await page.locator('.tile[data-study="13"]').click()
    await page.waitForSelector('[data-block="plate-13"]')
    await page.click("#classroom")
    await page.waitForSelector(".ly-classroom .ly-viewport")
    await page.waitForFunction(
      () => Math.abs(document.querySelector(".ly-viewport").scrollTop - 13 * 540) < 1,
    )
    await page.locator(".ly-viewport").hover()
    await page.mouse.wheel(0, -525)
    await page.waitForSelector(".ly-live:visible")
    await page.locator("#stage").evaluate((el) => el.scrollIntoView({ block: "start" }))
    await page.waitForTimeout(700)
    await capture("classroom")
    await page.click(".ly-live")
    await page.waitForFunction(
      () => Math.abs(document.querySelector(".ly-viewport").scrollTop - 13 * 540) < 1,
    )
    if (width < 960) {
      await page.click(".paper-size")
      await page.waitForFunction(
        () => document.querySelector(".ly-frame").getBoundingClientRect().width === 960,
      )
      await page.click(".paper-size")
      await page.waitForFunction(
        () => document.querySelector(".ly-frame").getBoundingClientRect().width < 960,
      )
    }
    await page.click("#cinema")
    await page.waitForSelector(".ly-cinema")
    await page.click("#choose")
    await page.click("#example")
    await page.click("#run")
    await page.waitForFunction(
      () =>
        document.querySelector("#status").textContent.startsWith("Preview updated") ||
        document.querySelector("#status").classList.contains("problem"),
    )
    await page
      .waitForFunction(
        () => document.querySelector("#preview .ly-type")?.dataset.latex?.includes("xy"),
        null,
        { timeout: 5000 },
      )
      .catch(() => errors.push("TS preview: " + width))
    await capture("typescript", width !== 1440)
    await page.goto(server.url + "embed.html")
    await page.waitForSelector("#transcript button")
    await capture("embed", true)
    await page.goto(server.url + "manuscript/")
    await page.waitForFunction(
      () => [...document.querySelectorAll("lyranim-player")].filter((el) => el.player).length === 4,
    )
    await page.evaluate(() =>
      Promise.all([...document.querySelectorAll("lyranim-player")].map((el) => el.ready)),
    )
    await capture("manuscript", true)
    await page.close()
  }
} finally {
  await browser.close()
  server.close()
  await writeFile(folder + "/audit.json", JSON.stringify({ results, switches, errors }, null, 2))
  if (errors.length) console.error(errors.slice(0, 12))
}
const failures = results.filter(
  (r) =>
    r.tooWide ||
    r.issues.length ||
    r.overlaps.length ||
    r.clipped.length ||
    r.contrast.failures.length ||
    r.math.some(
      (a) =>
        a.overlaps.length ||
        a.clipped.length ||
        a.contrast.length ||
        a.cvdContrast.length ||
        a.broken.length,
    ),
)
if (failures.length || errors.length || results.length !== 27) process.exitCode = 1
