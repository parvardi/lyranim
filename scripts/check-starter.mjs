// Execute only the checked-in Jupyter starter, with the candidate wheel
// and offline autoloader. Test the actual sandboxed MIME output.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { chromium, firefox, webkit } from "playwright"

const engine = process.argv[2] ?? "chromium"
assert.ok(["chromium", "firefox", "webkit"].includes(engine))
const root = mkdtempSync(join(tmpdir(), "lyranim-jupyter-"))
const url = (file) => pathToFileURL(join(root, file)).href
let browser
try {
  execFileSync(process.env.PYTHON ?? "python3", ["-I", "scripts/check-starter.py", root], {
    stdio: "inherit",
    timeout: 180000,
    env: {
      ...process.env,
      IPYTHONDIR: join(root, "ipython"),
      JUPYTER_CONFIG_DIR: join(root, "config"),
      JUPYTER_RUNTIME_DIR: join(root, "runtime"),
      JUPYTER_DATA_DIR: join(root, "data"),
    },
  })
  browser = await { chromium, firefox, webkit }[engine].launch()
  const page = await browser.newPage({ offline: engine !== "webkit" })
  const errors = []
  await page.route(/^https?:/i, (r) => r.abort())
  page.on("pageerror", (e) => errors.push(e.message))
  page.on("request", (r) => {
    if (!/^(file|about|data|blob):/.test(r.url())) errors.push(r.url().slice(0, 160))
  })
  let count = 0
  for (const name of ["factor", "manim", "theorem"]) {
    await page.goto(url(name + ".html"))
    assert.equal(page.frames().length, 2)
    const frame = page.frames()[1]
    await frame.locator("lyranim-player").waitFor()
    if (name === "theorem")
      assert.equal(
        await frame.evaluate(
          async () => (await document.querySelector("lyranim-player").ready).time,
        ),
        0,
      )
    for (const width of [320, 390, 768, 960, 1440]) {
      await page.setViewportSize({ width, height: 690 })
      for (const theme of ["warm-monograph", "obsidian-cinema"]) {
        const checks = await frame.evaluate(
          async ({ name, theme }) => {
            const p = await document.querySelector("lyranim-player").ready
            p.pause()
            p.setTheme(theme)
            await document.fonts.ready
            await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
            const rect = (sel) => p.root.querySelector(sel).getBoundingClientRect()
            const board = rect(".ly-frame"),
              controls = rect(".ly-controls")
            if (
              controls.bottom > innerHeight + 0.5 ||
              controls.right > innerWidth + 0.5 ||
              board.bottom > controls.top + 0.5 ||
              board.left < -0.5 ||
              board.top < -0.5 ||
              document.documentElement.scrollHeight > innerHeight ||
              document.documentElement.scrollWidth > innerWidth
            )
              throw Error(
                "Clipped notebook at " +
                  innerWidth +
                  " px " +
                  JSON.stringify({ name, board, controls }),
              )
            const times =
              name === "theorem"
                ? [0, 2.5, 2.88, 3.25, 3.65, 4.8, 6.5, 8.6, 10, 6.1, 0, 10]
                : [0, 0.25, 0.4, 0.75, 0.92, 1, 0.5, 0, 1].map((t) => p.tape.duration * t)
            for (const time of times) {
              p.seek(time)
              await document.fonts.ready
              const report = p.audit()
              for (const key of ["broken", "overlaps", "clipped", "contrast", "cvdContrast"])
                if (report[key].length)
                  throw Error(JSON.stringify({ name, time, theme, key, errors: report[key] }))
            }
            return times.length
          },
          { name, theme },
        )
        count += checks
      }
    }
  }
  await page.goto(url("poster.svg"))
  assert.equal(await page.locator("svg").first().getAttribute("data-time"), "10")
  assert.deepEqual(errors, [])
  assert.equal(count, 300)
  console.log(engine, count, "offline Jupyter frames and native poster checked")
} finally {
  await browser?.close()
  rmSync(root, { recursive: true, force: true })
}
