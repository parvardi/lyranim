// Install the release in a separate directory. Send only reviewed JSON, as
// data, to the packaged Studio. Probe both directions of the source map.
import assert from "node:assert/strict"
import { execFileSync, spawn } from "node:child_process"
import { createHash } from "node:crypto"
import { once } from "node:events"
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { chromium } from "playwright"
import { measureEdits } from "./measure-edits.mjs"
import pkg from "../package.json" with { type: "json" }

const tarball = resolve(process.argv[2] ?? "output/v2/release", "lyranim-" + pkg.version + ".tgz")
const files = "output/v2/lessons"
const out = "output/v2/inspector"
const hash = (data) => createHash("sha256").update(data).digest("hex")
const { lessons, packageSHA256 } = JSON.parse(readFileSync(join(files, "report.json"), "utf8"))
assert.equal(lessons.length, 36)
assert.equal(hash(readFileSync(tarball)), packageSHA256)
mkdirSync(out, { recursive: true })
const dir = mkdtempSync(join(tmpdir(), "lyranim-inspector-"))
let browser, cli
const errors = [],
  results = []
try {
  writeFileSync(join(dir, "package.json"), '{"private":true,"type":"module"}')
  execFileSync(
    "npm",
    ["install", "--ignore-scripts", "--no-audit", "--no-fund", "--offline", tarball],
    { cwd: dir },
  )
  browser = await chromium.launch()
  cli = spawn(join(dir, "node_modules/.bin/lyranim"), ["studio", "--port", "0", "--no-open"], {
    cwd: dir,
  })
  const [stdout] = await once(cli.stdout, "data")
  const url = String(stdout).match(/http:\/\/127\.0\.0\.1:\d+\//)[0]
  if (process.argv.includes("--benchmark")) {
    const measures = await measureEdits(browser, url)
    assert.equal(measures.length, 4)
    assert.ok(measures.every((r) => r.samples === 100 && r.p95 < 25))
  }
  const page = await browser.newPage({ viewport: { width: 1480, height: 950 } })
  page.setDefaultTimeout(10000)
  page.on("pageerror", (e) => errors.push(e.message))
  page.on("request", (r) => {
    if (!r.url().startsWith(url) && !r.url().startsWith("data:")) errors.push(r.url().slice(0, 160))
  })
  await page.goto(url)
  await page.waitForSelector("#preview [data-latex]")
  await page.locator("[data-lang=json]").click()
  await page.waitForSelector("#preview [data-item]")
  for (const { id, stem, tapeSHA256, title } of lessons) {
    const json = readFileSync(join(files, stem + ".json"), "utf8")
    assert.equal(hash(json), tapeSHA256)
    const tape = JSON.parse(json)
    assert.equal(tape.blocks.length, 1)
    const { items } = tape.blocks[0]
    // Find exact endpoints independently, including repeats, escaped quotes
    // and braces in equations. No matching by a substring of a label.
    let offset = json.indexOf('"items":[') + 9
    assert.ok(offset >= 9)
    const spans = items.map((item) => {
      const start = offset,
        end = start + JSON.stringify(item).length
      assert.deepEqual(JSON.parse(json.slice(start, end)), item)
      offset = end + 1
      return [start, end]
    })
    await page.evaluate(async (json) => {
      const editor = document.getElementById("code")
      const updated = new Promise((resolve, reject) => {
        const timeout = setTimeout(
          () => reject(Error(document.getElementById("status").textContent)),
          7000,
        )
        document.addEventListener(
          "lyranim-preview",
          (e) => {
            clearTimeout(timeout)
            resolve(e.detail)
          },
          { once: true },
        )
      })
      editor.value = json
      editor.dispatchEvent(new Event("input", { bubbles: true }))
      await updated
      await document.fonts.ready
    }, json)
    for (const t of [1, 5, 9, 1]) {
      const info = await page.evaluate(
        ({ t, spans }) => {
          const scrub = document.getElementById("scrub"),
            editor = document.getElementById("code")
          scrub.valueAsNumber = t
          scrub.dispatchEvent(new Event("input", { bubbles: true }))
          const frame = document.querySelector("#preview .ly-frame")
          const all = Array.from(frame.querySelectorAll("[data-item]"))
          for (const el of frame.querySelectorAll(".ly-type,path[stroke-width]")) {
            if (!el.closest("[data-item]")) throw Error("Missing source index " + el.tagName)
          }
          const visible = new Set(all.map((el) => Number(el.dataset.item)))
          for (const index of visible) {
            const source = spans[index]
            if (!source) throw Error("Invalid item " + index)
            editor.setSelectionRange(source[0] + 1, source[0] + 1)
            editor.dispatchEvent(new KeyboardEvent("keyup", { key: "ArrowRight" }))
            const selected = frame.querySelectorAll(".origin")
            if (selected.length !== 1 || Number(selected[0].dataset.item) !== index)
              throw Error("Code to canvas " + index)
          }
          const hit = (x, y, el) => {
            const target = document.elementFromPoint(x, y)?.closest("[data-item]")
            return target === el ? { x, y, index: Number(el.dataset.item) } : null
          }
          // Node centres and paths found by real SVG hit tests, then clicked
          // using browser mouse events. Some frames contain only text.
          function label() {
            // Prefer the largest typeset expression, then the first prose item.
            const labels = [...frame.querySelectorAll(".ly-type")].filter(
              (el) => Number(el.dataset.item) > 3,
            )
            const weight = (el) =>
              el.hasAttribute("data-latex") ? el.clientWidth * el.clientHeight + 1 : 0
            labels.sort((a, b) => weight(b) - weight(a))
            for (const el of labels) {
              if (el.matches('button,[role="button"]')) continue
              const r = el.getBoundingClientRect()
              const p = hit(r.left + r.width * 0.5, r.top + r.height * 0.5, el)
              if (p) return { ...p, math: el.hasAttribute("data-latex") }
            }
          }
          function path() {
            // Prefer ink that spans both axes. A separator under the title
            // or caption remains a useful target on text-only frames.
            const paths = [...frame.querySelectorAll("path[data-item]")]
              .filter((el) => !el.dataset.drag)
              .map((el) => {
                const { width, height } = el.getBBox()
                return { el, extent: Math.min(width, height) }
              })
              .sort((a, b) => b.extent - a.extent)
            for (const { el, extent } of paths) {
              const d = el.getTotalLength(),
                matrix = el.getScreenCTM()
              for (const f of [0.52, 0.16, 0.93]) {
                const q = el.getPointAtLength(d * f).matrixTransform(matrix)
                const p = hit(q.x, q.y, el)
                if (p) return { ...p, twoAxes: extent > 2 }
              }
            }
          }
          return { label: label(), path: path(), nodes: all.length, items: visible.size }
        },
        { t, spans },
      )
      assert.ok(info.label, id + " missing label")
      assert.ok(info.path, id + " missing curve or title rule")
      for (const kind of ["label", "path"]) {
        const point = info[kind]
        await page.mouse.click(point.x, point.y)
        const selected = await page
          .locator("#code")
          .evaluate((e) => [e.selectionStart, e.selectionEnd])
        assert.deepEqual(selected, spans[point.index], id + " " + kind + " at " + t)
        const shown = await page.evaluate(() => {
          const code = document.getElementById("code")
          const ink = document.getElementById("highlight")
          const walk = document.createTreeWalker(ink, NodeFilter.SHOW_TEXT)
          let pos = code.selectionStart
          while (walk.nextNode()) {
            const text = walk.currentNode
            if (pos >= text.length) {
              pos -= text.length
              continue
            }
            const range = document.createRange()
            range.setStart(text, pos)
            range.setEnd(text, pos + 1)
            const actual = range.getBoundingClientRect(),
              editor = code.getBoundingClientRect()
            const left = document.getElementById("numbers").getBoundingClientRect().right
            if (
              document.activeElement !== code ||
              code.scrollLeft !== ink.scrollLeft ||
              actual.left < left ||
              actual.right > editor.right
            )
              return {
                left,
                clip: editor.right,
                actual: actual.left,
                offset: code.scrollLeft - ink.scrollLeft,
              }
            return true
          }
          return false
        })
        assert.equal(shown, true, id + " " + kind + " " + JSON.stringify(shown))
      }
      if (t === 5 && ["02", "17", "22", "25", "28", "29", "34"].includes(id))
        await page.screenshot({ path: join(out, id + ".png") })
      results.push({
        id,
        t,
        items: info.items,
        nodes: info.nodes,
        label: info.label.index,
        math: info.label.math,
        path: info.path.index,
        twoAxes: info.path.twoAxes,
      })
    }
    console.log(
      id,
      title,
      results
        .slice(-4)
        .map((s) => s.items)
        .join(" / "),
    )
  }
  assert.deepEqual(errors, [])
  const summary = {
    frames: results.length,
    items: results.reduce((s, r) => s + r.items, 0),
    nodes: results.reduce((s, r) => s + r.nodes, 0),
    labels: results.filter((r) => r.label !== null).length,
    paths: results.filter((r) => r.path !== null).length,
    math: results.filter((r) => r.math).length,
    twoAxes: results.filter((r) => r.twoAxes).length,
  }
  assert.equal(summary.frames, 144)
  assert.equal(summary.labels, 144)
  assert.equal(summary.paths, 144)
  assert.ok(summary.math > 100)
  assert.ok(summary.twoAxes > 100)
  console.log(summary)
  writeFileSync(
    join(out, "report.json"),
    JSON.stringify({ packageSHA256, summary, results, errors }, null, 2),
  )
} finally {
  cli?.kill()
  await browser?.close()
  rmSync(dir, { recursive: true, force: true })
}
