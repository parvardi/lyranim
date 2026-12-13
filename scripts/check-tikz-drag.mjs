// Check the SVG actually painted by the standalone player. No external
// resources, geometry helpers from the package or scripted pointer events.
import assert from "node:assert/strict"
import { readFileSync, writeFileSync, mkdirSync } from "node:fs"
import { createHash } from "node:crypto"
import { chromium, firefox, webkit } from "playwright"

const engine = process.argv[2] ?? "chromium"
assert.ok(["chromium", "firefox", "webkit"].includes(engine))
const source = readFileSync("examples/diameter.tex", "utf8")
const bundle = readFileSync("dist/lyranim-embed.global.js", "utf8")
const sha = (s) => createHash("sha256").update(s).digest("hex")
const root = "output/v2/diameter/" + engine
mkdirSync(root, { recursive: true })
const browser = await { chromium, firefox, webkit }[engine].launch()
try {
  const page = await browser.newPage({
    viewport: { width: 960, height: 540 },
    deviceScaleFactor: 2,
  })
  const errors = []
  page.on("pageerror", (e) => errors.push(e.message))
  await page.context().setOffline(true)
  await page.setContent(
    '<!doctype html><style>body{margin:0}</style><lyranim-player mode="cinema" controls="false"></lyranim-player>',
  )
  await page.addScriptTag({ content: bundle })
  const shots = [],
    rows = []
  for (const theme of ["warm-monograph", "obsidian-cinema"]) {
    const at = await page.evaluate(
      async ({ theme, source }) => {
        const el = document.querySelector("lyranim-player")
        el.theme = theme
        el.tape = Lyranim.fromTikz(source)
        const p = (window.p = await el.ready)
        p.seek(p.tape.duration)
        await document.fonts.ready
        const box = p.root.querySelector('[data-drag="P"]').getBoundingClientRect()
        return [box.x + box.width / 2, box.y + box.height / 2]
      },
      { theme, source },
    )
    const shot = async (name) => {
      const png = await page.screenshot({
        clip: { x: 184, y: 14, width: 592, height: 512 },
        path: root + "/" + theme + "-" + name + ".png",
      })
      shots.push(png.toString("base64"))
    }
    await shot("before")
    await page.mouse.move(...at)
    await page.mouse.down()
    const positions = []
    for (let step = 1; step <= 128; step++) {
      const k = Math.min(step, 128 - step) / 64
      const x = at[0] + (564 - at[0]) * k,
        y = at[1] + (318 - at[1]) * k
      await page.mouse.move(x, y)
      const m = await page.evaluate(async () => {
        await new Promise(requestAnimationFrame)
        const { boxes, overlaps, clipped, broken, contrast, minContrast } = p.audit()
        const paths = [...p.root.querySelectorAll("path[data-item]:not([data-drag])")]
        const point = (path, end) => path.getPointAtLength(end ? path.getTotalLength() : 0)
        const guide = paths.find((d) => d.getAttribute("stroke-dasharray") !== "none")
        const line = paths.find((d) => d !== guide && d.getAttribute("d").split("L").length === 2)
        const a = point(line, false),
          b = point(line, true),
          h = point(guide, true),
          start = point(guide, false)
        const length = Math.hypot(b.x - a.x, b.y - a.y)
        const u = (b.x - a.x) / length,
          v = (b.y - a.y) / length
        const [x, y] = p.state.points.P
        return {
          x,
          y,
          boxes: boxes.length,
          minContrast,
          issues: [...overlaps, ...clipped, ...broken, ...contrast],
          startError: Math.hypot(start.x - x, start.y - y),
          distanceToLine: Math.abs((h.x - a.x) * v - (h.y - a.y) * u),
          tangentError: Math.abs((start.x - h.x) * u + (start.y - h.y) * v),
          side: (start.x - a.x) * v - (start.y - a.y) * u,
        }
      })
      assert.deepEqual(m.issues, [])
      assert.equal(m.boxes, 4)
      assert.ok(m.minContrast >= 4.5)
      assert.ok(Math.hypot(x - m.x, y - m.y) < 1.5)
      assert.ok(Math.max(m.startError, m.distanceToLine, m.tangentError) < 0.003, JSON.stringify(m))
      positions.push(m)
      if (step === 64) await shot("after")
    }
    await page.mouse.up()
    assert.ok(positions[0].side * positions[63].side < 0)
    assert.ok(positions[0].side * positions[127].side > 0)
    rows.push({ theme, positions })
  }
  assert.deepEqual(errors, [])
  const report = {
    engine,
    version: browser.version(),
    bundleSHA256: sha(bundle),
    sourceSHA256: sha(source),
    rows,
  }
  writeFileSync(root + "/report.json", JSON.stringify(report, null, 2) + "\n")
  const all = rows.flatMap((r) => r.positions)
  console.log({
    engine,
    positions: all.length,
    boxes: all.reduce((n, m) => n + m.boxes, 0),
    minContrast: Math.min(...all.map((m) => m.minContrast)),
    worstPixels: Math.max(...all.flatMap((m) => [m.startError, m.tangentError, m.distanceToLine])),
  })
  const sheet = await page.evaluate(async (shots) => {
    const canvas = document.createElement("canvas")
    canvas.width = 1092
    canvas.height = 946
    const ctx = canvas.getContext("2d")
    ctx.fillStyle = "#647285"
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.imageSmoothingQuality = "high"
    for (const [i, png] of shots.entries()) {
      const image = new Image()
      image.src = "data:image/png;base64," + png
      await image.decode()
      ctx.drawImage(image, 3 + 546 * (i % 2), 3 + 473 * Math.floor(i / 2), 540, 467)
    }
    return canvas.toDataURL().split(",")[1]
  }, shots)
  writeFileSync(root + "/contact.png", Buffer.from(sheet, "base64"))
} finally {
  await browser.close()
}
