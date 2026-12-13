// Keep the lossless frame and lossy delivery requirements separate.
// Every frame here comes from an independently installed npm CLI.
import assert from "node:assert/strict"
import { compareMovie } from "./movie-metrics.mjs"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { tmpdir } from "node:os"
import meta from "../package.json" with { type: "json" }

const out = resolve(process.argv[2] ?? "output/v2/release")
const tarball = join(out, "lyranim-" + meta.version + ".tgz")
const demo = join(out, "lyranim-demo")
const input = demo + ".json"
const reference = JSON.parse(readFileSync("output/v2/demo-frames/report.json", "utf8"))
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex")
const hash = (file) => sha(readFileSync(file))
const packageSHA256 = hash(tarball)
const jsonSHA256 = hash(input)
assert.equal(packageSHA256, reference.packageSHA256)
assert.equal(jsonSHA256, reference.jsonSHA256)
const dir = mkdtempSync(join(tmpdir(), "lyranim-replay-"))
const run = (exe, args, env = process.env) =>
  execFileSync(exe, args, { cwd: dir, env, timeout: 1800000, encoding: "utf8", maxBuffer: 4000000 })
const cli = join(dir, "node_modules/.bin/lyranim")
const report = { packageSHA256, jsonSHA256, frames: [], different: [], media: {} }
try {
  writeFileSync(join(dir, "package.json"), '{"private":true,"type":"module"}')
  run("npm", ["install", "--offline", "--no-audit", "--no-fund", "--ignore-scripts", tarball])
  symlinkSync(resolve("node_modules/playwright"), join(dir, "node_modules/playwright"), "dir")
  for (const first of [true, false]) {
    const args = first
      ? ["render-video", input, "--png", "-o", "one.mp4"]
      : ["export", input, "-o", "two.webm"]
    const env = first
      ? process.env
      : { ...process.env, LYRANIM_FFMPEG: join(dir, "missing-encoder") }
    const video = JSON.parse(run(cli, args, env))
    assert.equal(video.codec, "png")
    const folder = resolve(dir, video.output)
    const manifest = JSON.parse(readFileSync(join(folder, "manifest.json"), "utf8"))
    assert.deepEqual(manifest, {
      width: 1920,
      height: 1080,
      fps: 60,
      frames: 600,
      from: 0,
      to: 10,
      theme: "obsidian-cinema",
      pattern: "frame-%06d.png",
    })
    assert.equal(readdirSync(folder).length, 601)
    for (let i = 0; i < 600; i++) {
      const path = join(folder, "frame-" + String(i).padStart(6, "0") + ".png")
      const png = readFileSync(path)
      assert.equal(png.readUInt32BE(16), 1920)
      assert.equal(png.readUInt32BE(20), 1080)
      const digest = sha(png)
      if (first) report.frames.push(digest)
      else if (digest !== report.frames[i]) report.different.push(i)
    }
    console.log(args[0], video.frames, "PNG frames,", report.different.length, "different")
  }
  for (const { frame, sha256 } of reference.scenes) assert.equal(report.frames[frame], sha256)
  assert.equal(report.frames[492], reference.posterSHA256)
  for (const ext of ["mp4", "webm"]) {
    const file = demo + "." + ext
    const digest = hash(file)
    assert.equal(digest, reference.video[ext].sha256)
    const { scores, minimum, worst } = compareMovie(file, join(dir, "one.frames", "frame-%06d.png"))
    report.media[ext] = { sha256: digest, minimum, worst, scores }
    console.log(ext, scores.length, "decoded frames, minimum RGB SSIM", minimum, "at", worst)
  }
  writeFileSync("output/v2/demo-frames/replay.json", JSON.stringify(report, null, 2))
  assert.deepEqual(report.different, [])
  for (const entry of Object.values(report.media)) assert.ok(entry.minimum > 0.96)
} finally {
  rmSync(dir, { force: true, recursive: true })
}
