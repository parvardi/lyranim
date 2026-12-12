import { browserSession } from "./browser.mjs"
import { showcase } from "../dist/showcase/index.js"
const session = await browserSession()
try {
  const { page } = session
  await page.evaluate(async (t) => window.load(t, { time: 9 }), showcase[12])
  const stats = await page.evaluate(async () => {
    const draw = [],
      frames = [],
      point = document.querySelector("[data-drag=A]"),
      viewport = p.root.querySelector(".ly-viewport")
    let start = performance.now()
    for (let i = 0; i < 125; i++) {
      await new Promise(requestAnimationFrame)
      const now = performance.now()
      if (i >= 5) frames.push(now - start)
      start = now
      p.state.points.A = [235 + 25 * Math.sin(i * 0.1), 150 + 12 * Math.cos(i * 0.1)]
      p.seek(9)
      if (i >= 5) draw.push(performance.now() - now)
    }
    const avg = (a) => a.reduce((s, x) => s + x) / a.length
    return { fps: 1000 / avg(frames), mean: avg(draw), p95: draw.sort((a, b) => a - b)[114] }
  })
  console.log("Triangle redraw", stats)
} finally {
  await session.close()
}
