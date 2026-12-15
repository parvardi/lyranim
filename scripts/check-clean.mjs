// Rebuild a committed release without untracked files or an ancestor's
// node_modules. Read the release and any optional chapter JSON in place.
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { execFileSync, spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import meta from "../package.json" with { type: "json" }
import { gunzipSync } from "node:zlib"
import { PACKAGE_BUDGET } from "./package-budget.mjs"
import { portableFiles } from "./portable-files.mjs"

const tarball = "lyranim-" + meta.version + ".tgz"
const release = resolve(process.argv[2] ?? "output/v2.1/release", tarball)
const review = process.argv[3] === "--review" ? (process.argv[4] ?? "current") : null
if (process.argv[3]) assert.ok(review && /^[\w-]+$/.test(review), "Use --review <pass-name>")
const original = readFileSync(release)
const corpus = portableFiles()
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex")
const dir = mkdtempSync(join(tmpdir(), "lyranim-source-"))
const read = (file) => readFileSync(join(dir, file))
const sha = (file) => hash(read(file))
const exec = (args) => {
  console.log("npm", ...args)
  const result = spawnSync("npm", args, {
    cwd: dir,
    timeout: 900000,
    encoding: "utf8",
    maxBuffer: 16000000,
    env: {
      ...process.env,
      npm_config_offline: "true",
      FORCE_COLOR: "0",
      // Only the compatibility test reads external JSON. Keep both the
      // archived source and its installed dependencies self-contained.
      ...(args[0] === "test"
        ? {
            LYRANIM_TEST_ROOT: process.cwd(),
            LYRANIM_TEST_CHAPTERS: String(corpus.files.length),
          }
        : {}),
      ...(review ? { LYRANIM_PASS: review } : {}),
    },
  })
  if (result.error) throw result.error
  if (result.status !== 0) {
    console.error(result.stdout.slice(-5000), result.stderr.slice(-2000))
    throw Error("npm " + args[0] + " exited with status " + result.status)
  }
  if (args[0] === "pkg" || args[0] === "pack")
    assert.doesNotMatch(result.stdout + result.stderr, /npm warn/i)
  return result.stdout
}
try {
  const rev = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim()
  const archive = join(dir, "source.tar")
  execFileSync("git", ["archive", "--format=tar", "-o", archive, rev])
  execFileSync("tar", ["-xf", archive, "-C", dir])
  console.log(rev, process.version, exec(["--version"]).trim())
  const manifests = ["package.json", "package-lock.json"]
  const digests = manifests.map(sha)
  exec(["ci", "--no-audit", "--no-fund"])
  // Check on a fresh tree before compilation can disguise a missing CLI entry.
  exec(["pkg", "fix"])
  assert.deepEqual(manifests.map(sha), digests)
  const output = exec(["test"])
  assert.deepEqual(portableFiles().hashes, corpus.hashes, "Portable corpus changed")
  console.log(
    "Verified the bundled v6 example and",
    corpus.files.length,
    "external chapters in place",
  )
  exec(["pkg", "fix"])
  assert.deepEqual(manifests.map(sha), digests)
  const counts = Object.fromEntries(
    [...output.matchAll(/^(?:# |ℹ )(tests|pass|fail|skipped|cancelled|todo) (\d+)$/gm)].map(
      ([, k, n]) => [k, Number(n)],
    ),
  )
  console.log(counts)
  assert.ok(counts.tests >= 1457 && counts.tests === counts.pass)
  for (const key of ["fail", "skipped", "cancelled", "todo"]) assert.equal(counts[key], 0)
  exec(["run", "test:python"])
  if (review) {
    const preview = sha("gallery/public/previews.webp")
    const rendered = exec(["run", "render:gallery"])
    console.log(rendered.trim().split("\n").at(-1))
    assert.equal(sha("gallery/public/previews.webp"), preview, "Changed gallery previews")
    const root = "gallery/renders"
    const differences = []
    const names = readdirSync(join(dir, root), { recursive: true, withFileTypes: true })
      .filter((f) => f.isFile())
      .map((f) => join(f.parentPath, f.name).slice(dir.length + 1))
    // Each study has 18 themed PNGs, nine original-theme duplicates, a
    // JSON tape, three contact sheets and a strip. Also 24 review sheets
    // plus the aggregate report and the master measurements.
    assert.equal(names.length, 36 * 32 + 26)
    for (const name of names) {
      const actual = sha(name),
        expected = hash(readFileSync(name))
      if (actual !== expected) differences.push({ name, expected, actual })
    }
    assert.deepEqual(differences, [])
    console.log(names.length, "identical render files and matching preview sprite")
    const run = (...args) =>
      execFileSync(process.execPath, args, { cwd: dir, encoding: "utf8", timeout: 240000 })
    run("scripts/review.mjs", review)
    console.log(run("scripts/check-review.mjs").trim())
    const ink = JSON.parse(run("scripts/check-ink.mjs"))
    assert.equal(ink.sha256, sha("dist/index.js"))
    assert.equal(ink.checks.length, 12)
    console.log("Ink checks passed for", ink.checks.length, "routes and easings plus the pole")
  }
  exec(["run", "build"])
  const [preview] = JSON.parse(exec(["pack", "--dry-run", "--json"]))
  const [raw] = JSON.parse(exec(["pack", "--json"]))
  assert.deepEqual(preview, raw)
  const tar = gunzipSync(read(tarball))
  exec(["run", "pack:verified", "--", "."])
  const packed = JSON.parse(read("npm-pack.json"))
  assert.ok(gunzipSync(read(tarball)).equals(tar))
  assert.deepEqual(packed.files, raw.files)
  assert.equal(packed.filename, tarball)
  assert.equal(packed.size, read(tarball).length)
  assert.ok(packed.size < PACKAGE_BUDGET)
  assert.equal(
    packed.integrity,
    "sha512-" + createHash("sha512").update(read(tarball)).digest("base64"),
  )
  console.log(packed.size, "bytes", packed.entryCount, "files")
  let changed = []
  for (const file of [
    tarball,
    "dist/lyranim-embed.global.js",
    "dist/lyranim-autoload.global.js",
    "dist/lyranim-gallery-" + meta.version + ".html",
    "dist/reference.txt",
    "site/dist/index.html",
    "site/dist/embed.html",
    "site/dist/catalogue.json",
    "site/dist/manuscript/index.html",
  ]) {
    const expected = hash(file === tarball ? original : readFileSync(file))
    const actual = sha(file)
    if (actual !== expected) changed.push({ file, expected, actual })
    console.log(actual, file)
  }
  assert.deepEqual(changed, [])
  console.log(exec(["run", "check:package", "--", tarball]).trim())
  assert.deepEqual(manifests.map(sha), digests)
  console.log("Clean rebuild matches the release.")
} finally {
  rmSync(dir, { force: true, recursive: true })
}
