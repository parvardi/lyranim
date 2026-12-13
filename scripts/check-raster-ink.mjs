// Check positions in actual movie frames without reading any DOM or SVG geometry.
// node scripts/check-raster-ink.mjs output/v2/release
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { execFileSync, spawn } from "node:child_process"
import { once } from "node:events"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import pkg from "../package.json" with { type: "json" }

const out = resolve("output/v2/raster-ink")
const tarball = resolve(process.argv[2] ?? "output/v2/release", "lyranim-" + pkg.version + ".tgz")
const sha = (path) => createHash("sha256").update(readFileSync(path)).digest("hex")
const report = {
  packageSHA256: sha(tarball),
  exampleSHA256: sha("examples/uniform.mjs"),
  themes: [],
}

// The ruler has two 252 px straight sections and an arch of length 576.
// Invert the integrated polynomial by bisection, independently of both the
// example's closed-form tick marks and the engine's numerical quadrature.
function target(s) {
  if (s <= 252) return [84 + s, 356]
  if (s >= 828) return [624 + s - 828, 356]
  let l = -1,
    r = 1
  for (let j = 0; j < 50; j++) {
    const u = (l + r) / 2
    if (540 + 216 * u + 72 * u ** 3 < s) l = u
    else r = u
  }
  const u = (l + r) / 2
  return [480 + 216 * u - 72 * u ** 3, 140 + 216 * u * u]
}

// The marker is the only red object. Weight each pixel by its excess of
// red over green, leaving a margin for warm paper and antialiasing. Search
// the entire plot, never a neighborhood of the expected position.
const left = 96,
  top = 220,
  w = 1728,
  h = 600
function centroid(rgb, theme) {
  let X = 0,
    Y = 0,
    mass = 0
  for (let i = 0; i < rgb.length; i += 3) {
    const q = rgb[i] - rgb[i + 1] - 12
    if (q <= 0) continue
    const pixel = i / 3
    mass += q
    X += q * ((pixel % w) + 0.5)
    Y += q * (Math.floor(pixel / w) + 0.5)
  }
  // The filled marker is a regular 24-gon of circumradius 14 device px.
  const area = mass / (theme === "warm-monograph" ? 160 - 47 - 12 : 255 - 136 - 12)
  assert.ok(area > 550 && area < 640, "Missing or extra marker ink (" + area + ")")
  return [(left + X / mass) / 2, (top + Y / mass) / 2]
}

async function measure(folder, theme) {
  const child = spawn(
    "ffmpeg",
    [
      "-loglevel",
      "error",
      "-nostdin",
      "-framerate",
      "120",
      "-i",
      join(folder, "frame-%06d.png"),
      "-vf",
      "crop=" + [w, h, left, top].join(":"),
      "-pix_fmt",
      "rgb24",
      "-f",
      "rawvideo",
      "pipe:1",
    ],
    { stdio: ["ignore", "pipe", "inherit"] },
  )
  const ended = once(child, "close")
  const pixels = Buffer.allocUnsafe(w * h * 3)
  let used = 0
  const frames = []
  try {
    for await (const chunk of child.stdout) {
      let offset = 0
      while (offset < chunk.length) {
        const n = chunk.copy(pixels, used, offset)
        used += n
        offset += n
        if (used === pixels.length) {
          const index = frames.length
          const [x, y] = centroid(pixels, theme)
          const [a, b] = target(index * 2.25)
          frames.push({ x, y, error: Math.hypot(x - a, y - b) })
          used = 0
        }
      }
    }
    assert.equal((await ended)[0], 0)
  } finally {
    if (child.exitCode === null) child.kill()
  }
  assert.equal(used, 0)
  assert.equal(frames.length, 480)
  const errors = frames.map((p) => p.error)
  const max = Math.max(...errors),
    worst = errors.indexOf(max)
  const steps = frames.slice(1).map(({ x, y }, i) => Math.hypot(x - frames[i].x, y - frames[i].y))
  const minStep = Math.min(...steps),
    maxStep = Math.max(...steps)
  // Both corners are on frame boundaries. The small difference between
  // chord length and arc length on the arch is included in the step error.
  assert.ok(max < 0.1, theme + " at " + worst + ": " + max)
  assert.ok(minStep > 2.05 && maxStep < 2.45, JSON.stringify({ minStep, maxStep }))
  return { max, worst, minStep, maxStep, frames }
}

const cwd = mkdtempSync(join(tmpdir(), "lyranim-ink-"))
const run = (command, args) =>
  execFileSync(command, args, { cwd, timeout: 300000, encoding: "utf8", maxBuffer: 2000000 })
try {
  mkdirSync(out, { recursive: true })
  writeFileSync(join(cwd, "package.json"), '{"type":"module","private":true}')
  run("npm", ["install", "--ignore-scripts", "--offline", "--no-audit", "--no-fund", tarball])
  symlinkSync(resolve("node_modules/playwright"), join(cwd, "node_modules/playwright"), "dir")
  copyFileSync("examples/uniform.mjs", join(cwd, "uniform.mjs"))
  const tape = join(cwd, "uniform.json")
  writeFileSync(tape, run(process.execPath, ["uniform.mjs"]))
  report.tapeSHA256 = sha(tape)
  const cli = join(cwd, "node_modules/.bin/lyranim")
  report.audit = JSON.parse(run(cli, ["audit", tape, "--both-themes", "--fps", "120"]))
  assert.equal(report.audit.checks, 962)
  assert.equal(report.audit.failed + report.audit.browserErrors, 0)
  for (const theme of ["obsidian-cinema", "warm-monograph"]) {
    const master = []
    const images = join(out, theme)
    mkdirSync(images, { recursive: true })
    let measures
    for (const fps of [120, 60]) {
      const name = theme + "-" + fps
      const result = JSON.parse(
        run(cli, [
          "render-video",
          tape,
          "-o",
          name + ".mp4",
          "--png",
          "--theme",
          theme,
          "--fps",
          String(fps),
        ]),
      )
      assert.deepEqual(
        [
          result.width,
          result.height,
          result.frames,
          result.fps,
          result.from,
          result.to,
          result.theme,
          result.codec,
        ],
        [1920, 1080, 4 * fps, fps, 0, 4, theme, "png"],
      )
      const folder = resolve(cwd, result.output)
      const files = readdirSync(folder)
        .filter((f) => f.endsWith(".png"))
        .sort()
      assert.equal(files.length, 4 * fps)
      for (const [i, file] of files.entries()) {
        const source = join(folder, file)
        assert.equal(file, "frame-" + String(i).padStart(6, "0") + ".png")
        if (fps === 120) {
          master.push(sha(source))
          if (i % 40 === 0 || [111, 112, 113, 239, 241, 367, 368, 369, 479].includes(i))
            copyFileSync(source, join(images, i + ".png"))
        } else assert.equal(sha(source), master[2 * i], name + " at " + i)
      }
      assert.equal(new Set(master).size, 480)
      console.log(theme, fps, files.length, "PNGs")
      if (fps === 120) measures = await measure(folder, theme)
    }
    const { frames, ...summary } = measures
    console.log(theme, summary)
    report.themes.push({
      theme,
      ...summary,
      pairs: 240,
      frames: frames.map((f, i) => ({ ...f, sha256: master[i] })),
    })
  }
  writeFileSync(join(out, "report.json"), JSON.stringify(report, null, 2) + "\n")
} finally {
  rmSync(cwd, { force: true, recursive: true })
}
