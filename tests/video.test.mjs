import { createHash } from "node:crypto"
import { test, after } from "node:test"
import { mkdtempSync, rmSync, readFileSync, existsSync, readdirSync } from "node:fs"
import { spawnSync } from "node:child_process"
import { tmpdir } from "node:os"
import { join } from "node:path"
import assert from "node:assert/strict"
import { renderVideo } from "../scripts/video.mjs"
const output = mkdtempSync(join(tmpdir(), "lyranim-video-"))
after(() => rmSync(output, { force: true, recursive: true }))
const input = "examples/first.json"
const tape = JSON.parse(readFileSync(input, "utf8"))
const binary = (name, args) => spawnSync(name, args, { encoding: "utf8", timeout: 35000 })
const encoders = binary("ffmpeg", ["-hide_banner", "-encoders"]).stdout ?? ""
const probe = binary("ffprobe", ["-version"]).status === 0
function render(cmd, file, flags = [], env = {}) {
  const result = spawnSync(
    process.execPath,
    [
      "scripts/lyranim.mjs",
      cmd,
      input,
      "-o",
      join(output, file),
      "--from",
      "2.5",
      "--to",
      "2.55",
      ...flags,
    ],
    { env: { ...process.env, ...env }, encoding: "utf8", timeout: 45000 },
  )
  assert.equal(result.status, 0, result.stderr)
  return JSON.parse(result.stdout)
}
function sequence(r) {
  assert.equal(r.codec, "png")
  const names = readdirSync(r.output).sort()
  assert.deepEqual(names, [
    "frame-000000.png",
    "frame-000001.png",
    "frame-000002.png",
    "manifest.json",
  ])
  const manifest = JSON.parse(readFileSync(join(r.output, "manifest.json"), "utf8"))
  assert.equal(manifest.fps, 60)
  assert.equal(manifest.frames, 3)
  return names.slice(0, 3).map((name) => {
    const f = readFileSync(join(r.output, name))
    assert.equal(f.readUInt32BE(16), 1920)
    assert.equal(f.readUInt32BE(20), 1080)
    return createHash("sha256").update(f).digest("hex")
  })
}
test("Video • missing encoder gives deterministic high-DPI PNGs in a fresh directory", () => {
  const a = render("export", "frame.mp4", [], { LYRANIM_FFMPEG: join(output, "absent") })
  const b = render("render-video", "frame.webm", ["--png"])
  assert.notEqual(a.output, b.output)
  assert.ok(!existsSync(join(output, "frame.mp4")))
  const first = sequence(a),
    second = sequence(b)
  assert.deepEqual(first, second)
  assert.notDeepEqual(first[0], first[2])
})
for (const [format, codec, decoder] of [
  ["mp4", "libx264", "h264"],
  ["webm", "libvpx-vp9", "vp9"],
])
  test("Video • " + format + " capture with encoder capability detection", () => {
    const r = render(format === "mp4" ? "render-video" : "export", "film." + format)
    assert.equal(r.frames, 3)
    assert.equal(r.fps, 60)
    if (!encoders.includes(codec + " ")) return void sequence(r)
    assert.equal(r.codec, codec)
    if (probe) {
      const result = binary("ffprobe", [
        "-loglevel",
        "error",
        "-count_frames",
        "-show_entries",
        "stream=width,height,codec_name,nb_read_frames,avg_frame_rate,pix_fmt,color_space,color_primaries,color_transfer,color_range",
        "-of",
        "json",
        r.output,
      ])
      assert.equal(result.status, 0, result.stderr)
      const [s] = JSON.parse(result.stdout).streams
      assert.deepEqual(s, {
        width: 1920,
        height: 1080,
        codec_name: decoder,
        nb_read_frames: "3",
        avg_frame_rate: "60/1",
        pix_fmt: "yuv420p",
        color_space: "bt709",
        color_primaries: "bt709",
        color_transfer: "iec61966-2-1",
        color_range: "tv",
      })
    } else assert.ok(readFileSync(r.output).length > 100)
  })
test("Video • malformed intervals and file formats rejected before launching", async () => {
  for (const params of [
    { from: -1 },
    { from: 1, to: 1 },
    { to: 9 },
    { fps: 1.5 },
    { fps: 0 },
    { theme: "invalid" },
  ])
    await assert.rejects(renderVideo(tape, join(output, "bad.mp4"), params))
  await assert.rejects(renderVideo(tape, join(output, "bad.gif")))
})
test("Video • never publish a partial sequence after invalid math", async () => {
  const bad = structuredClone(tape)
  bad.blocks[0].items[0].value = "\\badmacro"
  const dest = join(output, "invalid.mp4")
  await assert.rejects(renderVideo(bad, dest, { from: 1, to: 1.01, png: true }), /invalid math/)
  assert.equal(existsSync(join(output, "invalid.frames")), false)
  assert.equal(readdirSync(output).filter((x) => x.startsWith(".lyranim")).length, 0)
})
