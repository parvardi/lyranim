import { spawn, spawnSync } from "node:child_process"
import { mkdtemp, writeFile, rename, rm } from "node:fs/promises"
import { dirname, join, resolve, extname } from "node:path"
import { browserSession } from "./browser.mjs"
import { themes } from "../dist/index.js"

function encoder(exe, format, fps, sink) {
  const args = [
    "-hide_banner",
    "-loglevel",
    "error",
    "-nostdin",
    "-f",
    "image2pipe",
    "-framerate",
    String(fps),
    "-vcodec",
    "png",
    "-i",
    "pipe:0",
    "-an",
    "-vf",
    // The PNGs contain sRGB samples. Change the matrix and range, keep
    // their transfer function and mark the actual frames given to the encoder.
    "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p," +
      "setparams=range=limited:color_primaries=bt709:color_trc=iec61966-2-1:colorspace=bt709",
  ]
  if (format === "mp4")
    args.push(
      "-c:v",
      "libx264",
      "-preset",
      "medium",
      "-b:v",
      "20M",
      "-maxrate",
      "36M",
      "-bufsize",
      "40M",
      "-movflags",
      "+faststart",
    )
  else
    args.push(
      "-c:v",
      "libvpx-vp9",
      "-b:v",
      "16M",
      "-row-mt",
      "1",
      "-deadline",
      "good",
      "-cpu-used",
      "3",
      "-threads",
      "6",
    )
  const child = spawn(exe, [...args, sink], { stdio: ["pipe", "ignore", "pipe"] })
  let errors = ""
  child.stderr.on("data", (d) => {
    errors = (errors + d).slice(-4096)
  })
  child.stdin.on("error", (e) => {
    errors += " " + e.message
  })
  const closed = new Promise((resolve) => {
    child.on("error", (e) => {
      errors += " " + e.message
    })
    child.on("close", (code) => resolve(code))
  })
  return {
    async send(buffer) {
      await new Promise((resolve, reject) =>
        child.stdin.write(buffer, (e) => (e ? reject(e) : resolve())),
      )
    },
    async finish() {
      child.stdin.end()
      if ((await closed) !== 0) throw Error("FFmpeg failed. " + errors)
    },
    async cancel() {
      if (child.exitCode === null) child.kill()
      await closed
    },
  }
}
export async function renderVideo(
  tape,
  output,
  {
    theme = tape.theme ?? "obsidian-cinema",
    fps = 60,
    from = 0,
    to = tape.duration,
    png = false,
  } = {},
) {
  if (!output || !/\.(mp4|webm)$/i.test(output)) throw Error("Expected -o film.mp4 or film.webm")
  const format = extname(output).slice(1).toLowerCase()
  if (!Object.hasOwn(themes, theme)) throw RangeError("Unknown theme")
  if (
    !Number.isInteger(fps) ||
    fps < 1 ||
    fps > 240 ||
    !(0 <= from && from < to && to <= tape.duration)
  )
    throw RangeError("Invalid video interval or rate")
  const frames = Math.max(1, Math.ceil((to - from) * fps - 1e-9))
  const exe = process.env.LYRANIM_FFMPEG || "ffmpeg"
  const result = png
    ? null
    : spawnSync(exe, ["-hide_banner", "-encoders"], { encoding: "utf8", timeout: 5000 })
  const codec = format === "mp4" ? "libx264" : "libvpx-vp9"
  const encode = result?.status === 0 && result.stdout.includes(codec + " ")
  const dir = dirname(resolve(output)),
    tmp = await mkdtemp(join(dir, ".lyranim-"))
  const sink = join(tmp, "video." + format)
  let session, writer
  const summary = { width: 1920, height: 1080, fps, frames, from, to, theme }
  try {
    session = await browserSession(true)
    const { page, errors } = session
    await page.evaluate(
      async ({ tape, theme }) => {
        await Promise.all(
          [...document.fonts].filter((f) => f.family.startsWith("KaTeX")).map((f) => f.load()),
        )
        await load(tape, { theme, mode: "cinema" })
        await document.fonts.ready
      },
      { tape, theme },
    )
    if (encode) writer = encoder(exe, format, fps, sink)
    else if (!png) console.error("FFmpeg or " + codec + " unavailable. Saving lossless PNG frames.")
    for (let i = 0; i < frames; i++) {
      // One seek from absolute time, never a cumulative update or wall clock.
      await page.evaluate(
        async (t) => {
          p.seek(t)
          if (p.root.querySelector("[data-broken]")) throw Error("Cannot capture invalid math")
          if (document.fonts.status === "loading") {
            await document.fonts.ready
            p.seek(t)
          }
          // Do not sample a still-scaled compositor tile immediately after a seek.
          await new Promise(requestAnimationFrame)
        },
        from + i / fps,
      )
      const frame = await page.screenshot({
        type: "png",
        animations: "disabled",
        clip: { x: 0, y: 0, width: 960, height: 540 },
      })
      if (errors.length) throw Error(errors.join("\n"))
      if (writer) await writer.send(frame)
      else await writeFile(join(tmp, "frame-" + String(i).padStart(6, "0") + ".png"), frame)
    }
    if (writer) {
      await writer.finish()
      writer = undefined
      await rename(sink, resolve(output))
      return { ...summary, codec, output }
    }
    await writeFile(
      join(tmp, "manifest.json"),
      JSON.stringify({ ...summary, pattern: "frame-%06d.png" }, null, 2) + "\n",
    )
    const folder = output.replace(/\.[^.]+$/, ".frames")
    try {
      await rename(tmp, resolve(folder))
    } catch (e) {
      if (e.code !== "ENOTEMPTY" && e.code !== "EEXIST") throw e
      // Never merge a short render with stale frames from a longer export.
      const fresh = await mkdtemp(resolve(folder) + "-")
      await rename(tmp, fresh)
      return { ...summary, codec: "png", output: fresh }
    }
    return { ...summary, codec: "png", output: folder }
  } finally {
    await writer?.cancel()
    await session?.close()
    await rm(tmp, { recursive: true, force: true })
  }
}
