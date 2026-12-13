// Run after check-studies.mjs. Use the public package and its commands,
// so the downloads exercise exactly the path an author takes.
// Interrupted sessions recheck completed films before continuing.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import {
  constants,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { verifyMovie } from "./movie-metrics.mjs"
import pkg from "../package.json" with { type: "json" }

const read = (file) => JSON.parse(readFileSync(file, "utf8"))
const sha = (file) => createHash("sha256").update(readFileSync(file)).digest("hex")
const out = resolve("output/v2/films")
const sheets = resolve("output/v2/film-frames")
const lessons = resolve("output/v2/lessons")
const tarball = resolve(process.argv[2] ?? "output/v2/release", "lyranim-" + pkg.version + ".tgz")
const manifest = read(join(lessons, "report.json"))
const reference = "gallery/renders/telemetry.json"
const studies = read(reference)
assert.equal(manifest.packageSHA256, sha(tarball))
assert.equal(manifest.telemetrySHA256, sha(reference))
assert.equal(manifest.lessons.length, 36)
assert.equal(studies.length, 36)
assert.deepEqual(manifest.errors, [])
assert.deepEqual(manifest.different, [])
const { packageSHA256, telemetrySHA256 } = manifest
const films = []
mkdirSync(out, { recursive: true })
mkdirSync(sheets, { recursive: true })
const root = mkdtempSync(join(tmpdir(), "lyranim-films-"))
const cli = join(root, "node_modules/.bin/lyranim")
try {
  writeFileSync(join(root, "package.json"), '{"private":true,"type":"module"}')
  execFileSync(
    "npm",
    ["install", "--offline", "--no-audit", "--no-fund", "--ignore-scripts", tarball],
    { cwd: root },
  )
  symlinkSync(resolve("node_modules/playwright"), join(root, "node_modules/playwright"), "dir")
  for (const [i, lesson] of manifest.lessons.entries()) {
    const { stem, id, title, theme, tapeSHA256 } = lesson
    assert.equal(id, String(i + 1).padStart(2, "0"))
    assert.equal(id, studies[i].id)
    assert.equal(title, studies[i].title)
    assert.match(stem, /^\d\d-[a-z0-9-]+$/)
    assert.ok(theme === "warm-monograph" || theme === "obsidian-cinema")
    const json = join(lessons, stem + ".json")
    assert.equal(sha(json), tapeSHA256)
    assert.equal(read(json).duration, 10)
    assert.equal(read(json).theme, theme)
    const dest = join(out, stem + ".mp4")
    const info = join(sheets, id + "-report.json")
    const scratch = join(root, id)
    mkdirSync(scratch)
    const samples = studies[i].themes[theme]
      .filter((f) => f.at < 1)
      .map((f) => {
        const percent = Math.round(100 * f.at)
        const source = join("gallery/renders", id, theme, percent + ".png")
        assert.equal(sha(source), f.sha256)
        return {
          frame: percent * 6,
          reference: source,
          save: join(sheets, id + "-" + percent + ".png"),
        }
      })
    // The movie clock excludes the still at t = 10. Every earlier gallery
    // sample falls exactly on an integer frame at 60 fps.
    assert.deepEqual(
      samples.map((s) => s.frame),
      [60, 90, 180, 270, 300, 420, 450, 540],
    )
    console.log(id, title, theme, new Date().toISOString())
    const pending = join(scratch, "movie.mp4")
    const reuse = existsSync(dest)
    if (reuse) {
      const r = read(info)
      assert.equal(r.packageSHA256, packageSHA256)
      assert.equal(r.tapeSHA256, tapeSHA256)
      assert.equal(r.telemetrySHA256, telemetrySHA256)
      assert.equal(r.sha256, sha(dest))
    } else {
      const result = JSON.parse(
        execFileSync(cli, ["export", json, "-o", pending], {
          cwd: root,
          encoding: "utf8",
          timeout: 1800000,
        }),
      )
      assert.deepEqual(result, {
        width: 1920,
        height: 1080,
        fps: 60,
        frames: 600,
        from: 0,
        to: 10,
        theme,
        codec: "libx264",
        output: pending,
      })
    }
    const film = verifyMovie(reuse ? dest : pending, "h264", samples, scratch)
    const record = { id, title, stem, theme, packageSHA256, tapeSHA256, telemetrySHA256, ...film }
    writeFileSync(info, JSON.stringify(record, null, 2))
    if (!reuse) copyFileSync(pending, dest, constants.COPYFILE_EXCL)
    assert.equal(sha(dest), film.sha256)
    films.push(record)
    rmSync(scratch, { recursive: true, force: true })
  }
  const total = films.reduce((s, f) => s + Number(f.nb_read_frames), 0)
  const scores = films.flatMap((f) => f.measures.map((m) => m.rgbSSIM))
  const minRGBSSIM = Math.min(...scores)
  assert.equal(total, 21600)
  assert.equal(scores.length, 288)
  const report = {
    packageSHA256,
    telemetrySHA256,
    films,
    frames: total,
    comparisons: scores.length,
    minRGBSSIM,
  }
  const reportFile = join(out, "report.json")
  writeFileSync(reportFile + ".tmp", JSON.stringify(report, null, 2))
  renameSync(reportFile + ".tmp", reportFile)
  console.log(
    "All 36 films,",
    total,
    "frames,",
    scores.length,
    "RGB checks, minimum SSIM",
    minRGBSSIM,
  )
} finally {
  rmSync(root, { recursive: true, force: true })
}
