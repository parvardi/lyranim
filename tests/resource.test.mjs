import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import ts from "typescript"
import { decode, encode } from "../scripts/text-resource.mjs"

test("CLI assets • deterministic binary round trips and integrity checks", () => {
  const bytes = Buffer.concat([
    Buffer.from("def π(ε):\n    return 'σ ≠ 0, ∀ 😊'\n".repeat(8)),
    Buffer.from(Array.from({ length: 512 }, (_, i) => i & 255)),
  ])
  assert.deepEqual(decode(encode(Buffer.alloc(0))), Buffer.alloc(0))
  const resource = encode(bytes)
  assert.deepEqual(encode(bytes), resource)
  assert.deepEqual(decode(resource), bytes)
  for (const i of [3, resource.length - 33, resource.length - 1]) {
    const altered = Buffer.from(resource)
    altered[i] ^= 1
    assert.throws(() => decode(altered))
  }
  assert.throws(() => decode(resource.subarray(0, -1)))
  assert.throws(() => decode(Buffer.concat([resource, Buffer.alloc(1)])))
  assert.throws(() => encode(Buffer.alloc(262145)))
  assert.throws(() => decode(Buffer.from([4, 0, 1])))
})

test("CLI assets • restore every byte of the CLI, AST-checked reader and five Studio files", () => {
  const read = (name) => readFileSync("dist/" + name)
  assert.deepEqual(decode(read("manim.py.bin")), read("manim.py"))
  assert.deepEqual(decode(read("commands.bin")), read("commands.js"))
  const studio = read("studio.json")
  const bundled = new Set()
  function visit(n) {
    if (ts.isStringLiteral(n)) bundled.add(n.text)
    else ts.forEachChild(n, visit)
  }
  visit(ts.createSourceFile("commands.js", read("commands.js").toString(), ts.ScriptTarget.ESNext))
  for (const [path, body] of Object.entries(JSON.parse(studio))) {
    assert.ok(bundled.has(path), path)
    assert.ok(bundled.has(body), path + " differs in the packaged CLI")
  }
  assert.deepEqual(
    Object.keys(JSON.parse(studio)),
    ["index.html", "studio.css", "app.js", "worker.js", "sandbox.html"].map(
      (name) => "./studio/" + name,
    ),
  )
  assert.doesNotMatch(
    read("index.js").toString(),
    /commands\.bin|studio\.bin|manim\.py\.bin|node:crypto|node:module/,
  )
})
