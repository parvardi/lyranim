import { readFile, writeFile } from "node:fs/promises"
import { showcase } from "../dist/showcase/index.js"
import { browserSession } from "./browser.mjs"
const session = await browserSession()
try {
  const { page } = session
  await page.evaluate((n) => {
    window.sprite = document.createElement("canvas")
    sprite.width = 204
    sprite.height = 186 * n
  }, showcase.length)
  for (let i = 0; i < showcase.length; i++) {
    const bytes = await readFile("gallery/renders/" + String(i + 1).padStart(2, "0") + "/100.png")
    await page.evaluate(
      async ([url, i]) => {
        const img = new Image()
        img.src = url
        await img.decode()
        const ctx = sprite.getContext("2d")
        ctx.imageSmoothingQuality = "high"
        ctx.imageSmoothingEnabled = true
        ctx.drawImage(
          img,
          [23, 27, 28, 32].includes(i) ? 480 : 48,
          156,
          1000,
          912,
          0,
          i * 186,
          204,
          186,
        )
      },
      ["data:image/png;base64," + bytes.toString("base64"), i],
    )
  }
  const url = await page.evaluate(() => sprite.toDataURL("image/webp", 0.92))
  await writeFile("gallery/public/previews.webp", Buffer.from(url.split(",")[1], "base64"))
} finally {
  await session.close()
}
