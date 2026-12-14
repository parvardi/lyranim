// Full, decoded poster grids plus the mounted player, formula and control
// rectangles for 36 studies × two themes × two modes × four display widths.
import { chromium } from "playwright"
import { siteServer, observeErrors } from "./site-server.mjs"
import { mkdir, writeFile } from "node:fs/promises"
import assert from "node:assert/strict"
const dir = "output/v2.1/" + (process.env.LYRANIM_SITE ? "responsive-live" : "responsive") + "/"
await mkdir(dir, { recursive: true })
const browser = await chromium.launch()
const server = process.env.LYRANIM_SITE
  ? { url: process.env.LYRANIM_SITE, close() {} }
  : await siteServer()
const errors = [],
  issues = [],
  divider = [],
  log = []
try {
  for (const width of [375, 768, 1440, 320]) {
    const page = await browser.newPage({
      viewport: { width, height: width < 500 ? 812 : width === 768 ? 1024 : 980 },
      reducedMotion: "reduce",
    })
    observeErrors(page, errors, server.url)
    await page.goto(server.url)
    await page.waitForSelector(".tile")
    await page.waitForFunction(
      () =>
        document.querySelector("#issues").textContent === "0 collisions" &&
        /^\d/.test(document.querySelector("#fps").textContent),
    )
    await page.evaluate(async () => {
      const images = [...document.images]
      for (const image of images) image.loading = "eager"
      await Promise.all(images.map((img) => img.decode()))
    })
    await page.screenshot({ path: dir + "gallery-" + width + ".png", fullPage: true })
    for (const mode of ["cinema", "classroom"]) {
      if (mode === "classroom") {
        await page.click("#classroom")
        await page.waitForSelector(".ly-classroom .ly-viewport")
      }
      for (const theme of ["obsidian-cinema", "warm-monograph"]) {
        if ((await page.getAttribute("html", "data-theme")) !== theme) await page.click("#theme")
        const results = await page.evaluate(async () => {
          const frames = [],
            q = (s) => document.querySelector(s),
            all = (s) => [...document.querySelectorAll(s)]
          for (const button of all(".tile")) {
            const ready = new Promise((resolve, reject) => {
              const timeout = setTimeout(() => reject(Error(q("#status").textContent)), 5000)
              document.addEventListener(
                "lyranim-preview",
                (event) => {
                  clearTimeout(timeout)
                  resolve(event.detail.ms)
                },
                { once: true },
              )
            })
            button.click()
            const ms = await ready
            await new Promise(requestAnimationFrame)
            await new Promise(requestAnimationFrame)
            const issues = []
            const nodes = all(
              '.scene-bar button,#workspace button,#workspace output,#workspace input,#workspace select,#workspace [role="status"],#position,#fps,#hint,#reset',
            ).filter(
              (el) => el.getClientRects().length && getComputedStyle(el).visibility !== "hidden",
            )
            const box = (el) => el.getBoundingClientRect()
            const name = (el) => el.id || el.innerText || el.className
            if (document.documentElement.scrollWidth > innerWidth) issues.push("page too wide")
            for (const [i, a] of nodes.entries()) {
              const r = box(a)
              if (
                r.left < -1 ||
                r.right > innerWidth + 1 ||
                (!a.matches("input,select") && a.scrollWidth > a.clientWidth + 2)
              )
                issues.push("overflow " + name(a))
              for (const b of nodes.slice(0, i)) {
                if (a.contains(b) || b.contains(a)) continue
                const s = box(b)
                if (
                  Math.min(r.right, s.right) - Math.max(r.left, s.left) > 1 &&
                  Math.min(r.bottom, s.bottom) - Math.max(r.top, s.top) > 1
                )
                  issues.push(name(a) + " and " + name(b))
              }
            }
            const id = Number(button.dataset.study)
            const el = q('[data-block="plate-' + String(id).padStart(2, "0") + '"]')
            if (!el) issues.push("scene absent")
            else {
              const frame = box(el),
                host = box(q("#preview"))
              if (frame.left < host.left - 1 || frame.right > host.right + 1)
                issues.push("frame clipped")
              for (const x of el.querySelectorAll(".ly-type,.katex-html")) {
                if (!x.getClientRects().length) continue
                const r = box(x)
                if (
                  r.left < frame.left - 1 ||
                  r.right > frame.right + 1 ||
                  r.top < frame.top - 1 ||
                  r.bottom > frame.bottom + 1
                )
                  issues.push("math clipped " + name(x).slice(0, 20))
              }
            }
            frames.push({ id, title: q("#title").textContent, ms, issues })
          }
          return frames
        })
        assert.equal(results.length, 36)
        const problems = results.filter((a) => a.issues.length)
        console.log(
          width,
          mode,
          theme,
          results.length,
          "issues",
          problems.length,
          JSON.stringify(problems.slice(0, 2)),
        )
        issues.push(...problems.map((x) => ({ width, mode, theme, ...x })))
        log.push({ width, mode, theme, results })
      }
    }
    await page.close()
  }
  // Exercise the two limits of the source pane as well as its default.
  // Include both sides of the toolbar breakpoints and the stacked layout.
  const page = await browser.newPage({ reducedMotion: "reduce" })
  observeErrors(page, errors, server.url)
  await page.goto(server.url)
  await page.waitForFunction(() => /^\d/.test(document.querySelector("#fps").textContent))
  await page.click('[data-lang="ts"]')
  await page.click("#run")
  await page.waitForFunction(() =>
    document.querySelector("#status").textContent.includes("updated"),
  )
  const widths = [
    320, 340, 360, 364, 365, 375, 390, 418, 480, 520, 660, 695, 696, 710, 760, 768, 815, 920, 950,
    951, 980, 1000, 1060, 1099, 1140, 1141, 1150, 1180, 1200, 1250, 1300, 1360, 1440, 1590, 1680,
    1920,
  ]
  for (const width of widths) {
    await page.setViewportSize({ width, height: 890 })
    const results = await page.evaluate(async () => {
      const checks = []
      const split = document.querySelector("#split")
      const value = () => Number(split.getAttribute("aria-valuenow"))
      const name = (node) => node.id || node.textContent.trim() || node.className
      for (const percent of [27, 37, 60]) {
        for (let i = 0; value() !== percent && i < 20; i++) {
          const key = value() > percent ? "ArrowLeft" : "ArrowRight"
          split.dispatchEvent(new KeyboardEvent("keydown", { key }))
        }
        if (value() !== percent) throw Error("Divider stuck at " + value())
        await new Promise(requestAnimationFrame)
        const issues = []
        const bars =
          ".source .pane-head,#stage .pane-head,.source-foot,.scene-bar,.mast .wrap,#transport"
        for (const bar of document.querySelectorAll(bars)) {
          const bounds = bar.getBoundingClientRect()
          const controls =
            'button,a,output,input:not([type="hidden"]),select,.preview-label,#fps,#issues,#position'
          const nodes = [...bar.querySelectorAll(controls)].filter(
            (el) => el.getClientRects().length,
          )
          for (const [i, node] of nodes.entries()) {
            const r = node.getBoundingClientRect()
            if (
              r.right > bounds.right + 1 ||
              r.left < bounds.left - 1 ||
              r.top < bounds.top - 1 ||
              r.bottom > bounds.bottom + 1 ||
              (!node.matches("select,input") && node.scrollWidth > node.clientWidth + 2)
            )
              issues.push("overflow " + name(node))
            for (const other of nodes.slice(0, i)) {
              if (node.contains(other) || other.contains(node)) continue
              const s = other.getBoundingClientRect()
              if (
                Math.min(r.right, s.right) - Math.max(r.left, s.left) > 1 &&
                Math.min(r.bottom, s.bottom) - Math.max(r.top, s.top) > 1
              )
                issues.push(name(node) + " and " + name(other))
            }
          }
        }
        if (document.documentElement.scrollWidth > innerWidth) issues.push("page too wide")
        checks.push({ width: innerWidth, percent, issues })
      }
      return checks
    })
    divider.push(...results)
    issues.push(...results.filter((x) => x.issues.length))
  }
  console.log("Divider checks", divider.length, "issues", issues.length, issues.slice(0, 5))
  assert.equal(divider.length, 108)
  await page.close()
} finally {
  await browser.close()
  server.close()
  await writeFile(dir + "report.json", JSON.stringify({ log, divider, issues, errors }, null, 2))
}
assert.equal(issues.length, 0)
assert.deepEqual(errors, [])
