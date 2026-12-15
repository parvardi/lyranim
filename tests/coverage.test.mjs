import { test } from "node:test"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { build } from "esbuild"

test("dialect matrix • replays the motion probes and reference inventory without local TeX", () => {
  const summary = execFileSync(process.execPath, ["scripts/audit-coverage.mjs", "--portable"], {
    encoding: "utf8",
  })
  assert.match(summary, /Manim entries.*PGF\/TikZ libraries.*CTAN targets.*compiler probes/)
})

test("Workers • importing a geometry construction drops specialized dialects and the DOM player", async () => {
  const { outputFiles, metafile } = await build({
    stdin: {
      contents: 'export { symmedianPoint } from "lyranim/geometry"',
      resolveDir: process.cwd(),
    },
    format: "esm",
    platform: "browser",
    bundle: true,
    minify: true,
    write: false,
    metafile: true,
  })
  const script = outputFiles[0].text
  assert.ok(outputFiles[0].contents.byteLength < 4096)
  assert.doesNotMatch(
    script,
    /tkzDefPoint|groupplot|quantikz|katex|document\b|window\b|node:|process\b|from_manim/,
  )
  for (const entry of Object.values(metafile.outputs)) assert.deepEqual(entry.imports, [])
  const { symmedianPoint } = await import("data:text/javascript," + encodeURIComponent(script))
  assert.deepEqual(symmedianPoint([0, 0], [1, 0], [0, 1]), [0.25, 0.25])
})
