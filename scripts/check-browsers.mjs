// Layout, interaction and local loading in each Playwright engine.
// Compare DOM invariants across engines. Raster hashes are specific to an engine.
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { pathToFileURL } from "node:url"
import { chromium, firefox, webkit } from "playwright"
import { standaloneHTML } from "./standalone.mjs"
import { scene, tex, TransformMatchingTex, wait } from "lyranim"

const engine = process.argv[2] ?? "chromium"
assert.ok(["chromium", "firefox", "webkit"].includes(engine))
const out = "output/v2/" + engine
await mkdir(out, { recursive: true })
const bundle = await readFile("dist/lyranim-embed.global.js")
const raw = await readFile("gallery/renders/telemetry.json")
const references = JSON.parse(raw)
assert.equal(references.length, 36)
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex")
const browser = await { chromium, firefox, webkit }[engine].launch()
const errors = [],
  samples = [],
  selections = []
const summary = {
  engine,
  version: browser.version(),
  bundleSHA256: sha(bundle),
  telemetrySHA256: sha(raw),
  frames: 0,
  boxes: 0,
  overlaps: 0,
  clipped: 0,
  broken: 0,
  contrast: 0,
  cvdContrast: 0,
  minContrast: Infinity,
}
try {
  const p = await browser.newPage({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 2 })
  p.setDefaultTimeout(12000)
  p.on("pageerror", (e) => errors.push(e.message.slice(0, 200)))
  p.on("request", (r) => {
    if (!/^(?:data|blob):/.test(r.url())) errors.push(r.url().slice(0, 120))
  })
  await p.context().setOffline(true)
  await p.setContent(
    '<!doctype html><style>body{margin:0;font:italic 800 22px/2 serif;text-transform:uppercase;letter-spacing:1px;word-spacing:4px;direction:rtl}.katex,.ly-type,path,svg{display:none!important}</style><lyranim-player controls="false"></lyranim-player>',
  )
  await p.addScriptTag({ content: bundle.toString("utf8") })
  assert.equal(
    await p.evaluate(() => !!customElements.get("lyranim-player")),
    true,
    JSON.stringify(errors),
  )
  // Check the actual JS engine on a sensitive trajectory. Hash big-endian
  // binary64 values in the same order as Python's bit-exact RK45 test.
  const orbit = await p.evaluate(() => {
    const r = Lyranim.rk45Trajectory(Lyranim.lorenz, [1, 1, 1], 40)
    return r.times.flatMap((t, i) => [t, ...r.states[i]]).concat(r.sample(2400).flat())
  })
  const data = Buffer.alloc(orbit.length * 8)
  orbit.forEach((v, i) => data.writeDoubleBE(v, i * 8))
  assert.equal(sha(data), "4608c5e2a0244e6d79dd891425c8ebfad73089ad54771d1ad27d76b35418a538")
  console.log(engine, "Lorenz steps and interpolants match Python")
  for (const { id, title, themes } of references) {
    const json = await readFile("gallery/renders/" + id + "/tape.json", "utf8")
    const info = await p.evaluate(async (json) => {
      const el = document.querySelector("lyranim-player")
      el.src = "data:application/json," + encodeURIComponent(json)
      const player = await el.ready
      return [player.tape.title, player.playing, player.time]
    }, json)
    assert.deepEqual(info, [title, false, 0])
    for (const theme of ["obsidian-cinema", "warm-monograph"]) {
      const frames = themes[theme].slice()
      if (theme === "warm-monograph") frames.reverse()
      await p.evaluate((t) => {
        document.querySelector("lyranim-player").theme = t
      }, theme)
      for (const { at, boxes } of frames) {
        const measured = await p.evaluate(async (f) => {
          const el = document.querySelector("lyranim-player")
          el.currentTime = f * el.player.tape.duration
          await document.fonts.ready
          el.player.audit()
          await document.fonts.ready
          const { boxes, overlaps, clipped, broken, contrast, cvdContrast, minContrast } =
            el.player.audit()
          const frame = el.player.root.querySelector(".ly-frame").getBoundingClientRect()
          return {
            boxes: boxes.length,
            overlaps,
            clipped,
            broken,
            contrast,
            cvdContrast,
            minContrast,
            size: [frame.width, frame.height],
          }
        }, at)
        const label = id + "-" + theme + "-" + Math.round(at * 100)
        let problem = false
        if (
          measured.size.some((n, i) => Math.abs(n - [960, 540][i]) > 0.1) ||
          measured.boxes !== boxes.length
        ) {
          problem = true
          errors.push([label, measured.size, measured.boxes, boxes.length])
        }
        summary.frames++
        summary.boxes += measured.boxes
        summary.minContrast = Math.min(summary.minContrast, measured.minContrast)
        for (const k of ["overlaps", "clipped", "broken", "contrast", "cvdContrast"]) {
          summary[k] += measured[k].length
          if (measured[k].length) problem = true
        }
        samples.push({ id, theme, at, ...measured })
        if (
          problem ||
          (at === 0.5 && ["01", "17", "24", "25", "28", "29", "33", "34"].includes(id))
        )
          await p.screenshot({ path: out + "/" + label + ".png", animations: "disabled" })
      }
    }
    console.log(
      id,
      title,
      summary.boxes,
      "boxes,",
      summary.overlaps,
      summary.clipped,
      summary.broken,
      summary.contrast,
      summary.cvdContrast,
      errors.length,
    )
  }
  const tape = scene("Solve", function* () {
    const a = tex("\\frac{a+b}{c}=d", [480, 268], { size: 58 })
    yield wait(1)
    yield TransformMatchingTex(a, "a+b=c\\cdot d", { duration: 2, trail: true })
    yield wait(1)
  })
  await p.evaluate(async (tape) => {
    const el = document.querySelector("lyranim-player")
    el.tape = tape
    await el.ready
    // Verify the requested payload without accessing the system clipboard.
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (text) => {
          window.payload = text
        },
      },
    })
    el.playbackRate = 1.5
    el.mode = "scroll"
    if (!el.player.root.classList.contains("ly-classroom")) throw Error("Scroll mode")
    el.mode = "cinema"
  }, tape)
  for (const t of [3.5, 2, 0.5, 3.5]) {
    await p.evaluate(async (n) => {
      getSelection().removeAllRanges()
      const el = document.querySelector("lyranim-player")
      el.seek(n)
      await document.fonts.ready
      await new Promise(requestAnimationFrame)
    }, t)
    const box = await p.locator(".ly-type").first().boundingBox()
    const painted = () =>
      p.evaluate(
        () =>
          new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          ),
      )
    await painted()
    const neutral = await p.screenshot({ animations: "disabled" })
    const y = box.y + box.height / 2
    await p.mouse.move(box.x + 2, y)
    await p.mouse.down()
    await p.mouse.move(box.x + box.width - 1, y, { steps: 20 })
    await p.mouse.up()
    await painted()
    const selected = await p.evaluate(() => getSelection().toString())
    const suffix = selections.length === 3 ? "-second" : ""
    const active = await p.screenshot({
      path: out + "/selection-" + t + suffix + ".png",
      animations: "disabled",
    })
    // Verify the drag changed actual pixels in the formula, independently of the DOM range.
    const pixels = await p.evaluate(
      async ({ before, after, box }) => {
        const canvas = document.createElement("canvas")
        const k = devicePixelRatio
        canvas.width = Math.ceil(box.width * k)
        canvas.height = Math.ceil(box.height * k)
        const ctx = canvas.getContext("2d")
        async function crop(bytes) {
          const img = new Image()
          img.src = "data:image/png;base64," + bytes
          await img.decode()
          ctx.drawImage(img, -Math.round(box.x * k), -Math.round(box.y * k))
          return ctx.getImageData(0, 0, canvas.width, canvas.height).data
        }
        const a = await crop(before),
          b = await crop(after)
        let n = 0
        for (let i = 0; i < a.length; i += 4) {
          const delta =
            Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2])
          if (delta > 45) n++
        }
        return n
      },
      { before: neutral.toString("base64"), after: active.toString("base64"), box },
    )
    selections.push({ t, selected, pixels })
    console.log("Selection", t, JSON.stringify(selected), pixels, "changed formula pixels")
  }
  const copies = []
  for (const t of [0.5, 2, 3.5]) {
    await p.evaluate((t) => {
      window.payload = null
      getSelection().removeAllRanges()
      document.querySelector("lyranim-player").seek(t)
    }, t)
    await p.locator(".ly-type .katex-html").first().click()
    await p.locator(".ly-copy").click()
    const copied = await p.evaluate(() => window.payload)
    copies.push({ t, copied })
    console.log("Copied", t, JSON.stringify(copied))
  }
  // WebKit's Playwright offline switch also stops plain file: and
  // blob: fetches. Exercise both with every network request blocked.
  const file = out + "/standalone.html"
  const url = pathToFileURL(file).href
  await writeFile(file, standaloneHTML(tape, { time: 3.5 }))
  const local = await browser.newPage({ viewport: { width: 960, height: 700 } })
  local.setDefaultTimeout(10000)
  local.on("pageerror", (e) => errors.push(e.message.slice(0, 200)))
  local.on("request", (r) => {
    if (r.url() !== url && !/^(?:data|blob):/.test(r.url())) errors.push(r.url().slice(0, 120))
  })
  await local.context().route(/^https?:/i, (r) => r.abort())
  await local.goto(url)
  await local.waitForFunction(() => !!document.querySelector("lyranim-player")?.player)
  const sources = await local.evaluate(async (tape) => {
    const el = document.querySelector("lyranim-player")
    const read = async () => {
      const p = await el.ready
      const { broken, overlaps, clipped, contrast, cvdContrast } = p.audit()
      return [p.tape.title, p.time, broken, overlaps, clipped, contrast, cvdContrast]
    }
    const inline = await read()
    tape.title = "Blob"
    const blob = URL.createObjectURL(new Blob([JSON.stringify(tape)], { type: "application/json" }))
    try {
      el.src = blob
      return [inline, await read()]
    } finally {
      URL.revokeObjectURL(blob)
    }
  }, tape)
  console.log(sources)
  assert.deepEqual(sources, [
    ["Solve", 3.5, [], [], [], [], []],
    ["Blob", 3.5, [], [], [], [], []],
  ])
  console.log(summary)
  await writeFile(
    out + "/report.json",
    JSON.stringify({ summary, sources, selections, copies, samples, errors }, null, 2),
  )
  assert.equal(summary.frames, 648)
  assert.equal(
    summary.overlaps + summary.clipped + summary.broken + summary.contrast + summary.cvdContrast,
    0,
  )
  assert.ok(summary.minContrast >= 4.5)
  assert.deepEqual(errors.slice(0, 5), [])
  for (const { selected, pixels } of selections) {
    assert.ok(
      pixels > 1000,
      "Selection must be visibly highlighted (" + pixels + " pixels changed)",
    )
    for (const token of "a+bc=d") assert.ok(selected.includes(token), selected)
  }
  for (const { t, copied } of copies)
    assert.equal(copied, t < 2 ? "\\frac{a+b}{c}=d" : "a+b=c\\cdot d")
} finally {
  await browser.close()
}
