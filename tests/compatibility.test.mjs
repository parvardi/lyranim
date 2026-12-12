import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createHash } from "node:crypto"
import { fromLyranV6, parseTape } from "lyranim"
import { globSync } from "node:fs"
import exportsV1 from "./v1-exports.json" with { type: "json" }

// Captured from the unmodified, compiled v1.0.0 tag, including secondary entry points.
for (const [specifier, keys] of Object.entries(exportsV1))
  test("v1 imports • " + specifier, async () => {
    const module = await import(specifier)
    for (const key of keys) assert.ok(Object.hasOwn(module, key), key)
  })

test("v1 stylesheet resolves", () =>
  assert.match(import.meta.resolve("lyranim/style.css"), /style\.css$/))

// A public checkout can run independently. When present, exercise every chapter in place.
// npm run bridge also uses the sibling's parser, browser and independent TikZ implementation.
const files = globSync("../lyran-ai/portable-tapes/**/[0-9]*.json").sort()
if (files.length)
  test("portable tapes • load every chapter without writing to the source tree", () => {
    const hash = (bytes) => createHash("sha256").update(bytes).digest("hex")
    for (const path of files) {
      const bytes = readFileSync(path)
      const raw = JSON.parse(bytes)
      const t = parseTape(JSON.stringify(fromLyranV6(raw)))
      assert.deepEqual(t.cues, raw.timeline)
      assert.deepEqual(t.metadata.continuity, raw.continuity)
      assert.deepEqual(t.strokes, raw.strokes)
      assert.deepEqual(
        t.blocks.map((b) => b.id),
        raw.blocks.map((b) => b.id),
      )
      assert.equal(hash(bytes), hash(readFileSync(path)))
    }
  })
