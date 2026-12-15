// Exercise both public artifacts using the raw portable JSON. Keep all
// chapter data in memory. This check needs no sibling build or source code.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { chromium, firefox, webkit } from "playwright"
import pkg from "../package.json" with { type: "json" }
import { portableFiles } from "./portable-files.mjs"

const engine = process.argv[2] ?? "chromium"
const engines = { chromium, firefox, webkit }
assert.ok(Object.hasOwn(engines, engine))
const tar = resolve(
  process.argv[3] ?? "output/v" + pkg.version.split(".").slice(0, 2).join(".") + "/release",
  "lyranim-" + pkg.version + ".tgz",
)
const script = readFileSync(process.argv[4] ?? "dist/lyranim-embed.global.js", "utf8")
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex")
const { files, hashes, catalogues } = portableFiles()
assert.ok(files.length > 0)
const totals = {
  engine,
  packageSHA256: hash(readFileSync(tar)),
  bundleSHA256: hash(script),
  catalogues,
  chapters: 0,
  blocks: 0,
  cues: 0,
  loads: 0,
  forward: 0,
  reverse: 0,
  sliders: 0,
  overlaps: 0,
  clipped: 0,
  broken: 0,
  contrast: 0,
  cvdContrast: 0,
}
const tmp = mkdtempSync(join(tmpdir(), "lyranim-bridge-"))
let browser
try {
  writeFileSync(join(tmp, "package.json"), '{"private":true,"type":"module"}')
  execFileSync(
    "npm",
    ["install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", tar],
    { cwd: tmp },
  )
  const client = join(tmp, "client.mjs")
  writeFileSync(
    client,
    [
      'export { adaptTape } from "lyranim/dist/adapters/lyran-ai-v6"',
      'export { fromLyranV6 } from "lyranim/dist/adapters/lyran-ai-v6.js"',
      'export { adaptTape as canonical } from "lyranim/adapters/lyran-ai-v6"',
    ].join("\n"),
  )
  const { adaptTape, fromLyranV6, canonical } = await import(pathToFileURL(client).href)
  assert.equal(adaptTape, canonical)
  browser = await engines[engine].launch()
  const page = await browser.newPage({ viewport: { width: 1100, height: 960 } })
  const failures = []
  page.on("pageerror", () => failures.push("page error"))
  // Playwright WebKit's offline switch disables even Blob URLs. Block and
  // count every external request independently of that switch.
  if (engine !== "webkit") await page.context().setOffline(true)
  page.on("request", (r) => {
    if (!/^(?:data|blob):/.test(r.url())) failures.push("non-local URL")
  })
  await page.context().route(/^https?:/, (route) => {
    failures.push("external request")
    return route.abort()
  })
  await page.setContent(
    '<!doctype html><style>body{margin:0}.ly-frame,svg,.katex{display:none!important}</style><lyranim-player mode="scroll" captions></lyranim-player>',
  )
  await page.addScriptTag({ content: script })
  for (const file of files) {
    const raw = readFileSync(file, "utf8")
    assert.ok(hash(raw) === hashes.get(file), "Portable input changed")
    const source = JSON.parse(raw)
    const tape = adaptTape(raw)
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
    assert.ok(same(tape, fromLyranV6(source)), "Adapter entry points disagree")
    for (const k of ["chapterId", "continuity", "lean", "anchors", "grounding"])
      assert.ok(same(tape.metadata[k], source[k]), "Metadata changed")
    assert.ok(tape.source === source.source && tape.duration === source.durationMs / 1000)
    assert.ok(same(tape.strokes, source.strokes) && same(tape.cues, source.timeline))
    assert.ok(
      same(
        tape.blocks.map((b) => b.items[0].block),
        source.blocks,
      ),
    )
    totals.chapters++
    totals.blocks += source.blocks.length
    totals.cues += source.timeline.length
    for (const theme of ["obsidian-cinema", "warm-monograph"]) {
      const counts = await page
        .evaluate(
          async ({ raw, expected, theme }) => {
            const el = document.querySelector("lyranim-player")
            const data = JSON.parse(raw)
            const url = URL.createObjectURL(new Blob([raw], { type: "application/json" }))
            const counts = {
              forward: 0,
              reverse: 0,
              sliders: 0,
              overlaps: 0,
              clipped: 0,
              broken: 0,
              contrast: 0,
              cvdContrast: 0,
            }
            try {
              el.theme = theme
              el.src = url
              const p = await el.ready
              if (!el.shadowRoot.contains(p.root) || JSON.stringify(p.tape) !== expected)
                throw Error("Public players disagree")
              const moments = [
                ...new Set(
                  data.timeline.flatMap((c) => [c.tStartMs, (c.tStartMs + c.tEndMs) / 2, c.tEndMs]),
                ),
              ].sort((a, b) => a - b)
              const inspect = () => {
                const a = p.audit()
                for (const k of ["overlaps", "clipped", "broken", "contrast", "cvdContrast"])
                  counts[k] += a[k].length
                if (p.root.querySelector("[data-broken]")) throw Error("Invalid math")
                return a.boxes
              }
              const frame = async (ms) => {
                p.seek(ms / 1000, true)
                await document.fonts.ready
                const boxes = inspect()
                const id =
                  data.timeline.findLast((c) => c.action === "reveal_block" && c.tStartMs <= ms)
                    ?.blockId ?? data.blocks[0].id
                const f = [...p.root.querySelectorAll(".ly-frame")].find(
                  (n) => n.dataset.block === id,
                )
                if (!f || f.getBoundingClientRect().width !== 960)
                  throw Error("Missing or scaled frame at " + ms)
                const cues = data.timeline.filter((c) => ms >= c.tStartMs && ms < c.tEndMs)
                const arrows = [...p.root.querySelectorAll(".ly-arrows path")].map((x) =>
                  x.getAttribute("d"),
                )
                if (
                  arrows.length !== (cues.some((c) => c.action === "connect_terms_arrow") ? 2 : 0)
                )
                  throw Error("Dependency arrow count")
                const caption = p.root.querySelector(".ly-caption")
                if (caption.hidden === cues.some((c) => c.subtitleTex || c.narrationText))
                  throw Error("Caption visibility")
                const ink = [...f.querySelectorAll(".ly-notes path")].map((x) =>
                  x.getAttribute("d"),
                )
                const terms = [...p.root.querySelectorAll(".ly-focus[data-term]")]
                  .map((x) => x.dataset.term)
                  .sort()
                return JSON.stringify([
                  boxes,
                  arrows,
                  ink,
                  terms,
                  caption.hidden ? null : caption.textContent,
                ])
              }
              const snapshots = new Map()
              for (const ms of moments) {
                snapshots.set(ms, await frame(ms))
                counts.forward++
              }
              for (const ms of moments.reverse()) {
                if (snapshots.get(ms) !== (await frame(ms)))
                  throw Error("Reverse seek changed the frame at " + ms)
                counts.reverse++
              }
              for (const [i, b] of p.tape.blocks.entries()) {
                p.seek((p.tape.blocks[i + 1]?.start ?? p.tape.duration) - 0.0001, true)
                await document.fonts.ready
                inspect()
                const native = b.items[0].block
                if (!native.tikz) continue
                for (const s of Lyranim.sliders(native.tikz)) {
                  for (let value = s.min; value <= s.max + 1e-9; value += s.step) {
                    p.setSlider(s.name, Math.min(value, s.max), false)
                    inspect()
                    counts.sliders++
                  }
                  p.setSlider(s.name, s.value, false)
                }
              }
              return counts
            } finally {
              URL.revokeObjectURL(url)
            }
          },
          { raw, expected: JSON.stringify(tape), theme },
        )
        .catch((e) => {
          throw Error(
            engine + " chapter " + totals.chapters + " " + theme + ": " + e.message.split("\n")[0],
          )
        })
      for (const kind of ["overlaps", "clipped", "broken", "contrast", "cvdContrast"])
        if (counts[kind]) failures.push([totals.chapters, theme, kind, counts[kind]])
      totals.loads++
      for (const k of Object.keys(counts)) totals[k] += counts[k]
    }
    if (totals.chapters % 200 === 0)
      console.log(engine, totals.chapters + "/" + files.length, failures.length, "issues")
  }
  console.log(browser.version(), totals)
  assert.deepEqual(failures, [])
  assert.ok(totals.forward === totals.reverse && totals.reverse > 0)
} finally {
  await browser?.close()
  rmSync(tmp, { recursive: true, force: true })
  const after = portableFiles().hashes
  assert.ok(
    after.size === hashes.size && [...hashes].every(([file, digest]) => after.get(file) === digest),
    "Portable corpus changed",
  )
}
