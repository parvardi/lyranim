// Checks for the ten-second, 60 fps films included in the gallery.
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { readFileSync, copyFileSync } from "node:fs"
import { join } from "node:path"
import assert from "node:assert/strict"
const run = (exe, args) =>
  execFileSync(exe, args, { encoding: "utf8", maxBuffer: 5000000, timeout: 180000 })
export function compareRGB(reference, png, index) {
  // Match the sRGB reference including colour conversion and chroma loss.
  const stats = run("ffmpeg", [
    "-v",
    "error",
    "-i",
    reference,
    "-i",
    png,
    "-filter_complex",
    "[0:v]format=gbrp[a];[1:v]format=gbrp[b];[a][b]ssim=stats_file=-",
    "-f",
    "null",
    "-",
  ])
  const ssim = Number(stats.match(/All:([\d.]+)/)?.[1])
  assert.ok(ssim > 0.96, "Frame " + index + " SSIM " + ssim)
  return ssim
}

export function verifyMovie(file, expected, samples, dir) {
  const frames = samples.map((s) => s.frame)
  const ext = file.endsWith(".mp4") ? "mp4" : "webm"
  const { streams, frames: times } = JSON.parse(
    run("ffprobe", [
      "-v",
      "error",
      "-count_frames",
      "-show_entries",
      "stream=codec_name,color_space,color_primaries,color_transfer,color_range,pix_fmt,width,height,r_frame_rate,avg_frame_rate,nb_read_frames,time_base:frame=best_effort_timestamp_time",
      "-of",
      "json",
      file,
    ]),
  )
  assert.equal(streams.length, 1)
  const [v] = streams
  assert.deepEqual(
    [
      v.codec_name,
      v.width,
      v.height,
      v.pix_fmt,
      v.color_space,
      v.color_primaries,
      v.color_transfer,
      v.color_range,
      v.r_frame_rate,
      v.avg_frame_rate,
      v.nb_read_frames,
    ],
    [
      expected,
      1920,
      1080,
      "yuv420p",
      "bt709",
      "bt709",
      "iec61966-2-1",
      "tv",
      "60/1",
      "60/1",
      "600",
    ],
  )
  assert.equal(times.length, 600)
  const maxError = Math.max(
    ...times.map((f, i) => Math.abs(Number(f.best_effort_timestamp_time) - i / 60)),
  )
  assert.ok(maxError <= 0.0005, "Frame clock error " + maxError)
  const indices = frames.map((i) => "eq(n\\," + i + ")").join("+")
  run("ffmpeg", [
    "-v",
    "error",
    "-i",
    file,
    "-vf",
    // The fast default conversion truncates dark RGB channels. On the
    // uncompressed 4:2:0 control it maps (7,11,20) to (4,9,17).
    "select=" + indices + ",scale=flags=accurate_rnd+full_chroma_int:out_range=full,format=rgb24",
    "-fps_mode",
    "passthrough",
    "-start_number",
    "0",
    join(dir, ext + "-decoded-%02d.png"),
  ])
  const measures = []
  for (const [j, index] of frames.entries()) {
    const png = join(dir, ext + "-decoded-" + String(j).padStart(2, "0") + ".png")
    if (samples[j].save) copyFileSync(png, samples[j].save)
    const ssim = compareRGB(samples[j].reference, png, index)
    measures.push({ frame: index, rgbSSIM: ssim })
  }
  const sha256 = createHash("sha256").update(readFileSync(file)).digest("hex")
  console.log(
    ext,
    v.nb_read_frames,
    "frames, maximum PTS error",
    maxError,
    "min RGB SSIM",
    Math.min(...measures.map((m) => m.rgbSSIM)),
  )
  return { ...v, maxError, measures, sha256 }
}

// Frame clocks are verified by ffprobe in verifyMovie. Index both inputs
// here by frame number so millisecond WebM rounding can't pair
// e.g. 16.6667 ms of the reference with frame zero of the VP9 stream.
export function compareMovie(file, pattern) {
  const stats = run("ffmpeg", [
    "-v",
    "error",
    "-framerate",
    "60",
    "-i",
    pattern,
    "-i",
    file,
    "-filter_complex",
    "[0:v]format=gbrp,settb=1/60,setpts=N[a];[1:v]scale=flags=accurate_rnd+full_chroma_int:out_range=full,format=rgb24,format=gbrp,settb=1/60,setpts=N[b];[a][b]ssim=stats_file=-",
    "-f",
    "null",
    "-",
  ])
  const scores = [...stats.matchAll(/n:(\d+).*?All:([\d.]+)/g)].map(([, n, s], i) => {
    assert.equal(Number(n), i + 1)
    return Number(s)
  })
  assert.equal(scores.length, 600)
  const minimum = Math.min(...scores)
  const worst = scores.indexOf(minimum)
  return { scores, minimum, worst }
}
