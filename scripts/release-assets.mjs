// Assemble downloads locally. No Git operations, publishing or access to
// sibling repositories. Pass review names in chronological order.
import assert from "node:assert/strict"
import { filmData, reviewIndex } from "./review.mjs"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import {
  closeSync,
  constants,
  openSync,
  readSync,
  copyFileSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { basename, dirname, join, resolve } from "node:path"
import pkg from "../package.json" with { type: "json" }
import { PACKAGE_BUDGET } from "./package-budget.mjs"
import { showcase } from "../dist/showcase/index.js"

const args = process.argv.slice(2)
const preflight = args.at(-1) === "--preflight"
if (preflight) args.pop()
const out = resolve(args.shift() ?? "output/v2/release")
const passes = args.length ? args : ["current"]
assert.ok(passes.every((name) => /^[\w-]+$/.test(name)))
assert.equal(new Set(passes).size, passes.length)
const archive = (name, ext = "zip") => "lyranim-" + name + "-" + pkg.version + "." + ext
const read = (file) => readFileSync(file, "utf8")
const data = (file) => JSON.parse(read(file))
const sum = (bytes) => createHash("sha256").update(bytes).digest("hex")
const chunk = Buffer.allocUnsafe(1024 * 1024)
function hash(file) {
  const fd = openSync(file, "r")
  try {
    const h = createHash("sha256")
    for (;;) {
      const n = readSync(fd, chunk, 0, chunk.length, null)
      if (!n) return h.digest("hex")
      h.update(chunk.subarray(0, n))
    }
  } finally {
    closeSync(fd)
  }
}
const ids = Array.from({ length: 36 }, (_, i) => String(i + 1).padStart(2, "0"))
assert.equal(showcase.length, ids.length)
const pkgFile = "lyranim-" + pkg.version + ".tgz"
const files = [pkgFile, ...["html", "json", "mp4", "webm"].map((ext) => "lyranim-demo." + ext)]
const existing = files.length
assert.deepEqual(
  readdirSync(out).sort(),
  [...files].sort(),
  "Expected just the tarball and four demonstration files",
)
const pictures = "gallery/renders/"
const telemetry = hash(pictures + "telemetry.json")
const evidence = data("output/v2/embed.json")
const demo = data("output/v2/demo-frames/report.json")
const replay = data("output/v2/demo-frames/replay.json")
const bundle = "lyranim-embed.global.js"
const compare = data("output/contrast/report.json")
const print = data("tmp/pdfs/print-tex/report.json")
assert.equal(demo.packageSHA256, hash(join(out, pkgFile)))
assert.ok(lstatSync(join(out, pkgFile)).size < PACKAGE_BUDGET)
assert.equal(demo.htmlSHA256, hash(join(out, "lyranim-demo.html")))
assert.equal(demo.jsonSHA256, hash(join(out, "lyranim-demo.json")))
assert.equal(replay.packageSHA256, demo.packageSHA256)
assert.equal(replay.jsonSHA256, demo.jsonSHA256)
assert.equal(replay.frames.length, 600)
assert.ok(replay.frames.every((d) => /^[a-f0-9]{64}$/.test(d)))
assert.deepEqual(replay.different, [])
assert.equal(replay.frames[492], hash("docs/cover.png"))
assert.equal(replay.frames[492], demo.posterSHA256)
assert.deepEqual(
  demo.scenes.map(({ frame }) => frame),
  [0, 60, 180, 300, 420, 492, 540, 599],
)
for (const { frame, sha256 } of demo.scenes) assert.equal(replay.frames[frame], sha256)
function checkVideo(record, file, codec) {
  assert.equal(record.sha256, hash(file))
  assert.equal(record.codec_name, codec)
  assert.deepEqual(
    [record.width, record.height, record.nb_read_frames, record.avg_frame_rate],
    [1920, 1080, "600", "60/1"],
  )
  assert.ok(record.maxError <= 0.0005)
  assert.equal(record.measures.length, 8)
  assert.ok(record.measures.every((m) => m.rgbSSIM > 0.96))
}
for (const ext of ["mp4", "webm"]) {
  const v = demo.video[ext]
  checkVideo(v, join(out, "lyranim-demo." + ext), ext === "mp4" ? "h264" : "vp9")
  const decoded = replay.media[ext]
  assert.equal(decoded.sha256, v.sha256)
  assert.equal(decoded.scores.length, 600)
  assert.ok(decoded.scores.every((s) => s > 0.96 && s <= 1))
  assert.equal(decoded.minimum, Math.min(...decoded.scores))
  assert.equal(decoded.worst, decoded.scores.indexOf(decoded.minimum))
  if (v.browser) {
    assert.equal(v.browser.measurements.length, 8)
    assert.ok(v.browser.measurements.every((m) => m.rgbSSIM > 0.96))
  }
}
assert.equal(evidence.summary.bundleSHA256, hash("dist/" + bundle))
assert.equal(evidence.summary.telemetrySHA256, telemetry)
assert.equal(evidence.summary.different + evidence.summary.errors + evidence.errors.length, 0)
assert.equal(compare.summary.errors + compare.summary.low, 0)
assert.ok(compare.summary.minContrast >= 4.5)
assert.equal(print.pages.length, 36)
assert.ok(
  print.pages.every(
    (p, i) => p.id === ids[i] && p.title === showcase[i].title && !p.warnings.length,
  ),
)

const renders = new Map()
const include = (name, source = pictures + name) => renders.set(name, source)
include("telemetry.json")
include("contrast.json", "output/contrast/report.json")
include("embed.json", "output/v2/embed.json")
include("demo-checks.json", "output/v2/demo-frames/report.json")
include("demo-replay.json", "output/v2/demo-frames/replay.json")

// Check both 120 Hz runs against the installed package before including the
// selected full-size images. Carry the measured positions for all frames.
const inkDir = "output/v2/raster-ink/"
const ink = data(inkDir + "report.json")
assert.equal(ink.packageSHA256, demo.packageSHA256)
assert.equal(ink.exampleSHA256, hash("examples/uniform.mjs"))
assert.equal(ink.audit.checks, 962)
assert.equal(ink.audit.failed + ink.audit.browserErrors, 0)
assert.deepEqual(
  ink.themes.map((run) => run.theme),
  ["obsidian-cinema", "warm-monograph"],
)
include("ink/report.json", inkDir + "report.json")
for (const run of ink.themes) {
  assert.equal(run.pairs, 240)
  assert.equal(run.frames.length, 480)
  const errors = run.frames.map((f) => f.error)
  assert.equal(run.max, Math.max(...errors))
  assert.equal(run.worst, errors.indexOf(run.max))
  assert.ok(run.max < 0.1 && Math.min(...errors) >= 0)
  const steps = run.frames
    .slice(1)
    .map((f, i) => Math.hypot(f.x - run.frames[i].x, f.y - run.frames[i].y))
  assert.equal(run.minStep, Math.min(...steps))
  assert.equal(run.maxStep, Math.max(...steps))
  assert.ok(run.minStep > 2.05 && run.maxStep < 2.45)
  assert.equal(new Set(run.frames.map((f) => f.sha256)).size, 480)
  for (const [i, f] of run.frames.entries()) {
    assert.match(f.sha256, /^[a-f0-9]{64}$/)
    if (i % 40 !== 0 && ![111, 112, 113, 239, 241, 367, 368, 369, 479].includes(i)) continue
    const file = run.theme + "/" + i + ".png"
    assert.equal(hash(inkDir + file), f.sha256)
    include("ink/" + file, inkDir + file)
  }
}
const media = data(inkDir + "video.json")
for (const key of ["exampleSHA256", "packageSHA256", "tapeSHA256", "audit"])
  assert.deepEqual(media[key], ink[key])
assert.equal(ink.tapeSHA256, hash(inkDir + "uniform.json"))
assert.equal(media.htmlSHA256, hash(inkDir + "uniform.html"))
for (const file of ["uniform.json", "uniform.html", "video.json"])
  include("ink/" + file, inkDir + file)
assert.equal(media.themes.length, 2)
for (const [k, run] of media.themes.entries()) {
  assert.equal(run.theme, ink.themes[k].theme)
  const file = k ? "uniform.webm" : "uniform.mp4"
  assert.equal(run.file, file)
  assert.equal(run.sha256, hash(inkDir + file))
  const info = run.stream
  assert.deepEqual(
    [info.width, info.height, info.codec_name, info.avg_frame_rate, info.nb_read_frames],
    [1920, 1080, k ? "vp9" : "h264", "120/1", "480"],
  )
  assert.equal(run.frames.length, 480)
  assert.equal(run.ptsError, Math.max(...run.frames.map((f, i) => Math.abs(f.time - i / 120))))
  assert.ok(run.ptsError <= 0.0005)
  const errors = run.frames.map((p) => p.error)
  assert.equal(run.max, Math.max(...errors))
  assert.equal(run.worst, errors.indexOf(run.max))
  assert.ok(run.max < 0.5 && Math.min(...errors) >= 0)
  include("ink/" + file, inkDir + file)
}
for (const engine of ["chromium", "webkit", "firefox"]) {
  const root = "output/v2/" + engine + "/"
  const { summary, sources, selections, copies, samples, errors } = data(root + "report.json")
  assert.deepEqual(errors, [])
  assert.equal(summary.engine, engine)
  assert.equal(summary.telemetrySHA256, telemetry)
  assert.equal(summary.bundleSHA256, evidence.summary.bundleSHA256)
  assert.equal(summary.frames, 648)
  assert.equal(samples.length, summary.frames)
  assert.equal(summary.boxes, evidence.summary.boxes)
  assert.equal(summary.overlaps + summary.clipped + summary.broken + summary.contrast, 0)
  assert.ok(summary.minContrast >= 4.5)
  assert.deepEqual(sources, [
    ["Solve", 3.5, [], [], [], []],
    ["Blob", 3.5, [], [], [], []],
  ])
  assert.deepEqual(
    selections.map(({ t }) => t),
    [3.5, 2, 0.5, 3.5],
  )
  assert.deepEqual(
    copies.map(({ t }) => t),
    [0.5, 2, 3.5],
  )
  assert.ok(selections.every(({ pixels }) => pixels > 1000))
  assert.ok(selections.every(({ selected }) => [..."a+bc=d"].every((k) => selected.includes(k))))
  assert.deepEqual(
    copies.map(({ copied }) => copied),
    ["\\frac{a+b}{c}=d", "a+b=c\\cdot d", "a+b=c\\cdot d"],
  )
  for (const [i, f] of samples.entries()) {
    const j = i % 18 < 9 ? i : i - (i % 18) + 26 - (i % 18)
    const ref = evidence.frames[j]
    assert.deepEqual([f.id, f.theme, f.at], [ref.id, ref.theme, ref.at])
    assert.equal(f.overlaps.length + f.clipped.length + f.broken.length + f.contrast.length, 0)
  }
  const prefix = "browsers/" + engine + "/"
  const dragRoot = "output/v2/diameter/" + engine + "/"
  const drag = data(dragRoot + "report.json")
  assert.equal(drag.engine, engine)
  assert.equal(drag.bundleSHA256, evidence.summary.bundleSHA256)
  assert.equal(drag.sourceSHA256, hash("examples/diameter.tex"))
  assert.deepEqual(
    drag.rows.map((r) => r.theme),
    ["warm-monograph", "obsidian-cinema"],
  )
  for (const { positions } of drag.rows) {
    assert.equal(positions.length, 128)
    assert.ok(
      positions[0].side * positions[63].side < 0 && positions[0].side * positions[127].side > 0,
    )
    for (const p of positions) {
      assert.deepEqual(p.issues, [])
      assert.equal(p.boxes, 4)
      assert.ok(p.minContrast >= 4.5)
      assert.ok(
        [p.startError, p.distanceToLine, p.tangentError].every(
          (n) => Number.isFinite(n) && n >= 0 && n < 0.003,
        ),
      )
    }
  }
  include(prefix + "projection.json", dragRoot + "report.json")
  include(prefix + "projection.png", dragRoot + "contact.png")
  for (const name of [
    "report.json",
    "selection-0.5.png",
    "selection-2.png",
    "selection-3.5.png",
    "selection-3.5-second.png",
  ])
    include(prefix + name, root + name)
  for (const id of ["01", "17", "24", "25", "28", "29", "33", "34"])
    for (const theme of ["obsidian-cinema", "warm-monograph"]) {
      const file = id + "-" + theme + "-50.png"
      include(prefix + file, root + file)
    }
}
for (const pass of passes) {
  const prefix = "reviews/" + pass + "/"
  const report = data(pictures + prefix + "report.json")
  include(prefix + "report.json")
  assert.equal(sum(JSON.stringify(report.reports, null, 2)), report.telemetrySHA256)
  assert.equal(Object.keys(report.sheets).length, 24)
  for (let j = 0; j < 36; j += 3)
    for (const suffix of ["", "-original"]) {
      const title = ids[j] + "-" + ids[j + 2] + suffix
      const file = prefix + title + ".png"
      assert.equal(hash(pictures + file), report.sheets[title], file)
      include(file)
    }
  console.log(pass, report.summary)
  // Retain historical failures verbatim. The published masters and all
  // of their measurements must match the final, passing review.
  if (pass !== passes.at(-1)) continue
  assert.equal(report.telemetrySHA256, telemetry)
  const s = report.summary
  assert.equal(s.overlaps + s.clipped + s.broken + s.contrast + s.errors, 0)
  assert.ok(s.minContrast >= 4.5 && s.peakGzipBytes < 45000)
  assert.equal(s.scenes, 36)
  assert.equal(s.frames, 648)
  let n = 0,
    boxes = 0
  for (const [i, id] of ids.entries()) {
    const r = report.reports[i]
    assert.equal(id, r.id)
    assert.equal(read(pictures + id + "/tape.json"), JSON.stringify(showcase[i]))
    for (const file of ["tape.json", "contact.png", "motion.png"]) include(id + "/" + file)
    for (const theme of ["obsidian-cinema", "warm-monograph"]) {
      const folder = id + "/" + theme + "/"
      include(folder + "contact.png")
      const sets = compare.report[Math.floor(n / 9)]
      assert.equal(sets.study, i + 1)
      assert.equal(sets.theme, theme)
      for (const f of r.themes[theme]) {
        const percent = Math.round(f.at * 100)
        const name = folder + percent + ".png"
        const png = readFileSync(pictures + name)
        assert.equal(png.readUInt32BE(16), 1920)
        assert.equal(png.readUInt32BE(20), 1080)
        assert.equal(sum(png), f.sha256, name)
        assert.equal(f.overlaps.length + f.clipped.length + f.broken.length + f.contrast.length, 0)
        const { at, sha256 } = f
        assert.deepEqual(evidence.frames[n], { id, theme, at, sha256 })
        assert.equal(sets.frames[n % 9].percent, percent)
        assert.equal(sets.frames[n % 9].low.length, 0)
        boxes += f.boxes.length
        n++
        include(name)
      }
    }
  }
  assert.equal(n, 648)
  assert.equal(n, evidence.frames.length)
  assert.equal(n, compare.summary.frames)
  assert.equal(boxes, evidence.summary.boxes)
  console.log("Verified", n, "full-resolution frame hashes and", boxes, "label boxes.")
}

const inspected = data("output/v2/inspector/report.json")
assert.equal(inspected.packageSHA256, demo.packageSHA256)
assert.deepEqual(inspected.errors, [])
assert.equal(inspected.results.length, 144)
const hits = inspected.results
for (const [i, f] of hits.entries()) {
  assert.equal(f.id, ids[Math.floor(i / 4)])
  assert.equal(f.t, [1, 5, 9, 1][i % 4])
  assert.ok(f.nodes >= f.items && f.items > 0 && f.math)
  const items = showcase[Number(f.id) - 1].blocks[0].items
  assert.ok(items[f.label] && items[f.path])
  assert.notEqual(f.label, f.path)
}
assert.deepEqual(inspected.summary, {
  frames: hits.length,
  items: hits.reduce((n, f) => n + f.items, 0),
  nodes: hits.reduce((n, f) => n + f.nodes, 0),
  labels: hits.length,
  paths: hits.length,
  math: hits.length,
  twoAxes: hits.filter((f) => f.twoAxes).length,
})
assert.ok(inspected.summary.twoAxes > 100)
include("inspector.json", "output/v2/inspector/report.json")
const studies = data("output/v2/lessons/report.json")
assert.equal(studies.telemetrySHA256, telemetry)
assert.equal(studies.packageSHA256, demo.packageSHA256)
assert.equal(studies.frames, 648)
assert.equal(studies.boxes, evidence.summary.boxes)
assert.equal(studies.lessons.length, 36)
assert.deepEqual(studies.different, [])
assert.deepEqual(studies.errors, [])
const lessons = new Map()
for (const [i, rec] of studies.lessons.entries()) {
  assert.equal(rec.id, ids[i])
  assert.equal(rec.title, showcase[i].title)
  assert.match(rec.stem, /^\d\d-[a-z0-9-]+$/)
  for (const [ext, digest] of [
    ["html", rec.htmlSHA256],
    ["json", rec.tapeSHA256],
  ]) {
    const file = rec.stem + "." + ext
    const source = "output/v2/lessons/" + file
    assert.equal(hash(source), digest, file)
    if (ext === "json") assert.equal(read(source), JSON.stringify(showcase[i]))
    lessons.set(file, source)
  }
}
assert.equal(lessons.size, 72)
const edits = data("output/v2/inspector/formatted/report.json")
assert.equal(edits.packageSHA256, demo.packageSHA256)
assert.deepEqual(edits.errors, [])
assert.deepEqual(edits.summary, inspected.summary)
assert.deepEqual(edits.results, hits)
assert.equal(edits.sources.length, 36)
assert.equal(edits.timings.length, 36)
for (const [i, m] of edits.timings.entries()) {
  assert.deepEqual([m.id, m.warmups, m.samples, m.values.length], [ids[i], 6, 40, 46])
  assert.ok(m.values.every((t) => Number.isFinite(t) && t >= 0))
  const values = m.values.slice(m.warmups).sort((a, b) => a - b)
  assert.equal(m.median, values[19])
  assert.equal(m.p95, values[37])
  assert.equal(m.max, values[39])
  assert.equal(m.overruns, values.filter((t) => t >= 25).length)
  assert.ok(m.p95 < 25)
}
for (const [i, entry] of edits.sources.entries()) {
  const recorded = studies.lessons[i]
  assert.equal(entry.id, recorded.id)
  assert.equal(entry.file, recorded.stem + ".json")
  const path = "studio/" + entry.file
  const file = "output/v2/lessons/" + path
  assert.equal(hash(file), entry.sha256)
  assert.equal(read(file).trimEnd().split("\n").length, entry.lines)
  assert.equal(JSON.stringify(data(file)), read(lessons.get(entry.file)))
  lessons.set(path, file)
}
lessons.set("studio-report.json", "output/v2/inspector/formatted/report.json")
include("studio.json", "output/v2/inspector/formatted/report.json")
lessons.set("report.json", "output/v2/lessons/report.json")
// The films are expensive to produce. Catch mismatched gallery, editor,
// package and example builds before starting an export. The full run
// repeats these checks before it opens a single movie or creates any ZIP.
if (preflight) {
  for (const group of [renders, lessons]) {
    for (const path of group.values()) assert.ok(lstatSync(path).isFile(), path)
  }
  console.log(
    "Preflight checked",
    lessons.size,
    "lesson files and",
    renders.size,
    "render files. No study films checked or archives written.",
  )
} else {
  assemble()
}

function assemble() {
  const reel = data("output/v2/films/report.json")
  assert.equal(reel.telemetrySHA256, telemetry)
  assert.equal(reel.packageSHA256, demo.packageSHA256)
  assert.equal(reel.films.length, 36)
  assert.equal(reel.frames, 21600)
  assert.equal(reel.comparisons, 288)
  assert.ok(reel.minRGBSSIM > 0.96)
  const films = new Map()
  for (const [i, film] of reel.films.entries()) {
    for (const k of ["id", "stem", "title", "theme", "tapeSHA256"])
      assert.equal(film[k], studies.lessons[i][k])
    assert.equal(film.packageSHA256, reel.packageSHA256)
    assert.equal(film.telemetrySHA256, telemetry)
    assert.deepEqual(
      film.measures.map((m) => m.frame),
      [60, 90, 180, 270, 300, 420, 450, 540],
    )
    const file = film.stem + ".mp4"
    const source = "output/v2/films/" + file
    checkVideo(film, source, "h264")
    films.set(file, source)
  }
  films.set("report.json", "output/v2/films/report.json")
  // Independently rendered HTML in the opposite order supplies 600 reference
  // images per film. Cross-check the eight shared timestamps with the original
  // forward captures as well as the decoded comparison at every frame.
  const replayDir = "output/v2/playback/"
  const playback = data(replayDir + "report.json")
  const filmViews = []
  assert.equal(playback.packageSHA256, demo.packageSHA256)
  assert.equal(playback.telemetrySHA256, telemetry)
  assert.equal(playback.direction, "reverse")
  assert.deepEqual(playback.errors, [])
  assert.equal(playback.films.length, 36)
  assert.equal(playback.frames, 21600)
  const master = data(pictures + "telemetry.json")
  let frames = 0,
    boxes = 0,
    contrast = 21,
    minimum = 1
  for (const [i, entry] of playback.films.entries()) {
    const film = reel.films[i],
      study = studies.lessons[i]
    assert.equal(entry.id, ids[i])
    assert.equal(entry.file, entry.id + ".json")
    const src = replayDir + entry.file
    assert.equal(entry.sha256, hash(src))
    const record = data(src)
    for (const k of ["id", "stem", "title", "theme", "tapeSHA256", "htmlSHA256"])
      assert.equal(record[k], study[k])
    assert.equal(record.videoSHA256, film.sha256)
    assert.deepEqual(record.issues, [])
    assert.deepEqual(record.different, [])
    assert.equal(record.frames.length, 600)
    assert.equal(record.scores.length, 600)
    assert.equal(record.minimum, Math.min(...record.scores))
    assert.equal(record.worst, record.scores.indexOf(record.minimum))
    assert.equal(entry.minimum, record.minimum)
    assert.equal(entry.worst, record.worst)
    for (const [j, f] of record.frames.entries()) {
      assert.match(f.sha256, /^[a-f0-9]{64}$/)
      assert.ok(Number.isInteger(f.boxes) && f.boxes >= 0)
      assert.ok(f.minContrast >= 4.5 && f.minContrast <= 21)
      assert.ok(record.scores[j] > 0.96 && record.scores[j] <= 1)
      frames++
      boxes += f.boxes
      contrast = Math.min(contrast, f.minContrast)
      minimum = Math.min(minimum, record.scores[j])
    }
    for (const { frame, rgbSSIM } of film.measures) {
      const sample = master[i].themes[study.theme].find((f) => Math.round(f.at * 600) === frame)
      assert.equal(record.frames[frame].sha256, sample.sha256)
      assert.equal(record.frames[frame].boxes, sample.boxes.length)
      assert.equal(record.frames[frame].minContrast, sample.minContrast)
      assert.equal(record.scores[frame], rgbSSIM)
    }
    const folder = "output/v2/transitions/"
    const sheet = entry.id + ".png"
    const motion = data(folder + entry.file)
    assert.equal(motion.playbackSHA256, entry.sha256)
    assert.equal(motion.sheetSHA256, hash(folder + sheet))
    filmViews.push(filmData(motion, record))
    include("transitions/" + sheet, folder + sheet)
    include("transitions/" + entry.file, folder + entry.file)
    include("playback/" + entry.file, src)
  }
  assert.equal(frames, playback.frames)
  assert.equal(boxes, playback.boxes)
  assert.equal(contrast, playback.minContrast)
  assert.equal(minimum, playback.minRGBSSIM)
  include("playback/report.json", replayDir + "report.json")
  for (const file of reviewIndex(pictures, passes, filmViews)) include(file)
  console.log("Verified", frames, "movie frames and", boxes, "labels in reverse playback.")
  const worksheets = new Map(),
    figures = new Map(),
    gallery = new Map()
  for (const id of ids)
    for (const ext of ["svg", "tex"]) {
      const file = id + "." + ext
      worksheets.set(file, "output/pdf/" + file)
    }
  worksheets.set("report.json", "tmp/pdfs/print-tex/report.json")
  for (const id of [...ids, "projection", "chase", "bell", "strike", "flight"])
    for (const ext of ["tex", "pdf"]) {
      const file = id + "." + ext
      figures.set(file, "output/tex/" + file)
    }
  for (const file of [
    "index.html",
    "mark.svg",
    "previews.webp",
    "kernel.js",
    "NOTICES.txt",
    "KaTeX-FONTS.txt",
  ])
    gallery.set(file, "gallery/dist/" + file)
  for (const file of readdirSync("gallery/dist/assets")) {
    assert.match(file, /^(?:KaTeX_[\w-]+\.(?:ttf|woff2?)|(?:index|katex)-[\w-]+\.(?:js|css))$/)
    gallery.set("assets/" + file, "gallery/dist/assets/" + file)
  }
  for (const file of ["previews.webp", "kernel.js", "NOTICES.txt", "KaTeX-FONTS.txt"])
    assert.equal(hash("gallery/public/" + file), hash(gallery.get(file)), file)
  for (const file of read("gallery/dist/index.html").matchAll(/(?:src|href)="\.\/([^"]+)"/g))
    assert.ok(gallery.has(file[1]), file[1])
  for (const archive of [worksheets, renders, figures, lessons, films]) {
    archive.set("LICENSE", "LICENSE")
    archive.set("KaTeX-FONTS.txt", "licenses/KaTeX-FONTS.txt")
  }
  function copy(src, dest) {
    assert.ok(lstatSync(src).isFile(), src)
    copyFileSync(src, dest, constants.COPYFILE_EXCL)
    assert.equal(hash(src), hash(dest))
  }
  const stage = mkdtempSync(resolve("output/v2/assets-"))
  try {
    for (const [kind, items] of Object.entries({
      gallery,
      lessons,
      worksheets,
      figures,
      renders,
      films,
    })) {
      const dst = join(stage, kind)
      const names = [...items.keys()].sort()
      for (const name of names) {
        const dest = join(dst, name)
        mkdirSync(dirname(dest), { recursive: true })
        copy(items.get(name), dest)
      }
      const file = archive(kind)
      const temp = join(stage, file)
      execFileSync("zip", ["-q", "-X", ...(kind === "films" ? ["-0"] : []), temp, "-@"], {
        cwd: dst,
        input: names.join("\n") + "\n",
      })
      execFileSync("unzip", ["-tqq", temp])
      const members = execFileSync("unzip", ["-Z1", temp], { encoding: "utf8" }).trim().split("\n")
      assert.deepEqual(members, names)
      console.log(file, names.length, "verified entries")
      files.push(file)
    }
    for (const [name, path] of [
      [bundle, "dist/" + bundle],
      [archive("reference", "txt"), "dist/reference.txt"],
      [archive("gallery", "html"), "dist/" + archive("gallery", "html")],
      [archive("worksheets", "pdf"), "output/pdf/" + archive("worksheets", "pdf")],
    ]) {
      copy(path, join(stage, name))
      files.push(name)
    }
    for (const file of files.slice(existing)) copy(join(stage, file), join(out, file))
    assert.deepEqual(readdirSync(out).sort(), files.sort())
    const sums =
      files.map((file) => hash(join(out, file)) + "  " + basename(file)).join("\n") + "\n"
    writeFileSync(join(out, "SHA256SUMS"), sums, { flag: "wx" })
    console.log(sums)
  } finally {
    rmSync(stage, { recursive: true, force: true })
  }
}
