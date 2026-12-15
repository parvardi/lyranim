// A local, read-only index for the rendered evidence. Its inputs are already
// measured. No HTTP server, tape execution, re-rendering or canvas access.
import { readFileSync, writeFileSync, mkdirSync, readdirSync, copyFileSync } from "node:fs"
import { dirname, join, posix, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import assert from "node:assert/strict"

export const checkpoints = [10, 15, 30, 45, 50, 70, 75, 90, 100]
export const colors = ["obsidian-cinema", "warm-monograph"]

/** Recompute the review positions before presenting any film measurements. */
export function filmData(record, playback) {
  const { delta, centers, unchanged, width, height } = record
  assert.equal(record.id, playback.id)
  assert.equal(record.title, playback.title)
  assert.equal(record.videoSHA256, playback.videoSHA256)
  assert.deepEqual([width, height], [480, 270])
  assert.equal(delta.length, 600)
  assert.equal(delta[0], 0)
  assert.ok(delta.every((v) => Number.isInteger(v) && v >= 0 && v <= 255 * width * height))
  assert.equal(playback.frames.length, 600)
  assert.equal(playback.scores.length, 600)
  const expected = playback.frames.flatMap((frame, i) =>
    i && frame.sha256 === playback.frames[i - 1].sha256 ? [i] : [],
  )
  assert.deepEqual(unchanged, expected)
  const changes = delta.slice(2, -1).map((v, i) => v - (delta[i + 1] + delta[i + 3]) / 2)
  assert.deepEqual(centers, [
    delta.indexOf(Math.max(...delta)),
    2 + changes.indexOf(Math.max(...changes)),
    playback.scores.indexOf(Math.min(...playback.scores)),
  ])
  const scores = centers.map((i) => {
    const start = Math.max(0, Math.min(597, i - 1))
    return playback.scores.slice(start, start + 3)
  })
  return { delta, centers, scores, theme: playback.theme }
}
// The full offline review and the shorter visual ZIP use the same allowlist.
export function reviewSources() {
  return [
    "gallery/VISUAL_AUDIT_V2.md",
    "gallery/VISUAL_AUDIT_V2_1.md",
    "gallery/VISUAL_AUDIT_V2_3.md",
    "docs/API.md",
    "docs/CAPABILITIES.md",
    "docs/DIALECT_COVERAGE.md",
    "docs/PROOF.md",
    "docs/SCIENCE.md",
    "docs/cookbook/manim-migration.md",
    "examples/theorem-stage.mjs",
    "examples/manim-measurements.mjs",
    "examples/manim-lens.py",
    "examples/notebooks/09-lean-calc-chain.ipynb",
    "examples/perovskite.cif",
    "examples/water.pdb",
    "python/lyranim/_manim.py",
    "scripts/audit-coverage.mjs",
    "scripts/coverage-manim.py",
    "scripts/check-templates.mjs",
    "scripts/check-workerd.mjs",
    "scripts/check-wheel-wasm.mjs",
    "scripts/check-sdk-pair.py",
    "scripts/check-starter.py",
    "scripts/check-starter.mjs",
    "scripts/check-tikz-v22.mjs",
    "scripts/check-tikz-v23.mjs",
    "scripts/pgf-probe.mjs",
    "src/models.ts",
    "src/showcase/index.ts",
    "src/tape.ts",
    "tests/v2-exports.json",
    "tests/coverage-tex.json",
    "tests/portable-v6.json",
    "tests/tikz-v23/fixtures.mjs",
    // Only include named inputs from the two native reference manifests.
    ...["tests/tikz-v22", "tests/tikz-v23"].flatMap((dir) => {
      const manifest = dir + "/native.json"
      const { points } = JSON.parse(readFileSync(manifest, "utf8"))
      const inputs = Object.keys(points).map((name) => {
        assert.match(name, /^\d\d-[\w-]+\.tex$/)
        return dir + "/" + name
      })
      return [manifest, ...inputs]
    }),
    "docs/WEB_STUDIO.md",
    "examples/manuscript.tex",
    "python/README.md",
    "site/hero.tex",
    "site/public/lyranim.ipynb",
    "site/public/octave.vtt",
    "scripts/benchmark-web.mjs",
    "scripts/check-touch.mjs",
    "scripts/check-web.mjs",
    "scripts/review-site.mjs",
    ".github/workflows/ci-and-pages.yml",
    ".github/workflows/release-npm.yml",
    ...readdirSync("gallery/performance")
      .filter((f) => /^[\w-]+\.(md|txt|json)$/.test(f))
      .map((f) => "gallery/performance/" + f),
    "CONTRIBUTING.md",
    "docs/BRIDGE.md",
    "docs/EMBED.md",
    "docs/RELEASE.md",
    "docs/SPATIAL.md",
    "docs/MOTION.md",
    "docs/STUDIO.md",
    "docs/TIKZ.md",
    "docs/cover.png",
    "docs/studio.png",
    "docs/seam.png",
    "docs/arrows.png",
    "docs/arrowproof.png",
    "docs/closure.png",
    "docs/palette.png",
    "docs/diameter.png",
    "docs/uniform.png",
    "docs/ink-detail.png",
    "examples/cover.mjs",
    "examples/uniform.mjs",
    "examples/chase.tex",
    "examples/bell.tex",
    "examples/projection.tex",
    "examples/diameter.tex",
    "scripts/bridge.mjs",
    "scripts/check-bridge-embed.mjs",
    "scripts/portable-files.mjs",
    "scripts/check-browsers.mjs",
    "scripts/check-compositor.mjs",
    "scripts/check-inspector.mjs",
    "scripts/check-surface-cost.mjs",
    "scripts/check-site.mjs",
    "scripts/check-tikz-coordinates.mjs",
    "scripts/check-tikz-drag.mjs",
    "scripts/check-v1.mjs",
    "scripts/check-input.mjs",
    "scripts/check-raster-ink.mjs",
    "scripts/measure-edits.mjs",
    "src/adapters/lyran-ai-v6.ts",
    "tests/tex-motion.test.mjs",
    "tests/portable-paint.test.mjs",
    "tests/proof.test.mjs",
    "tests/arrows.test.mjs",
  ]
}
export function reviewIndex(root, passes, films = []) {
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
          const flags =
            f.overlaps.length +
            f.clipped.length +
            f.broken.length +
            f.contrast.length +
            (f.cvdContrast?.length ?? 0)
          // Earlier passes have no simulated ratios. Store numbers so frame comparisons stay scalar.
          return [
            ids.get(f.sha256),
            f.boxes.length,
            f.minContrast,
            flags,
            f.minCvdContrast?.deuteranopia,
            f.minCvdContrast?.protanopia,
          ]
        })
      })
    })
    return { pass: passes[index], frames, summary }
  })
  const records = {
    series,
    checkpoints,
    colors,
    studies: release.reports.map(({ id, title, themes }, i) => ({
      id,
      film: films[i],
      title,
      boxes: colors.flatMap((theme) => themes[theme].map((f) => f.boxes)),
    })),
  }
  const template = readFileSync(new URL("./review.html", import.meta.url), "utf8")
  const marker = '"__RECORDS__"'
  assert.equal(template.split(marker).length, 2)
  const html = template.replace(marker, () => JSON.stringify(records).replaceAll("<", "\\u003c"))
  writeFileSync(join(root, "index.html"), html)
  return ["index.html", ...copyReviewSources(root)]
}

// Validate the offline documentation independently of the expensive gallery render.
export function copyReviewSources(root) {
  const files = []
  for (const file of reviewSources()) {
    const dest = join(root, file)
    mkdirSync(dirname(dest), { recursive: true })
    copyFileSync(file, dest)
    files.push(file)
  }
  // Check local documentation links against the explicit file list.
  // Never follow a link on disk or add its target to the archive implicitly.
  for (const file of files.filter((f) => f.endsWith(".md"))) {
    const prose = readFileSync(join(root, file), "utf8").replace(/```[\s\S]*?```/g, "")
    for (const [, href] of prose.matchAll(/\]\(([^) ]+)\)/g)) {
      if (/^(?:https?:|mailto:|#)/.test(href)) continue
      const target = posix.join(posix.dirname(file), decodeURIComponent(href.split("#")[0]))
      assert.ok(files.includes(target), "Missing review link from " + file + " to " + href)
    }
  }
  return files
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const names = process.argv.slice(2)
  const files = reviewIndex("gallery/renders", names.length ? names : ["current"])
  console.log("gallery/renders/index.html and", files.length - 1, "supporting files")
}
