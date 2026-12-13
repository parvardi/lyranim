// A local, read-only index for the rendered evidence. Its inputs are already
// measured. No HTTP server, tape execution, re-rendering or canvas access.
import { readFileSync, writeFileSync, mkdirSync, readdirSync, copyFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import assert from "node:assert/strict"

export const checkpoints = [10, 15, 30, 45, 50, 70, 75, 90, 100]
export const colors = ["obsidian-cinema", "warm-monograph"]

export function reviewIndex(root, passes) {
  assert.ok(passes.length && passes.every((p) => /^[\w-]+$/.test(p)))
  const revisions = passes.map((p) =>
    JSON.parse(readFileSync(join(root, "reviews", p, "report.json"), "utf8")),
  )
  const release = revisions.at(-1)
  assert.equal(release.reports.length, 36)
  const ids = new Map()
  const series = revisions.map(({ reports, summary }, index) => {
    assert.equal(reports.length, 36)
    assert.equal(summary.frames, 648)
    const frames = reports.flatMap(({ id, themes }, i) => {
      assert.equal(id, String(i + 1).padStart(2, "0"))
      return colors.flatMap((theme) => {
        assert.deepEqual(
          themes[theme].map((f) => Math.round(100 * f.at)),
          checkpoints,
        )
        return themes[theme].map((f) => {
          assert.match(f.sha256, /^[\da-f]{64}$/)
          if (!ids.has(f.sha256)) ids.set(f.sha256, ids.size)
          const flags = f.overlaps.length + f.clipped.length + f.broken.length + f.contrast.length
          return [ids.get(f.sha256), f.boxes.length, f.minContrast, flags]
        })
      })
    })
    return { pass: passes[index], frames, summary }
  })
  const records = {
    series,
    checkpoints,
    colors,
    studies: release.reports.map(({ id, title, themes }) => ({
      id,
      title,
      boxes: colors.flatMap((theme) => themes[theme].map((f) => f.boxes)),
    })),
  }
  const template = readFileSync(new URL("./review.html", import.meta.url), "utf8")
  const marker = '"__RECORDS__"'
  assert.equal(template.split(marker).length, 2)
  const html = template.replace(marker, () => JSON.stringify(records).replaceAll("<", "\\u003c"))
  const files = ["index.html"]
  writeFileSync(join(root, "index.html"), html)
  // Preserve relative links in the audit notes inside the archive.
  for (const file of [
    "gallery/VISUAL_AUDIT_V2.md",
    ...readdirSync("gallery/performance")
      .filter((f) => /^[\w-]+\.(md|txt|json)$/.test(f))
      .map((f) => "gallery/performance/" + f),
    "docs/SPATIAL.md",
    "docs/MOTION.md",
    "docs/STUDIO.md",
    "docs/TIKZ.md",
    "docs/seam.png",
    "docs/arrows.png",
    "docs/arrowproof.png",
    "examples/chase.tex",
    "examples/bell.tex",
    "examples/projection.tex",
    "tests/tex-motion.test.mjs",
    "tests/proof.test.mjs",
    "tests/arrows.test.mjs",
  ]) {
    const dest = join(root, file)
    mkdirSync(dirname(dest), { recursive: true })
    copyFileSync(file, dest)
    files.push(file)
  }
  return files
}
if (resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const names = process.argv.slice(2)
  const files = reviewIndex("gallery/renders", names.length ? names : ["current"])
  console.log("gallery/renders/index.html and", files.length - 1, "supporting files")
}
