// Read every JSON file in the sibling corpus. A catalogue lists chapters in
// its directory and is not itself a playback tape. Do not infer from filenames.
import { globSync, readFileSync } from "node:fs"
import { createHash } from "node:crypto"
import { dirname } from "node:path"
import assert from "node:assert/strict"

export function portableFiles(
  paths = globSync("../lyran-ai/portable-tapes/**/*.json").sort(),
  read = readFileSync,
) {
  const files = [],
    catalogues = [],
    ids = new Map(),
    hashes = new Map()
  for (const path of paths) {
    const bytes = read(path)
    const data = JSON.parse(bytes)
    hashes.set(path, createHash("sha256").update(bytes).digest("hex"))
    if (data.version === 6) {
      files.push(path)
      const dir = dirname(path)
      if (!ids.has(dir)) ids.set(dir, new Set())
      ids.get(dir).add(data.chapterId)
    } else {
      assert.ok(
        !("version" in data) &&
          !("blocks" in data) &&
          !("timeline" in data) &&
          Array.isArray(data.chapters) &&
          data.chapters.length,
        "Unrecognised JSON file in the portable corpus",
      )
      catalogues.push({ dir: dirname(path), chapters: data.chapters })
    }
  }
  for (const { dir, chapters } of catalogues) {
    for (const { chapterId } of chapters)
      assert.ok(
        chapterId && ids.get(dir)?.has(chapterId),
        "Missing chapter referenced by a catalogue",
      )
  }
  return { files, catalogues: catalogues.length, hashes }
}
