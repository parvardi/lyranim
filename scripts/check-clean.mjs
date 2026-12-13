// Rebuild a committed release without untracked files or an ancestor's
// node_modules. Only reads the current tree and an existing tarball.
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { execFileSync, spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import meta from "../package.json" with { type: "json" }

const tarball = "lyranim-" + meta.version + ".tgz"
const release = resolve(process.argv[2] ?? "output/v2/release", tarball)
const original = readFileSync(release)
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
    env: { ...process.env, npm_config_offline: "true", FORCE_COLOR: "0" },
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
  exec(["pkg", "fix"])
  assert.deepEqual(manifests.map(sha), digests)
  const counts = Object.fromEntries(
    [...output.matchAll(/^(?:# |ℹ )(tests|pass|fail|skipped|cancelled|todo) (\d+)$/gm)].map(
      ([, k, n]) => [k, Number(n)],
    ),
  )
  console.log(counts)
  assert.ok(counts.tests >= 500 && counts.tests === counts.pass)
  for (const key of ["fail", "skipped", "cancelled", "todo"]) assert.equal(counts[key], 0)
  exec(["run", "build"])
  const [preview] = JSON.parse(exec(["pack", "--dry-run", "--json"]))
  const [packed] = JSON.parse(exec(["pack", "--json"]))
  assert.deepEqual(preview, packed)
  assert.equal(packed.filename, tarball)
  assert.equal(packed.size, read(tarball).length)
  assert.ok(packed.size < 160000)
  assert.equal(
    packed.integrity,
    "sha512-" + createHash("sha512").update(read(tarball)).digest("base64"),
  )
  console.log(packed.size, "bytes", packed.entryCount, "files")
  let changed = []
  for (const file of [
    tarball,
    "dist/lyranim-embed.global.js",
    "dist/lyranim-gallery-" + meta.version + ".html",
    "dist/reference.txt",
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
