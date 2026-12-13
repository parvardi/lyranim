// Check the nine cells and their placement against a separate decode. Run
// this on trusted extractions of the film and render archives or local data.
import { execFileSync } from "node:child_process"
import { readFileSync, readdirSync } from "node:fs"
import { createHash } from "node:crypto"
import { join } from "node:path"
import assert from "node:assert/strict"
import { filmData } from "./review.mjs"

const [movies = "output/v2/films", records = "output/v2"] = process.argv.slice(2)
const files = readdirSync(movies)
  .filter((s) => /^\d\d-[a-z0-9-]+\.mp4$/.test(s))
  .sort()
assert.equal(files.length, 36)
const hash = (file) => createHash("sha256").update(readFileSync(file)).digest("hex")
const json = (file) => JSON.parse(readFileSync(file, "utf8"))
const decode = (file, ...params) =>
  execFileSync(
    "ffmpeg",
    [
      "-v",
      "error",
      "-nostdin",
      "-threads",
      "2",
      "-i",
      file,
      "-filter_threads",
      "2",
      ...params,
      "-fps_mode",
      "passthrough",
      "-pix_fmt",
      "rgb24",
      "-f",
      "rawvideo",
      "-",
    ],
    { maxBuffer: 1e7, timeout: 120000 },
  )
let cells = 0,
  distinct = 0
for (const [i, name] of files.entries()) {
  const id = String(i + 1).padStart(2, "0")
  assert.equal(name.slice(0, 2), id)
  const file = join(movies, name)
  const points = join(records, "transitions", id)
  const film = json(points + ".json")
  const reference = join(records, "playback", id + ".json")
  assert.equal(hash(file), film.videoSHA256)
  assert.equal(hash(points + ".png"), film.sheetSHA256)
  assert.equal(hash(reference), film.playbackSHA256)
  const { centers } = filmData(film, json(reference))
  const targets = centers.flatMap((t) => {
    const first = Math.max(0, Math.min(597, t - 1))
    return [first, first + 1, first + 2]
  })
  const unique = [...new Set(targets)].sort((a, b) => a - b)
  const filter = unique.map((t) => "eq(n," + t + ")").join("+")
  const frames = decode(
    file,
    "-vf",
    "select='" + filter + "',scale=640:360:flags=area+accurate_rnd+full_chroma_int:out_range=full",
  )
  const sheet = decode(points + ".png")
  const pitch = 640 * 3,
    height = 360,
    size = pitch * height
  assert.equal(sheet.length, size * 9)
  assert.equal(frames.length, size * unique.length)
  for (const [cell, t] of targets.entries()) {
    const offset = unique.indexOf(t) * size
    const tile = Math.floor(cell / 3) * 3 * size + (cell % 3) * pitch
    for (let y = 0; y < height; y++) {
      const start = offset + pitch * y
      const dest = tile + pitch * y * 3
      assert.ok(
        frames.subarray(start, start + pitch).equals(sheet.subarray(dest, dest + pitch)),
        name + " cell " + cell + " frame " + t + " line " + y,
      )
    }
    cells++
  }
  distinct += unique.length
  console.log(id, "Nine tiles reproduced exactly at", targets.join(", "))
}
assert.equal(cells, 324)
console.log({ files: files.length, cells, distinct })
