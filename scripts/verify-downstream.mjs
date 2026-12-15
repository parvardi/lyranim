// Verify a candidate tarball against Lyran.AI without touching Lyran.AI.
//
//   npm run verify:downstream [-- --lyran-ai <dir>] [--tarball <file>] [--keep] [--require]
//
// 1. Pack this checkout (or take --tarball) into an OS temp directory.
// 2. Copy the Lyran.AI sources into a temp harness. Large read-only data
//    folders are symlinked. Every dependency except lyranim is a symlink
//    into the source node_modules. The candidate is extracted in place of
//    lyranim, so imports of "lyranim" resolve only to the candidate. The
//    harness copies of package.json and package-lock.json pin the installed
//    build, as a sync to that version would.
// 3. Run the Lyran.AI type check, its tests that import lyranim, and a
//    candidate contract test (capabilities, adapter, permalink codec).
// 4. Re-run any failing step against the published lyranim to separate
//    regressions from failures that already exist downstream.
//
// The source checkout is read only. Its git status and installed lyranim
// are fingerprinted before and after, and a change fails the run.
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  unlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { createHash } from "node:crypto"
import { homedir, tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { compressPackage } from "./compress-package.mjs"
import { spawnSync } from "node:child_process"

const args = process.argv.slice(2)
const flag = (name) => args.includes(name)
const option = (name) => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : undefined
}
const source = resolve(
  option("--lyran-ai") ?? process.env.LYRAN_AI_DIR ?? join(homedir(), "dev/lyran-ai"),
)
const here = process.cwd()
const meta = JSON.parse(readFileSync("package.json", "utf8"))
const report = {
  candidate: { name: meta.name, version: meta.version },
  source,
  steps: [],
  regressions: 0,
  preExisting: 0,
}
const log = (...x) => console.error("[verify:downstream]", ...x)

if (!existsSync(join(source, "package.json")) || !existsSync(join(source, "node_modules"))) {
  const message = "Lyran.AI checkout with node_modules not found at " + source
  if (flag("--require")) throw Error(message)
  log(message + ". Skipping.")
  console.log(JSON.stringify({ ...report, skipped: message }, null, 2))
  process.exit(0)
}
if (resolve(source) === here || here.startsWith(resolve(source) + "/"))
  throw Error("Run from the lyranim checkout, not inside Lyran.AI")

