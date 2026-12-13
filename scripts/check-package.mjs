import { globSync, mkdtempSync, readFileSync, writeFileSync, rmSync, symlinkSync } from "node:fs"
import { tmpdir } from "node:os"
import { resolve, join } from "node:path"
import { spawnSync, spawn } from "node:child_process"
import { once } from "node:events"
import { createHash } from "node:crypto"
import { pathToFileURL } from "node:url"
import assert from "node:assert/strict"
import { chromium } from "playwright"
import v1 from "../tests/v1-exports.json" with { type: "json" }
import meta from "../package.json" with { type: "json" }

const dir = mkdtempSync(join(tmpdir(), "lyranim-consumer-"))
function command(binary, args, cwd = dir) {
  const r = spawnSync(binary, args, { cwd, encoding: "utf8", timeout: 60000, maxBuffer: 8000000 })
  if (r.status !== 0) throw Error(r.error?.message || r.stderr || r.stdout)
  if (/npm warn/i.test(r.stderr)) throw Error(r.stderr)
  return r.stdout
}
try {
  const tarball = process.argv[2]
    ? resolve(process.argv[2])
    : join(
        dir,
        JSON.parse(
          command(
            "npm",
            ["pack", "--json", "--ignore-scripts", "--pack-destination", dir],
            process.cwd(),
          ),
        )[0].filename,
      )
  const bytes = readFileSync(tarball)
  const sum = createHash("sha256").update(bytes).digest("hex")
  console.log(bytes.length + " bytes, SHA-256 " + sum)
  assert.ok(bytes.length < 160000, "Exceeded npm size budget")
  writeFileSync(join(dir, "package.json"), '{"type":"module","private":true}')
  command("npm", ["install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", tarball])
  const pkg = join(dir, "node_modules/lyranim")
  const installed = JSON.parse(readFileSync(join(pkg, "package.json")))
  assert.equal(installed.version, meta.version)
  assert.deepEqual(Object.keys(installed.dependencies), ["katex"])
  const source = Object.entries(v1)
    .map(
      ([specifier, names], i) =>
        "import {" +
        names.map((n) => n + " as v" + i + "_" + n).join(",") +
        "} from " +
        JSON.stringify(specifier),
    )
    .join("\n")
  writeFileSync(
    join(dir, "consumer.ts"),
    source +
      String.raw`
import {type LyranimTapeV1, type XY, type Cubic, type Player, scene, tex, Write, TransformMatchingTex} from 'lyranim'
import {type Circle, Circle as circle} from 'lyranim/geometry'
import type {LyranVectorTapeV6} from 'lyranim/dist/adapters/lyran-ai-v6'
import {adaptTape} from 'lyranim/dist/adapters/lyran-ai-v6.js'
import {createLyranimPlayer} from 'lyranim/react'
import {defineLyranim} from 'lyranim/element'
import {rk45Trajectory} from 'lyranim/science'
import {CalcChainBoard} from 'lyranim/proof'
import {fromTikz} from 'lyranim/tikz'
import {morphComponents} from 'lyranim/morph'
const center:XY=[480,270]
const c:Circle=circle(center,120)
const t:LyranimTapeV1=scene("Distribution",function*(){
  const x=tex("x(y+z)",center)
  yield Write(x)
  yield TransformMatchingTex(x,"xy+xz")
})
declare const v6:LyranVectorTapeV6
const checked:LyranimTapeV1=adaptTape(v6)
const el=document.createElement("lyranim-player")
el.tape=t
const p:Promise<Player>=el.ready
`,
  )
  symlinkSync(resolve("node_modules/@types"), join(dir, "node_modules/@types"), "dir")
  // Compile the documentation as independent consumer modules. The two
  // Studio programs run inside the editor's implicit function and namespace.
  // Do not run programs extracted from Markdown.
  const examples = []
  for (const file of ["README.md", "SKILL.md", ...globSync("docs/*.md").sort()]) {
    for (const [, lang, source] of readFileSync(file, "utf8").matchAll(
      /^```(tsx?|js)\r?\n([\s\S]*?)^```\r?$/gm,
    )) {
      const name =
        file.replace(/^docs\//, "").replace(/\.md$/, "") + "-" + examples.length + "." + lang
      examples.push(name)
      const program =
        file === "README.md" || file === "docs/STUDIO.md"
          ? 'import * as L from "lyranim"\nfunction main(): L.LyranimTapeV1 {\n' + source + "\n}"
          : source
      writeFileSync(join(dir, name), program)
    }
  }
  console.log("Checking", examples.length, "code samples from the documentation")
  command(process.execPath, [
    resolve("node_modules/typescript/bin/tsc"),
    "--target",
    "es2022",
    "--module",
    "nodenext",
    "--strict",
    "--noEmit",
    "--verbatimModuleSyntax",
    "--allowJs",
    "--checkJs",
    "--jsx",
    "react-jsx",
    "consumer.ts",
    ...examples,
  ])
  command(process.execPath, [
    "--input-type=module",
    "-e",
    "import * as root from 'lyranim';import assert from 'node:assert/strict';" +
      "for(const [spec,names] of Object.entries(" +
      JSON.stringify(v1) +
      ")){const entry=await import(spec);for(const key of names){assert.ok(Object.hasOwn(entry,key),spec+key);if(spec!=='lyranim/showcase')assert.equal(entry[key],root[key])}}" +
      'assert.match(import.meta.resolve("lyranim/style.css"),/style\\.css$/);assert.equal((await import("lyranim/dist/adapters/lyran-ai-v6")).adaptTape,root.adaptTape);await import("lyranim/element");await import("lyranim/react")',
  ])
  const exe = join(dir, "node_modules/.bin/lyranim")
  assert.match(command(exe, ["--help"]), /lyranim studio/)
  const tape = JSON.parse(command(exe, ["from-manim", resolve("examples/distribute.py")]))
  assert.equal(tape.version, 1)
  command(exe, ["from-tikz", resolve("examples/projection.tex"), "-o", "scene.json"])
  assert.match(command(exe, ["to-tikz", "scene.json", "--portable"]), /\\begin\{tikzpicture\}/)
  command(exe, ["export", "scene.json", "-o", "scene.html"])
  // Exercise the browser path only after testing the install with KaTeX
  // alone. Playwright and React types are supplied by the host project.
  symlinkSync(resolve("node_modules/playwright"), join(dir, "node_modules/playwright"), "dir")
  const audit = JSON.parse(command(exe, ["audit", "scene.json", "--both-themes"]))
  assert.equal(audit.themes, 2)
  assert.equal(audit.failed + audit.browserErrors, 0)
  for (const ext of ["svg", "tex"]) {
    command(exe, ["export", "scene.json", "-o", "frame." + ext, "--time", "3.7"])
    assert.match(
      readFileSync(join(dir, "frame." + ext), "utf8"),
      ext === "svg" ? /<svg/ : /\\documentclass/,
    )
  }
  const frames = JSON.parse(
    command(exe, [
      "render-video",
      "scene.json",
      "-o",
      "two.mp4",
      "--from",
      "1",
      "--to",
      "1.03",
      "--png",
    ]),
  )
  assert.deepEqual([frames.codec, frames.frames, frames.fps], ["png", 2, 60])
  for (const n of [0, 1]) {
    const png = readFileSync(join(dir, frames.output, "frame-00000" + n + ".png"))
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1920, 1080])
  }
  const cli = spawn(exe, ["studio", "--port", "0", "--no-open"], { cwd: dir })
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    const errors = []
    page.on("pageerror", (e) => errors.push(e.message))
    page.setDefaultTimeout(8500)
    const [out] = await once(cli.stdout, "data")
    await page.goto(String(out).match(/http:\/\/127\.0\.0\.1:\d+\//)[0])
    await page.waitForSelector("#preview [data-latex]")
    await page.locator("[data-lang=ts]").click()
    await page.locator("#run").click()
    await page.waitForSelector("#preview [data-latex]")
    await page.context().setOffline(true)
    await page.goto(pathToFileURL(join(dir, "scene.html")).href)
    await page.evaluate(async () => {
      await customElements.whenDefined("lyranim-player")
      const p = await document.querySelector("lyranim-player").ready
      p.seek(p.tape.duration)
    })
    await page.waitForSelector("lyranim-player .katex")
    assert.deepEqual(errors, [])
  } finally {
    cli.kill()
    await browser.close()
  }
  console.log(
    "Installed ESM, v1 subpaths, strict declarations, CLI, Studio, offline HTML, two-theme audit, vector exports and 1080p60 PNGs passed.",
  )
} finally {
  rmSync(dir, { recursive: true, force: true })
}
