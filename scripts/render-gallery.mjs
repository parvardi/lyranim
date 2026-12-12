import { mkdir, writeFile } from "node:fs/promises"
import { gzipSync } from "node:zlib"
import { showcase } from "../dist/showcase/index.js"
import { browserSession } from "./browser.mjs"
const root = "gallery/renders",
  checkpoints = [0.15, 0.45, 0.75, 1]
await mkdir(root, { recursive: true })
const session = await browserSession(true)
const { page } = session
const reports = []
try {
  for (const [i, tape] of showcase.entries()) {
    const id = String(i + 1).padStart(2, "0")
    const dir = root + "/" + id
    await mkdir(dir, { recursive: true })
    await writeFile(dir + "/tape.json", JSON.stringify(tape))
    await page.evaluate(async (t) => {
      await load(t)
      window.sheet = document.createElement("canvas")
      sheet.width = 1920
      sheet.height = 1080
    }, tape)
    const frames = []
    for (const [j, at] of checkpoints.entries()) {
      const report = await page.evaluate(async (k) => window.at(k), at)
      const image = await page.screenshot({
        path: dir + "/" + Math.round(at * 100) + ".png",
        animations: "disabled",
      })
      await page.evaluate(
        async ([url, j]) => {
          const img = new Image()
          img.src = url
          await img.decode()
          const ctx = sheet.getContext("2d")
          ctx.imageSmoothingQuality = "high"
          ctx.drawImage(img, (j % 2) * 960, Math.floor(j / 2) * 540, 960, 540)
        },
        ["data:image/png;base64," + image.toString("base64"), j],
      )
      frames.push({ at, ...report })
    }
    const png = await page.evaluate(() => sheet.toDataURL("image/png").split(",")[1])
    await writeFile(dir + "/contact.png", Buffer.from(png, "base64"))
    const bytes = gzipSync(JSON.stringify(tape)).length
    const errors = frames.flatMap((f) => [...f.overlaps, ...f.clipped, ...f.broken, ...f.contrast])
    reports.push({ id, title: tape.title, bytes, frames })
    console.log(
      id,
      tape.title,
      bytes,
      errors.length ? "issues: " + errors.slice(0, 4).join(", ") : "✓",
    )
  }
  await writeFile(root + "/telemetry.json", JSON.stringify(reports, null, 2))
  if (session.errors.length) throw Error(session.errors.join("\n"))
} finally {
  await session.close()
}
