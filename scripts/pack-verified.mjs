import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { decode } from "./text-resource.mjs"
import { resolve } from "node:path"
import { createHash } from "node:crypto"
import meta from "../package.json" with { type: "json" }
import { compressPackage } from "./compress-package.mjs"
import { PACKAGE_BUDGET } from "./package-budget.mjs"

const dir = resolve(process.argv[2] ?? "output/v2.1/release")
mkdirSync(dir, { recursive: true })
const result = spawnSync("npm", ["pack", "--json", "--pack-destination", dir], {
  encoding: "utf8",
  timeout: 120000,
})
if (result.error) throw result.error
assert.equal(result.status, 0, result.stderr)
assert.doesNotMatch(result.stdout + result.stderr, /npm warn/i)
const [raw] = JSON.parse(result.stdout)
const bundle = await compressPackage(dir, raw)
assert.equal(bundle.filename, "lyranim-" + meta.version + ".tgz")
const file = readFileSync(resolve(dir, bundle.filename))
assert.equal(bundle.size, file.length)
assert.ok(file.length < PACKAGE_BUDGET, "Packed size " + file.length + " is over budget")
assert.equal(bundle.integrity, "sha512-" + createHash("sha512").update(file).digest("base64"))
const paths = bundle.files.map((f) => f.path)
for (const path of paths)
  assert.match(
    path,
    /^(?:dist\/|licenses\/|README\.md$|LICENSE$|package\.json$|scripts\/cli\.mjs$)/,
  )
for (const path of [
  "dist/index.js",
  "dist/web/index.mjs",
  "dist/cli.js",
  "dist/commands.bin",
  "scripts/cli.mjs",
  "dist/manim.py.bin",
  "dist/capabilities.json",
  "dist/capabilities/index.mjs",
  "dist/capabilities/manifest.js",
])
  assert.ok(paths.includes(path), path)
for (const [encoded, original] of [
  ["commands.bin", "commands.js"],
  ["manim.py.bin", "manim.py"],
]) {
  assert.deepEqual(decode(readFileSync("dist/" + encoded)), readFileSync("dist/" + original))
}
// The release dispatch reports this manifest's schema version downstream.
const caps = JSON.parse(readFileSync("dist/capabilities.json", "utf8"))
assert.equal(caps.schemaVersion, 1)
assert.equal(caps.engineVersion, meta.version)
assert.deepEqual(Object.keys(meta.dependencies), ["katex"])
assert.deepEqual(bundle.bundled, [])
writeFileSync(resolve(dir, "npm-pack.json"), JSON.stringify(bundle, null, 2) + "\n")
console.log(
  bundle.filename,
  file.length + " bytes,",
  paths.length + " files, katex only, no npm pack warnings",
  bundle.integrity,
)