function run(cmd, argv, cwd, timeout = 900000) {
  const started = Date.now()
  const r = spawnSync(cmd, argv, {
    cwd,
    encoding: "utf8",
    timeout,
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, CI: "1", FORCE_COLOR: "0", NODE_OPTIONS: "" },
  })
  return {
    ok: r.status === 0,
    status: r.status,
    seconds: +((Date.now() - started) / 1000).toFixed(1),
    output: ((r.stdout ?? "") + (r.stderr ?? "") + (r.error ? String(r.error) : "")).trim(),
  }
}
const sha = (file) => createHash("sha256").update(readFileSync(file)).digest("hex")
function fingerprint() {
  const git = existsSync(join(source, ".git"))
    ? run("git", ["status", "--porcelain=v1", "--untracked-files=no"], source).output
    : ""
  const pkg = join(source, "node_modules/lyranim/package.json")
  return {
    git,
    lyranim: existsSync(pkg)
      ? sha(pkg) + sha(join(source, "node_modules/lyranim/dist/index.js"))
      : "",
  }
}
// Links into the source tree are removed with unlink, never recursively.
const links = []
function link(from, to) {
  symlinkSync(from, to)
  links.push(to)
}
function clear(path) {
  if (!existsSync(path) && !lstatSafe(path)) return
  if (lstatSync(path).isSymbolicLink()) unlinkSync(path)
  else rmSync(path, { recursive: true, force: true })
}
function lstatSafe(path) {
  try {
    return lstatSync(path)
  } catch {
    return undefined
  }
}
const before = fingerprint()
const work = mkdtempSync(join(tmpdir(), "lyranim-downstream-"))
const harness = join(work, "lyran-ai")
let failed = false
try {
  // 1. Candidate tarball
  let tarball = option("--tarball") && resolve(option("--tarball"))
  if (!tarball) {
    const compiled = run("npm", ["run", "compile"], here)
    if (!compiled.ok) throw Error("Compile failed\n" + compiled.output.slice(-4000))
    const packed = run(
      "npm",
      ["pack", "--json", "--ignore-scripts", "--pack-destination", work],
      here,
    )
    if (!packed.ok) throw Error("npm pack failed\n" + packed.output)
    const [raw] = JSON.parse(packed.output.slice(packed.output.indexOf("[")))
    tarball = join(work, (await compressPackage(work, raw)).filename)
  }
  const bytes = readFileSync(tarball).length
  report.candidate.tarball = { bytes, sha256: sha(tarball) }
  log("Candidate", tarball, bytes, "bytes")

  // 2. Harness. Sources are copied. Large data folders are linked read only.
  const skip = new Set([
    ".git",
    ".claude",
    ".next",
    ".wrangler",
    ".vinext",
    ".sites-runtime",
    "node_modules",
    "dist",
    "work",
    "tsconfig.tsbuildinfo",
  ])
  const linked = new Set(["portable-tapes", "drizzle", "audit"])
  mkdirSync(harness)
  for (const name of readdirSync(source)) {
    const from = join(source, name),
      to = join(harness, name)
    if (skip.has(name)) continue
    if (linked.has(name)) link(from, to)
    else cpSync(from, to, { recursive: true, verbatimSymlinks: true })
  }
  const modules = join(harness, "node_modules")
  mkdirSync(modules)
  const sourceModules = join(source, "node_modules")
  for (const name of readdirSync(sourceModules)) {
    if (name === "lyranim" || name === ".bin" || name.startsWith(".")) continue
    const from = join(sourceModules, name)
    if (name.startsWith("@") && lstatSync(from).isDirectory()) {
      mkdirSync(join(modules, name))
      for (const sub of readdirSync(from)) link(join(from, sub), join(modules, name, sub))
    } else link(from, join(modules, name))
  }
  // Lyran.AI pins lyranim exactly and tests that the install matches its
  // package.json and lockfile. Model the upgrade under test: the harness copies
  // (never the source) pin whichever build is installed, as a sync would.
  const manifests = ["package.json", "package-lock.json"].filter((f) => existsSync(join(source, f)))
  const original = Object.fromEntries(
    manifests.map((f) => [f, readFileSync(join(source, f), "utf8")]),
  )
  const pin = (version, integrity) => {
    if (original["package.json"]) {
      const pkg = JSON.parse(original["package.json"])
      if (pkg.dependencies?.lyranim) pkg.dependencies.lyranim = version
      writeFileSync(join(harness, "package.json"), JSON.stringify(pkg, null, 2) + "\n")
    }
    if (original["package-lock.json"]) {
      const lock = JSON.parse(original["package-lock.json"])
      const root = lock.packages?.[""]?.dependencies
      if (root?.lyranim) root.lyranim = version
      const entry = lock.packages?.["node_modules/lyranim"]
      if (entry)
        Object.assign(entry, {
          version,
          resolved: "https://registry.npmjs.org/lyranim/-/lyranim-" + version + ".tgz",
          integrity,
        })
      writeFileSync(join(harness, "package-lock.json"), JSON.stringify(lock, null, 2) + "\n")
    }
  }
  const integrity = "sha512-" + createHash("sha512").update(readFileSync(tarball)).digest("base64")
  const installCandidate = () => {
    clear(join(modules, "lyranim"))
    mkdirSync(join(modules, "lyranim"))
    const x = run(
      "tar",
      ["-xzf", tarball, "-C", join(modules, "lyranim"), "--strip-components", "1"],
      work,
    )
    if (!x.ok) throw Error("Could not extract candidate\n" + x.output)
    pin(JSON.parse(readFileSync(join(modules, "lyranim/package.json"), "utf8")).version, integrity)
  }
  const installPublished = () => {
    clear(join(modules, "lyranim"))
    link(join(sourceModules, "lyranim"), join(modules, "lyranim"))
    for (const f of manifests) writeFileSync(join(harness, f), original[f])
  }
  installCandidate()
  const installed = JSON.parse(readFileSync(join(modules, "lyranim/package.json"), "utf8"))
  if (installed.version !== meta.version) throw Error("Candidate version mismatch")
  if (!option("--tarball") && sha(join(modules, "lyranim/dist/index.js")) !== sha("dist/index.js"))
    throw Error("Candidate runtime differs from this checkout's dist/index.js")
  report.published = JSON.parse(
    readFileSync(join(sourceModules, "lyranim/package.json"), "utf8"),
  ).version

  // 3. Candidate contract test, written into the harness copy only.
  const contract = String.raw`
import test from "node:test"
import assert from "node:assert/strict"
import { readdirSync, readFileSync, statSync } from "node:fs"
import { inflateSync } from "node:zlib"
import * as L from "lyranim"
import { LYRANIM_CAPABILITIES as C, capabilityExports } from "lyranim/capabilities"
import json from "lyranim/capabilities.json" with { type: "json" }
const pkg = JSON.parse(readFileSync("node_modules/lyranim/package.json", "utf8"))

test("candidate • capability manifest", async () => {
  assert.deepEqual(json, C)
  assert.equal(C.schemaVersion, 1)
  assert.equal(C.engineVersion, pkg.version)
  assert.equal(C.permalinkCodecVersion, 1)
  for (const [spec, names] of Object.entries(capabilityExports())) {
    if (spec === "lyranim/capabilities") continue
    const mod = await import(spec)
    for (const n of names) assert.ok(n in mod, spec + " " + n)
    for (const n of names) assert.equal(mod[n], L[n], "root identity " + n)
  }
  for (const t of C.mcpToolSchemas) assert.equal(typeof L[t.export], "function", t.name)
})

function* tapes(dir, depth = 0) {
  for (const name of readdirSync(dir).sort()) {
    const p = dir + "/" + name
    if (statSync(p).isDirectory()) { if (depth < 3) yield* tapes(p, depth + 1) }
    else if (name.endsWith(".json")) yield p
  }
}
test("candidate • v6 adapter and permalink codec on Lyran.AI tapes", async () => {
  let n = 0
  for (const file of tapes("portable-tapes")) {
    const v6 = JSON.parse(readFileSync(file, "utf8"))
    if (v6?.version !== 6 || !Array.isArray(v6.blocks)) continue
    const tape = L.parseTape(L.adaptTape(v6))
    assert.equal(tape.version, 1)
    const view = { time: Math.min(1, tape.duration), theme: "warm-monograph", mode: "cinema" }
    const hash = await L.encodeScene(tape, view)
    assert.ok(hash.startsWith(C.permalinkCodec.prefix))
    const raw = inflateSync(Buffer.from(hash.slice(C.permalinkCodec.prefix.length), "base64url"))
    assert.ok(raw.length <= C.permalinkCodec.maxInflatedBytes)
    for (const k of Object.keys(JSON.parse(raw))) assert.ok(C.permalinkCodec.fields.includes(k), k)
    const back = await L.decodeScene(hash)
    assert.deepEqual(back.tape, JSON.parse(JSON.stringify(tape)))
    if (++n >= 12) break
  }
  assert.ok(n > 0, "No v6 tapes found")
})
`
  mkdirSync(join(harness, "tests"), { recursive: true })
  writeFileSync(join(harness, "tests/lyranim-candidate.test.mjs"), contract)

  const tsc = join(sourceModules, "typescript/bin/tsc")
  const tests = readdirSync(join(harness, "tests"))
    .filter((f) => f.endsWith(".test.mjs"))
    .filter((f) => readFileSync(join(harness, "tests", f), "utf8").includes("lyranim"))
    .sort()
  const steps = [
    {
      name: "typecheck",
      cmd: process.execPath,
      argv: [tsc, "--noEmit", "-p", "tsconfig.json", "--incremental", "false"],
    },
    ...tests.map((f) => ({
      name: "test " + f,
      cmd: process.execPath,
      argv: ["--experimental-strip-types", "--test", "--test-concurrency=1", "tests/" + f],
      candidateOnly: f === "lyranim-candidate.test.mjs",
    })),
  ]
  for (const step of steps) {
    const r = run(step.cmd, step.argv, harness)
    const entry = { name: step.name, ok: r.ok, seconds: r.seconds }
    if (!r.ok) {
      entry.output = r.output.slice(-3000)
      if (step.candidateOnly) entry.classification = "regression"
      else {
        installPublished()
        const b = run(step.cmd, step.argv, harness)
        installCandidate()
        entry.baseline = { ok: b.ok, seconds: b.seconds }
        entry.classification = b.ok ? "regression" : "pre-existing"
      }
      if (entry.classification === "regression") report.regressions++
      else report.preExisting++
    }
    report.steps.push(entry)
    log(
      (r.ok ? "PASS " : "FAIL ") +
        step.name +
        " (" +
        r.seconds +
        "s)" +
        (entry.classification ? " — " + entry.classification : ""),
    )
  }
} catch (error) {
  failed = true
  report.error = String(error?.stack ?? error)
} finally {
  const after = fingerprint()
  // The installed package is only reachable through our links, so a change
  // there is ours and fails the run. Git status can also change because
  // someone is working in the checkout, so report it without failing.
  report.sourceUnchanged = after.lyranim === before.lyranim
  if (after.git !== before.git) report.sourceGitStatusChangedDuringRun = true
  if (!report.sourceUnchanged) failed = true
  if (flag("--keep")) report.harness = harness
  else {
    for (const path of links) if (lstatSafe(path)?.isSymbolicLink()) unlinkSync(path)
    rmSync(work, { recursive: true, force: true })
  }
}
report.ok = !failed && report.regressions === 0
mkdirSync("output/verify-downstream", { recursive: true })
writeFileSync("output/verify-downstream/report.json", JSON.stringify(report, null, 2) + "\n")
console.log(
  JSON.stringify({ ...report, steps: report.steps.map(({ output, ...s }) => s) }, null, 2),
)
if (!report.ok) process.exit(1)
