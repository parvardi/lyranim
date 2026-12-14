// Assemble the public web release locally from reviewed outputs. No network,
// git operations, registry writes, sibling data or application credentials.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import {
  copyFileSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { basename, dirname, join, resolve } from "node:path"
import pkg from "../package.json" with { type: "json" }
import { PACKAGE_BUDGET } from "./package-budget.mjs"

const base = "output/v2.1"
const out = resolve(base, "release")
const [gallery = "current", ...passes] = process.argv.slice(2)
if (!passes.length) passes.push("current")
for (const label of [gallery, ...passes]) assert.match(label, /^[\w-]+$/)
assert.equal(new Set(passes).size, passes.length)
const name = (kind, ext) => "lyranim-" + kind + "-" + pkg.version + "." + ext
const read = (file) => JSON.parse(readFileSync(file, "utf8"))
const sha = (file) => createHash("sha256").update(readFileSync(file)).digest("hex")
const candidate = read(join(out, "npm-pack.json"))
assert.equal(candidate.filename, "lyranim-" + pkg.version + ".tgz")
const bytes = readFileSync(join(out, candidate.filename))
assert.equal(candidate.integrity, "sha512-" + createHash("sha512").update(bytes).digest("base64"))
assert.ok(bytes.length < PACKAGE_BUDGET)
const assets = [candidate.filename]
function asset(file, filename = basename(file)) {
  assert.ok(lstatSync(file).isFile())
  assert.ok(!assets.includes(filename) && filename === basename(filename))
  copyFileSync(file, join(out, filename))
  assets.push(filename)
}
function archive(kind, files) {
  const folder = mkdtempSync(resolve(base, "zip-"))
  const filename = name(kind, "zip")
  try {
    const names = Object.keys(files).sort()
    assert.ok(names.length > 0)
    for (const key of names) {
      assert.match(key, /^[a-zA-Z0-9][a-zA-Z0-9._/-]*$/)
      assert.ok(!key.includes("..") && lstatSync(files[key]).isFile(), key)
      const dest = join(folder, key)
      mkdirSync(dirname(dest), { recursive: true })
      copyFileSync(files[key], dest)
    }
    execFileSync("zip", ["-q", "-X", filename, ...names], { cwd: folder })
    execFileSync("unzip", ["-tq", filename], { cwd: folder })
    renameSync(join(folder, filename), join(out, filename))
    assets.push(filename)
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}

for (const file of ["lyranim-embed.global.js", "lyranim-autoload.global.js"]) {
  assert.equal(sha("dist/" + file), sha("site/dist/" + file))
  asset("dist/" + file)
}
asset("dist/reference.txt", name("reference", "txt"))
asset("dist/" + name("gallery", "html"))
asset(base + "/wheels/lyranim-" + pkg.version + "-py3-none-any.whl")
asset("site/public/lyranim.ipynb")

const site = {}
for (const entry of readdirSync("site/dist", { recursive: true, withFileTypes: true })) {
  if (entry.isDirectory()) continue
  const path = join(entry.parentPath, entry.name)
  const key = path.slice("site/dist/".length)
  assert.match(
    key,
    /^(assets\/[\w.-]+\.(?:js|css|woff2?|ttf)|posters\/\d\d\.webp|manuscript\/[\w.-]+\.(?:tex|json|html)|[\w.-]+\.(?:txt|json|svg|ipynb|html|js|tex|vtt|wav))$/,
  )
  site[key] = path
}
assert.equal(Object.keys(site).filter((k) => k.startsWith("posters/")).length, 36)
assert.equal(read(site["catalogue.json"]).length, 36)
archive("site", site)

const manifest = read(base + "/manuscript/manifest.json")
assert.equal(manifest.summary.errors, 0)
assert.equal(manifest.summary.passed, 4)
assert.equal(manifest.sha256, sha("examples/manuscript.tex"))
const book = {
  "manuscript.tex": "examples/manuscript.tex",
  "manuscript.pdf": base + "/tex/manuscript.pdf",
  "manifest.pdf": base + "/tex/manifest.pdf",
  "NOTICES.txt": site["NOTICES.txt"],
}
const manuscript = ["index.html", "manifest.tex", "manifest.json"]
for (const row of manifest.figures) {
  assert.equal(row.status, "passed")
  assert.equal(row.texSHA256, sha(base + "/manuscript/" + row.tex))
  book[row.id + ".pdf"] = base + "/tex/" + row.id + ".pdf"
  manuscript.push(row.tex, row.original, row.tape)
}
for (const file of manuscript) {
  book[file] = base + "/manuscript/" + file
  assert.equal(sha(book[file]), sha(site["manuscript/" + file]))
}
archive("manuscript", book)

// The shorter visual ZIP has no source tree. Keep the measurements and
// screenshots local, and point its code links at the matching release tag.
const audit = "VISUAL_AUDIT_V2_1.md"
const tagged = "https://github.com/parvardi/lyranim/blob/v" + pkg.version + "/"
const notes = readFileSync("gallery/" + audit, "utf8").replace(
  /\]\((?!https?:|#)([^) ]+)\)/g,
  (_, link) => {
    const url = new URL(link, tagged + "gallery/")
    assert.ok(url.href.startsWith(tagged))
    const file = url.href.slice(tagged.length).split("#")[0]
    assert.ok(lstatSync(file).isFile(), file)
    return "](" + url.href + ")"
  },
)
writeFileSync(join(base, audit), notes)
const review = { [audit]: join(base, audit) }
const sheets = "gallery/renders/reviews/" + gallery + "/"
const { summary, sheets: hashes } = read(sheets + "report.json")
assert.equal(summary.frames, 648)
for (const key of ["overlaps", "clipped", "broken", "contrast", "errors"])
  assert.equal(summary[key], 0)
assert.equal(Object.keys(hashes).length, 24)
review["gallery/report.json"] = sheets + "report.json"
review["gallery/embedded.json"] = "output/v2/embed.json"
review["gallery/contrast.json"] = "output/contrast/report.json"
const embedded = read(review["gallery/embedded.json"]).summary
const contrast = read(review["gallery/contrast.json"]).summary
assert.equal(embedded.bundleSHA256, sha("dist/lyranim-embed.global.js"))
assert.equal(embedded.telemetrySHA256, sha("gallery/renders/telemetry.json"))
for (const result of [embedded, contrast]) {
  assert.equal(result.frames, summary.frames)
  assert.equal(result.errors, 0)
}
assert.equal(embedded.different, 0)
assert.equal(contrast.low, 0)
assert.ok(contrast.samples > 0 && contrast.minContrast >= 4.5)
for (const [id, hash] of Object.entries(hashes)) {
  const file = sheets + id + ".png"
  assert.equal(sha(file), hash)
  review["gallery/" + id + ".png"] = file
}
for (const pass of passes) {
  const root = base + "/visual/" + pass + "/"
  const { results, switches, errors } = read(root + "audit.json")
  review[pass + "/audit.json"] = root + "audit.json"
  if (pass === passes.at(-1)) {
    assert.equal(results.length, 27)
    assert.deepEqual(errors, [])
    assert.equal(switches.length, 6)
    for (const width of [1440, 768, 375])
      for (const theme of ["warm-monograph", "obsidian-cinema"])
        assert.deepEqual(
          switches.find((s) => s.width === width && s.theme === theme),
          { width, theme, passed: 72, failures: [] },
        )
  }
  for (const r of results) {
    const file = r.name + "-" + r.width + ".png"
    assert.equal(sha(root + file), r.sha256)
    review[pass + "/" + file] = root + file
    if (pass === passes.at(-1)) {
      assert.ok(!r.tooWide)
      for (const list of [r.overlaps, r.clipped, r.issues, r.contrast.failures])
        assert.deepEqual(list, [])
      for (const math of r.math)
        for (const key of ["overlaps", "clipped", "broken", "contrast"])
          assert.deepEqual(math[key], [])
    }
  }
}
const matrix = read(base + "/responsive/report.json")
assert.deepEqual(matrix.errors, [])
assert.deepEqual(matrix.issues, [])
assert.equal(matrix.log.flatMap((x) => x.results).length, 576)
assert.equal(matrix.divider.length, 108)
for (const file of ["report.json", ...[320, 375, 768, 1440].map((w) => "gallery-" + w + ".png")])
  review["responsive/" + file] = base + "/responsive/" + file
archive("visual-review", review)

asset(base + "/worksheets/" + name("worksheets", "pdf"))
const print = {
  "report.json": "tmp/pdfs/print-tex/report.json",
  "KaTeX-FONTS.txt": "licenses/KaTeX-FONTS.txt",
}
assert.equal(read(print["report.json"]).pages.length, 36)
for (let i = 1; i <= 36; i++)
  for (const ext of ["tex", "svg"]) {
    const file = String(i).padStart(2, "0") + "." + ext
    print[file] = base + "/worksheets/" + file
  }
archive("worksheets", print)
writeFileSync(
  join(out, "SHA256SUMS"),
  assets
    .sort()
    .map((f) => sha(join(out, f)) + "  " + f + "\n")
    .join(""),
)
console.log(assets.length, "assets plus SHA256SUMS")
console.log(
  execFileSync("shasum", ["-a", "256", "-c", "SHA256SUMS"], { cwd: out, encoding: "utf8" }),
)
