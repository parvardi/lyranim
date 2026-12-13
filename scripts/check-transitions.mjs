// Pick review frames from the actual encoded pictures, independently of
// the authored time grid. Pixel change calls for inspection. It cannot tell
// a diagram cut from an unwanted discontinuity.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { setTimeout as delay } from "node:timers/promises"
import { join } from "node:path"

const width = 480,
  height = 270,
  pixels = width * height
const read = (name) => JSON.parse(readFileSync(name, "utf8"))
const hash = (path) => createHash("sha256").update(readFileSync(path)).digest("hex")
const dest = "output/v2/transitions"
const lessons = read("output/v2/lessons/report.json")
assert.equal(lessons.lessons.length, 36)
mkdirSync(dest, { recursive: true })
function decode(path, ...args) {
  return execFileSync("ffmpeg", ["-v", "error", "-nostdin", "-threads", "2", "-i", path, ...args], {
    maxBuffer: 601 * pixels,
    timeout: 180000,
  })
}

function measure(path) {
  const frames = decode(
    path,
    "-filter_threads",
    "2",
    "-vf",
    "scale=480:270:flags=area,format=gray",
    "-fps_mode",
    "passthrough",
    "-f",
    "rawvideo",
    "-",
  )
  assert.equal(frames.length, pixels * 600)
  // d[i] is the sum of absolute differences arriving at frame i.
  // Keep integers to make the choice of peaks exactly reproducible.
  const d = [0]
  for (let start = pixels; start < frames.length; start += pixels) {
    let delta = 0
    for (let j = start; j < start + pixels; j++) delta += Math.abs(frames[j] - frames[j - pixels])
    d.push(delta)
  }
  const peak = d.indexOf(Math.max(...d))
  assert.ok(peak > 0)
  const excess = (i) => 2 * d[i] - d[i - 1] - d[i + 1]
  let spike = 2
  for (let j = 3; j < d.length - 1; j++) if (excess(j) > excess(spike)) spike = j
  return { d, peak, spike }
}

function contactSheet(path, centers, file) {
  // Decode only once, even when the selected triplets overlap.
  const rows = centers.map((i, j) => {
    const k = Math.max(1, Math.min(598, i))
    return (
      "[in" +
      j +
      "]select='between(n," +
      (k - 1) +
      "," +
      (k + 1) +
      ")',setpts=N/(60*TB)," +
      "tile=3x1:nb_frames=3[out" +
      j +
      "]"
    )
  })
  const graph = [
    "[0:v]scale=640:360:flags=area+accurate_rnd+full_chroma_int:out_range=full,format=rgb24,split=3[in0][in1][in2]",
    ...rows,
    "[out0][out1][out2]vstack=inputs=3[contact]",
  ].join(";")
  decode(
    path,
    "-filter_complex_threads",
    "2",
    "-filter_complex",
    graph,
    "-map",
    "[contact]",
    "-frames:v",
    "1",
    "-y",
    file,
  )
  const png = readFileSync(file)
  assert.equal(png.readUInt32BE(16), 1920)
  assert.equal(png.readUInt32BE(20), 1080)
}

for (const [i, lesson] of lessons.lessons.entries()) {
  const { id, stem, title } = lesson
  assert.equal(id, String(i + 1).padStart(2, "0"))
  assert.match(stem, /^\d\d-[a-z0-9-]+$/)
  const reference = "output/v2/playback/" + id + ".json"
  if (process.argv.includes("--follow")) {
    const limit = Date.now() + 1800000
    while (!existsSync(reference) && Date.now() < limit) await delay(3000)
  }
  const playback = read(reference)
  const movie = "output/v2/films/" + stem + ".mp4"
  assert.equal(playback.id, id)
  assert.equal(playback.htmlSHA256, lesson.htmlSHA256)
  assert.equal(hash(movie), playback.videoSHA256)
  assert.deepEqual(playback.issues, [])
  assert.deepEqual(playback.different, [])
  const { d, peak, spike } = measure(movie)
  const centers = [peak, spike, playback.worst]
  const sheet = join(dest, id + ".png")
  contactSheet(movie, centers, sheet)
  const same = playback.frames.flatMap((f, i) =>
    i && f.sha256 === playback.frames[i - 1].sha256 ? [i] : [],
  )
  const record = {
    id,
    title,
    videoSHA256: playback.videoSHA256,
    playbackSHA256: hash(reference),
    width,
    height,
    delta: d,
    centers,
    unchanged: same,
    sheetSHA256: hash(sheet),
  }
  writeFileSync(join(dest, id + ".json"), JSON.stringify(record, null, 2))
  console.log(id, centers.join(" / "), same.length, "identical consecutive masters", title)
}
