// Read every JSON file in the sibling corpus. A catalogue lists chapters in
// its directory and is not itself a playback tape. Do not infer from filenames.
import { globSync, readFileSync } from "node:fs"
import { createHash } from "node:crypto"
import { dirname, join } from "node:path"
import assert from "node:assert/strict"

export function portablePaths(cwd = ".") {
  return globSync("../lyran-ai/portable-tapes/**/*.json", { cwd })
    .sort()
    .map((path) => join(cwd, path))
}

export function portableFiles(paths = portablePaths(), read = readFileSync) {
  const files = [],
    catalogues = [],
    traces = new Map(),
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
    } else if (data.format === 1 && typeof data.version === "string") {
      // The proof trace is a companion to the manifest, never a v6 tape.
      // Validate it even when its name sorts before the catalogue.
      const dir = dirname(path)
      assert.ok(
        !traces.has(dir) &&
          !("blocks" in data) &&
          !("timeline" in data) &&
          /^[\da-f]{64}$/i.test(data.sha256) &&
          typeof data.module === "string" &&
          data.module &&
          ["theorems", "tactics", "states", "kinds", "syntax", "types"].every((k) =>
            Array.isArray(data[k]),
          ),
        "Invalid Lean trace",
      )
      traces.set(dir, { module: data.module, version: data.version, sha256: data.sha256 })
    } else {
      assert.ok(
        !("version" in data) &&
          !("blocks" in data) &&
          !("timeline" in data) &&
          Array.isArray(data.chapters) &&
          data.chapters.length,
        "Unrecognised JSON file in the portable corpus",
      )
      catalogues.push({ ...data, dir: dirname(path) })
    }
  }
  for (const { dir, chapters } of catalogues) {
    for (const { chapterId } of chapters)
      assert.ok(
        chapterId && ids.get(dir)?.has(chapterId),
        "Missing chapter referenced by a catalogue",
      )
  }
  for (const [dir, trace] of traces) {
    const manifest = catalogues.find((c) => c.dir === dir && c.sha256 === trace.sha256)
    assert.ok(
      manifest?.verification?.version === trace.version &&
        manifest.verification.module === trace.module,
      "Lean trace does not match a local catalogue",
    )
  }
  return { files, catalogues: catalogues.length, traces: traces.size, hashes }
}
