import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { copyReviewSources } from "../scripts/review.mjs"

test("offline review includes the Lean notebook and transitive documentation links", (t) => {
  const root = mkdtempSync(join(tmpdir(), "lyranim-review-"))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const files = copyReviewSources(root)
  assert.equal(new Set(files).size, files.length)
  for (const dir of ["tests/tikz-v22", "tests/tikz-v23"]) {
    const { points } = JSON.parse(readFileSync(join(dir, "native.json"), "utf8"))
    const inputs = Object.keys(points).map((name) => dir + "/" + name)
    assert.deepEqual(
      files.filter((path) => path.startsWith(dir + "/") && path.endsWith(".tex")).sort(),
      inputs.sort(),
    )
  }
  for (const path of [
    "examples/notebooks/09-lean-calc-chain.ipynb",
    "docs/DIALECT_COVERAGE.md",
    "gallery/VISUAL_AUDIT_V2_3.md",
    "scripts/check-starter.mjs",
    "scripts/check-workerd.mjs",
    "tests/portable-v6.json",
    "tests/tikz-v22/23-cube.tex",
    "tests/tikz-v23/03-secant.tex",
    "examples/water.pdb",
  ]) {
    assert.ok(files.includes(path), path)
    assert.deepEqual(readFileSync(join(root, path)), readFileSync(path))
  }
})
