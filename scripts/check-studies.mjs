// Export one fully independent lesson per study from the installed CLI.
// The browser opens each file directly, without a dev server or network.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { chromium } from "playwright"
import meta from "../package.json" with { type: "json" }

const out = resolve(process.argv[3] ?? "output/v2/lessons")
mkdirSync(out, { recursive: true })
const pkg = resolve(process.argv[2] ?? "output/v2/release", "lyranim-" + meta.version + ".tgz")
const sum = (bytes) => createHash("sha256").update(bytes).digest("hex")
const hash = (file) => sum(readFileSync(file))
const src = "gallery/renders/"
const telemetry = src + "telemetry.json"
const records = JSON.parse(readFileSync(telemetry, "utf8"))
assert.equal(records.length, 36)
const report = {
  packageSHA256: hash(pkg),
  telemetrySHA256: hash(telemetry),
  lessons: [],
  frames: 0,
  boxes: 0,
  different: [],
  errors: [],
}
const dir = mkdtempSync(join(tmpdir(), "lyranim-lessons-"))
let browser
try {
  writeFileSync(join(dir, "package.json"), '{"type":"module","private":true}')
  execFileSync(
    "npm",
    ["install", "--offline", "--no-audit", "--no-fund", "--ignore-scripts", pkg],
    { cwd: dir },
  )
  const cli = join(dir, "node_modules/.bin/lyranim")
  browser = await chromium.launch()
  const page = await browser.newPage({
    viewport: { width: 960, height: 810 },
    deviceScaleFactor: 2,
  })
  await page.context().setOffline(true)
  page.on("pageerror", (e) => report.errors.push(e.message))
  let url
  page.context().on("request", (r) => {
    if (r.url() !== url && !/^(blob|data):/.test(r.url())) report.errors.push(r.url().slice(0, 180))
  })
  for (const [i, record] of records.entries()) {
    const id = String(i + 1).padStart(2, "0")
    assert.equal(record.id, id)
    const stem =
      id +
      "-" +
      record.title
        .toLowerCase()
        .replaceAll("π", "pi")
        .normalize("NFD")
        .replace(/\p{M}/gu, "")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/-$/, "")
    const json = join(out, stem + ".json")
    const html = join(out, stem + ".html")
    copyFileSync(src + id + "/tape.json", json)
    execFileSync(cli, ["export", json, "-o", html], { cwd: dir })
    const tape = JSON.parse(readFileSync(json, "utf8"))
    url = pathToFileURL(html).href
    await page.goto(url)
    const mounted = await page.evaluate(async () => {
      const el = document.querySelector("lyranim-player")
      const p = await el.ready
      if (p.playing || p.time !== 0 || p.root.querySelector(".ly-controls").hidden)
        throw Error("Unexpected transport state")
      return p.tape
    })
    assert.deepEqual(mounted, tape)
    const first = tape.theme ?? "obsidian-cinema"
    const second = first === "obsidian-cinema" ? "warm-monograph" : "obsidian-cinema"
    const lesson = {
      id,
      title: record.title,
      stem,
      theme: first,
      htmlSHA256: hash(html),
      tapeSHA256: hash(json),
    }
    report.lessons.push(lesson)
    for (const theme of [first, second]) {
      if (theme === second)
        await page.evaluate(
          (theme) => (document.querySelector("lyranim-player").theme = theme),
          theme,
        )
      const list = record.themes[theme].slice()
      if (theme === second) list.reverse()
      for (const frame of list) {
        const key = [id, theme, Math.round(frame.at * 100)].join("-")
        const actual = await page.evaluate(async (f) => {
          const p = document.querySelector("lyranim-player").player
          p.seek(f * p.tape.duration)
          await document.fonts.ready
          p.audit()
          await document.fonts.ready
          const audit = p.audit()
          await new Promise(requestAnimationFrame)
          return audit
        }, frame.at)
        assert.equal(
          actual.broken.length +
            actual.clipped.length +
            actual.contrast.length +
            actual.cvdContrast.length +
            actual.overlaps.length,
          0,
          key,
        )
        assert.deepEqual(actual.boxes, frame.boxes, key)
        const image = await page.screenshot({
          clip: { x: 0, y: 0, width: 960, height: 540 },
          animations: "disabled",
        })
        if (sum(image) !== frame.sha256) {
          report.different.push(key)
          writeFileSync(join(out, key + ".png"), image)
        }
        report.frames++
        report.boxes += actual.boxes.length
      }
    }
    console.log(
      stem,
      report.frames,
      "frames,",
      report.different.length,
      "changed,",
      report.errors.length,
      "errors",
    )
  }
  writeFileSync(join(out, "report.json"), JSON.stringify(report, null, 2))
  assert.deepEqual(report.errors, [])
  assert.deepEqual(report.different, [])
  assert.equal(report.frames, 648)
  console.log(
    "Installed CLI, 36 HTML and JSON pairs,",
    report.frames,
    "matching frames,",
    report.boxes,
    "matching boxes",
  )
} finally {
  await browser?.close()
  rmSync(dir, { recursive: true, force: true })
}
