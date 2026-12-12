import { browserSession } from "./browser.mjs"
import { showcase } from "../dist/showcase/index.js"
import { scene, tex, TransformMatchingTex } from "../dist/index.js"

const morph = scene("Automatic denominator", function* () {
  yield TransformMatchingTex(
    tex(String.raw`\frac{a+b}{c}=d`, [480, 270], { size: 70 }),
    String.raw`a+b=c\cdot d`,
    { duration: 4, trail: true },
  )
})
for (const unlocked of [false, true]) {
  const session = await browserSession(false, { unlocked })
  try {
    for (const [name, t] of [
      ["triangle", showcase[12]],
      ["drag", showcase[12]],
      ["slider", showcase[1]],
      ["fraction", morph],
    ]) {
      const { page } = session
      const live = name === "slider" || name === "drag"
      await page.setViewportSize({ width: 960, height: live ? 720 : 540 })
      await page.evaluate(
        async ([t, live]) => window.load(t, { time: live ? 4 : t.duration * 0.9, controls: live }),
        [t, live],
      )
      if (name === "drag") {
        await page.mouse.move(235, 134)
        await page.mouse.down()
      }
      if (live) await page.evaluate(() => p.play())
      const stats = await page.evaluate(async (name) => {
        const draw = [],
          frames = []
        const slider = document.querySelector(".ly-sliders input"),
          viewport = document.querySelector(".ly-viewport")
        let start = performance.now()
        for (let i = 0; i < 260; i++) {
          await new Promise(requestAnimationFrame)
          const now = performance.now()
          if (i >= 20) frames.push(now - start)
          start = now
          if (name === "triangle") {
            p.state.points.A = [235 + 25 * Math.sin(i * 0.1), 150 + 12 * Math.cos(i * 0.1)]
            p.seek(9)
          } else if (name === "drag") {
            viewport.dispatchEvent(
              new PointerEvent("pointermove", {
                clientX: 235 + 25 * Math.sin(i * 0.1),
                clientY: 150 + 12 * Math.cos(i * 0.1),
                pointerId: 1,
              }),
            )
          } else if (name === "slider") {
            const { min, max } = p.tape.sliders[0]
            slider.value = String(min + (max - min) * (0.5 + 0.5 * Math.cos(0.12 * i)))
            slider.dispatchEvent(new Event("input"))
          } else p.seek(0.1 + 3.8 * (0.5 + 0.5 * Math.sin(i * 0.035)))
          if (i >= 20) draw.push(performance.now() - now)
        }
        if (
          (name === "drag" && !p.state.points.A) ||
          (name === "slider" && !Object.hasOwn(p.state.params, "N"))
        )
          throw Error("Interaction did not reach the player")
        p.pause()
        const avg = (a) => a.reduce((s, x) => s + x) / a.length
        const p95 = (a) => a.sort((a, b) => a - b)[Math.ceil(a.length * 0.95) - 1]
        return {
          samples: frames.length,
          fps: 1000 / avg(frames),
          p95FrameMs: p95(frames),
          meanHandlerMs: avg(draw),
          p95HandlerMs: p95(draw),
        }
      }, name)
      if (name === "drag") await page.mouse.up()
      console.log(JSON.stringify({ mode: unlocked ? "uncapped" : "default", name, ...stats }))
      if (unlocked && (stats.fps < 60 || stats.p95FrameMs >= 8 || stats.p95HandlerMs >= 8))
        process.exitCode = 1
    }
    if (session.errors.length) throw Error(session.errors.join("\n"))
  } finally {
    await session.close()
  }
}
