// Measure the actual background separately from authored-palette telemetry.
// The transparent overlay affects only this extra background capture.
import { createHash } from "node:crypto"
import { mkdir, writeFile } from "node:fs/promises"
import { browserSession } from "./browser.mjs"
import { showcase } from "../dist/showcase/index.js"

const checkpoints = [10, 15, 30, 45, 50, 70, 75, 90, 100]
const themes = ["obsidian-cinema", "warm-monograph"]
const session = await browserSession(true)
const { page } = session
const report = []
const summary = { frames: 0, fragments: 0, samples: 0, minContrast: 21, low: 0, errors: 0 }
try {
  for (const [i, tape] of showcase.entries()) {
    for (const theme of themes) {
      await page.evaluate(async ({ tape, theme }) => load(tape, { theme }).then(() => null), {
        tape,
        theme,
      })
      const frames = []
      for (const percent of checkpoints) {
        await page.evaluate(
          async (t) => {
            p.seek(t)
            await document.fonts.ready
            await new Promise(requestAnimationFrame)
          },
          (tape.duration * percent) / 100,
        )
        const image = await page.screenshot({
          style: ".ly-layer{opacity:0!important}",
          animations: "disabled",
        })
        const frame = await page.evaluate(
          async (url) => {
            const img = new Image()
            img.src = url
            await img.decode()
            const { width, height } = img
            if (width !== 1920 || height !== 1080) throw Error("Expected a 2× background")
            const ctx = new OffscreenCanvas(width, height).getContext("2d", {
              willReadFrequently: true,
            })
            ctx.drawImage(img, 0, 0)
            const pixels = ctx.getImageData(0, 0, width, height).data
            const hex = (nums) => "#" + nums.map((n) => n.toString(16).padStart(2, "0")).join("")
            const walker = document.createTreeWalker(
              p.root.querySelector(".ly-layer"),
              NodeFilter.SHOW_TEXT,
            )
            let node,
              fragments = 0,
              samples = 0,
              minContrast = 21,
              worst
            const low = []
            // Walk visible HTML, not KaTeX's screen-reader copy of the same math.
            while ((node = walker.nextNode())) {
              const el = node.parentElement
              if (el.closest(".katex-mathml") || !node.textContent.trim()) continue
              const style = getComputedStyle(el)
              if (style.visibility === "hidden") continue
              const channels = style.color.match(/[\d.]+/g)?.map(Number)
              if (!channels || !/^rgba?\(/.test(style.color))
                throw Error("Unsupported " + style.color)
              const ink = hex(channels.slice(0, 3))
              let opacity = channels[3] ?? 1
              for (let cur = el; cur && cur !== p.root; cur = cur.parentElement)
                opacity *= Number(getComputedStyle(cur).opacity)
              if (!opacity) continue
              const range = document.createRange()
              range.selectNodeContents(node)
              for (const box of range.getClientRects()) {
                if (!box.width || !box.height) continue
                fragments++
                const n = Math.max(3, Math.ceil(box.width / 8))
                let score = 21,
                  bg,
                  point
                for (let j = 0; j < n; j++)
                  for (const dy of [0.3, 0.5, 0.7]) {
                    const x = Math.floor(2 * (box.left + ((j + 0.5) * box.width) / n)),
                      y = Math.floor(2 * (box.top + dy * box.height))
                    if (x < 0 || x >= width || y < 0 || y >= height)
                      throw Error("Text outside viewport " + node.textContent)
                    const k = 4 * (y * width + x)
                    const paper = hex([pixels[k], pixels[k + 1], pixels[k + 2]])
                    const ratio = L.contrast(L.hexMix(paper, ink, opacity), paper)
                    if (ratio < score) {
                      score = ratio
                      bg = paper
                      point = [x / 2, y / 2]
                    }
                    samples++
                  }
                const info = { value: node.textContent, ink, opacity, bg, point, ratio: score }
                if (score < 4.5) low.push(info)
                if (score < minContrast) {
                  minContrast = score
                  worst = info
                }
              }
            }
            if (!fragments) throw Error("Missing rendered text")
            return { fragments, samples, minContrast, worst, low }
          },
          "data:image/png;base64," + image.toString("base64"),
        )
        frames.push({
          percent,
          backgroundSHA256: createHash("sha256").update(image).digest("hex"),
          ...frame,
        })
        summary.frames++
        summary.fragments += frame.fragments
        summary.samples += frame.samples
        summary.minContrast = Math.min(summary.minContrast, frame.minContrast)
        summary.low += frame.low.length
        if (frame.low.length)
          console.error(i + 1, theme, percent, JSON.stringify(frame.low.slice(0, 5)))
      }
      report.push({ study: i + 1, theme, frames })
    }
    console.log(i + 1, tape.title, summary.minContrast)
  }
  summary.errors = session.errors.length
  console.log(JSON.stringify(summary))
  await mkdir("output/contrast", { recursive: true })
  await writeFile("output/contrast/report.json", JSON.stringify({ summary, report }, null, 2))
  if (summary.low || summary.errors || summary.frames !== 36 * 2 * 9) process.exitCode = 1
} finally {
  await session.close()
}
