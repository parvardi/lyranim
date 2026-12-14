import { mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { browserSession } from "./browser.mjs"

// Crop the illustration, preserving its metric. Wide proof boards are
// letterboxed on the actual theme paper so fractions stay undistorted.
export async function renderPosters(tapes, directory) {
  const folder = join(directory, "posters")
  await mkdir(folder, { recursive: true })
  const { page, errors, close } = await browserSession(true)
  try {
    for (const [i, tape] of tapes.entries()) {
      const id = i + 1
      const report = await page.evaluate(async (t) => {
        await load(t)
        return at(1)
      }, tape)
      if ([report.overlaps, report.clipped, report.broken, report.contrast].some((r) => r.length))
        throw Error("Invalid preview for " + tape.title + ": " + JSON.stringify(report))
      const png = await page.screenshot({ animations: "disabled" })
      const poster = await page.evaluate(
        async ({ id, data, theme }) => {
          const img = new Image()
          img.src = "data:image/png;base64," + data
          await img.decode()
          const canvas = document.createElement("canvas")
          canvas.width = 640
          canvas.height = 560
          const ctx = canvas.getContext("2d")
          ctx.fillStyle = L.themes[theme].paper
          ctx.fillRect(0, 0, 640, 560)
          ctx.imageSmoothingQuality = "high"
          const [x, w] = {
            14: [72, 508],
            24: [216, 528],
            28: [128, 704],
            29: [0, 960],
            33: [48, 864],
            34: [0, 960],
            35: [0, 484],
          }[id] ?? [0, 540]
          const scale = Math.min(616 / w, 536 / 468)
          const width = w * scale,
            height = 468 * scale
          ctx.drawImage(
            img,
            x * 2,
            144,
            w * 2,
            936,
            (640 - width) / 2,
            (560 - height) / 2,
            width,
            height,
          )
          return canvas.toDataURL("image/webp", 0.94).split(",")[1]
        },
        { id, data: png.toString("base64"), theme: tape.theme },
      )
      await writeFile(
        join(folder, String(id).padStart(2, "0") + ".webp"),
        Buffer.from(poster, "base64"),
      )
    }
    if (errors.length) throw Error(errors.join("\n"))
  } finally {
    await close()
  }
}
