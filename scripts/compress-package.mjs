// npm's file selection, tar headers, file modes and contents are authoritative.
// Only change the gzip encoding. Verify both streams and recompute npm's two
// compressed-content digests before exposing a candidate to any consumer.
import { gunzipSync } from "node:zlib"
import { createHash } from "node:crypto"
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import assert from "node:assert/strict"
import { PACKAGE_BUDGET } from "./package-budget.mjs"

function identity(data) {
  return {
    size: data.length,
    integrity: "sha512-" + createHash("sha512").update(data).digest("base64"),
    shasum: createHash("sha1").update(data).digest("hex"),
  }
}

export async function compressPackage(dir, bundle) {
  const path = join(dir, bundle.filename)
  const original = readFileSync(path)
  for (const [k, v] of Object.entries(identity(original))) assert.equal(bundle[k], v, k)
  const tar = gunzipSync(original)
  const { gzipAsync } = await import("@gfx/zopfli")
  const packed = Buffer.from(await gzipAsync(tar, { numiterations: 40, blocksplittingmax: 64 }))
  assert.ok(gunzipSync(packed).equals(tar), "Recompression changed tar contents")
  assert.ok(packed.length < PACKAGE_BUDGET, "Packed size " + packed.length + " is over budget")
  writeFileSync(path, packed)
  assert.ok(readFileSync(path).equals(packed))
  return { ...bundle, ...identity(packed) }
}
