import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createHash } from "node:crypto"
import { fromLyranV6, parseTape } from "lyranim"
import { portableFiles, portablePaths } from "../scripts/portable-files.mjs"
import exportsV1 from "./v1-exports.json" with { type: "json" }

// Captured from the unmodified, compiled v1.0.0 tag, including secondary entry points.
for (const [specifier, keys] of Object.entries(exportsV1))
  test("v1 imports • " + specifier, async () => {
    const module = await import(specifier)
    for (const key of keys) assert.ok(Object.hasOwn(module, key), key)
  })

test("v1 stylesheet resolves", () =>
  assert.match(import.meta.resolve("lyranim/style.css"), /style\.css$/))

// The checked-in example exercises the adapter even in a standalone checkout.
// A clean rebuild also reads every chapter at the original location in place.
test("portable tapes • load every chapter without writing to the source tree", () => {
  const { files } = portableFiles([
    "tests/portable-v6.json",
    ...portablePaths(process.env.LYRANIM_TEST_ROOT),
  ])
  assert.equal(files[0], "tests/portable-v6.json")
  const expected = process.env.LYRANIM_TEST_CHAPTERS
  if (expected !== undefined) assert.equal(files.length, 1 + Number(expected))
  const hash = (bytes) => createHash("sha256").update(bytes).digest("hex")
  for (const path of files) {
    const bytes = readFileSync(path)
    const raw = JSON.parse(bytes)
    const t = parseTape(JSON.stringify(fromLyranV6(raw)))
    assert.deepEqual(t.cues, raw.timeline)
    assert.deepEqual(t.metadata.continuity, raw.continuity)
    for (const key of ["grounding", "lean", "anchors", "chapterId"])
      assert.deepEqual(t.metadata[key], raw[key])
    assert.equal(t.duration, raw.durationMs / 1000)
    assert.equal(t.source, raw.source)
    assert.equal(t.title, raw.title)
    assert.deepEqual(
      t.blocks.map((b) => b.items[0].block),
      raw.blocks,
    )
    assert.deepEqual(
      t.blocks.map((b) => b.lines),
      raw.blocks.map((b) => b.lines),
    )
    assert.deepEqual(t.strokes, raw.strokes)
    for (const block of t.blocks) {
      const cue = raw.timeline.find((c) => c.blockId === block.id && c.action === "reveal_block")
      assert.equal(block.start, cue.tStartMs / 1000)
    }
    assert.deepEqual(
      t.blocks.map((b) => b.id),
      raw.blocks.map((b) => b.id),
    )
    assert.equal(hash(bytes), hash(readFileSync(path)))
  }
})

const chapter = { version: 6, chapterId: "a" }
const catalogue = { chapters: [{ chapterId: "a" }] }
const inventory = (tree) => portableFiles(Object.keys(tree), (name) => JSON.stringify(tree[name]))
test("portable inventory • chapters can have non-numeric names", () => {
  const { files, catalogues, hashes } = inventory({
    "set/z.json": chapter,
    "set/0.json": catalogue,
  })
  assert.deepEqual(files, ["set/z.json"])
  assert.equal(catalogues, 1)
  assert.equal(hashes.size, 2)
})
test("portable inventory • each catalogue reference resolves locally", () => {
  assert.throws(
    () => inventory({ "set/b.json": chapter, "other/index.json": catalogue }),
    /Missing chapter/,
  )
})
test("portable inventory • unknown or incomplete tapes fail the gate", () => {
  for (const bad of [
    { ...catalogue, blocks: [] },
    { ...catalogue, version: 7 },
    { timeline: [] },
    {},
  ])
    assert.throws(
      () => inventory({ "set/a.json": chapter, "set/b.json": bad }),
      /Unrecognised JSON/,
    )
})
