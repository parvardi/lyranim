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
import v2 from "../tests/v2-exports.json" with { type: "json" }
import meta from "../package.json" with { type: "json" }
import { compressPackage } from "./compress-package.mjs"
import { PACKAGE_BUDGET } from "./package-budget.mjs"

const contracts = Object.fromEntries(
  [...new Set([...Object.keys(v1), ...Object.keys(v2)])].map((spec) => [
    spec,
    [...new Set([...(v1[spec] ?? []), ...(v2[spec] ?? [])])],
  ]),
)
const dir = mkdtempSync(join(tmpdir(), "lyranim-consumer-"))
function command(binary, args, cwd = dir) {
  const r = spawnSync(binary, args, { cwd, encoding: "utf8", timeout: 60000, maxBuffer: 8000000 })
  if (r.status !== 0) throw Error(r.error?.message || r.stderr || r.stdout)
  if (/npm warn/i.test(r.stderr)) throw Error(r.stderr)
  return r.stdout
}
try {
  let tarball = process.argv[2] && resolve(process.argv[2])
  if (!tarball) {
    const flags = ["pack", "--json", "--ignore-scripts", "--pack-destination", dir]
    const [raw] = JSON.parse(command("npm", flags, process.cwd()))
    tarball = join(dir, (await compressPackage(dir, raw)).filename)
  }
  const bytes = readFileSync(tarball)
  const sum = createHash("sha256").update(bytes).digest("hex")
  console.log(bytes.length + " bytes, SHA-256 " + sum)
  assert.ok(bytes.length < PACKAGE_BUDGET, "Exceeded npm size budget of " + PACKAGE_BUDGET)
  writeFileSync(join(dir, "package.json"), '{"type":"module","private":true}')
  command("npm", ["install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", tarball])
  const pkg = join(dir, "node_modules/lyranim")
  const installed = JSON.parse(readFileSync(join(pkg, "package.json")))
  assert.equal(installed.version, meta.version)
  assert.deepEqual(Object.keys(installed.dependencies), ["katex"])
  for (const dir of ["site", "tests", "fixtures", "python", "gallery", "examples"])
    assert.equal(globSync(join(pkg, dir)).length, 0)
  const source = Object.entries(contracts)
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
import {type RedrawOptions,Code,DecimalNumber,ZoomedScene,LinearTransformationScene,ValueTracker,always_redraw,addUpdater,BarChart,BraceBetweenPoints,Union} from 'lyranim/manim'
const shape=BraceBetweenPoints([0,0],[12,12])
import {solveConfiguration,cvdContrast,type Configuration} from 'lyranim/layout'
import {Locus, InvariantMeter} from 'lyranim/models'
import {TreeStepDiff,DPTable,diffTree,type Tree} from 'lyranim/discrete'
const fit: Configuration = solveConfiguration({labels:[{anchor:[20,45],w:24,h:12}]})
const cvd: number = cvdContrast("#000000","#ffffff").protanopia
const motion = Locus({points:[[0,1],[1,0]],meter:{target:1}})
const vertex:Tree=[{id:'x',at:[350,212]}]
const steps=[DPTable([[[1,null]],[[1,1]]]),TreeStepDiff([[],vertex]),InvariantMeter(cvd,{target:21})]
const node: string = diffTree([],vertex).added[0]
const lens=new ZoomedScene("Readout").add(BarChart([1,2]),Code("mean()")).activateZooming()
const redraw:RedrawOptions={duration:2, steps:24}
const readout:LyranimTapeV1=lens.play(always_redraw(new ValueTracker(-1),1,DecimalNumber,redraw)).zoomTo([500,110],3).toTape()
const map=new LinearTransformationScene("Map").add(shape).applyMatrix([[1,0],[1,1]])
const drag=addUpdater(shape,new ValueTracker(0),2,(p,x)=>{p.points[0][0]=x})
const both=Union([[0,0],[1,0],[0,1]],[[0,0],[1,1],[1,0]])
import {fromTikz} from 'lyranim/tikz'
import {extractFigures} from 'lyranim/tikz'
import {autoload,encodeScene,decodeScene,type SceneView} from 'lyranim/web'
import {cue,syncNarration,legacyWords,wordOffsets,parseWebVTT} from 'lyranim'
import {morphComponents} from 'lyranim/morph'
import {LYRANIM_CAPABILITIES,capabilityExports,type LyranimCapabilities} from 'lyranim/capabilities'
import manifest from 'lyranim/capabilities.json' with {type:'json'}
const caps:LyranimCapabilities=LYRANIM_CAPABILITIES
const schema:1=caps.schemaVersion
const tools:string[]=caps.mcpToolSchemas.map((x)=>x.name).concat(Object.keys(capabilityExports()))
if(manifest.schemaVersion!==schema||!tools.length)throw Error("Capability manifest mismatch")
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
      JSON.stringify(contracts) +
      ")){const entry=await import(spec);for(const key of names){assert.ok(Object.hasOwn(entry,key),spec+key);if(spec!=='lyranim/showcase'&&spec!=='lyranim/react')assert.equal(entry[key],root[key])}}" +
      'assert.match(import.meta.resolve("lyranim/style.css"),/style\\.css$/);const caps=await import("lyranim/capabilities");const {default:json}=await import("lyranim/capabilities.json",{with:{type:"json"}});assert.deepEqual(caps.LYRANIM_CAPABILITIES,json);assert.equal(json.engineVersion,' +
      JSON.stringify(meta.version) +
      ");" +
      'assert.equal((await import("lyranim/dist/adapters/lyran-ai-v6")).adaptTape,root.adaptTape);await import("lyranim/element");await import("lyranim/react")',
  ])
  const exe = join(dir, "node_modules/.bin/lyranim")
  assert.match(command(exe, ["--help"]), /lyranim studio/)
  const tape = JSON.parse(command(exe, ["from-manim", resolve("examples/distribute.py")]))
  assert.equal(tape.version, 1)
  const zoom = JSON.parse(command(exe, ["from-manim", resolve("examples/manim-lens.py")]))
  assert.ok(zoom.blocks[0].loupe.track.length)
  assert.equal(zoom.blocks[0].items.filter((x) => x.kind === "redraw").length, 2)
  command(exe, ["from-tikz", resolve("examples/projection.tex"), "-o", "scene.json"])
  const tikz = resolve("tests/tikz-v23/02-lines.tex")
  const drawing = JSON.parse(command(exe, ["from-tikz", tikz, "--geometry", "--static"]))
  assert.deepEqual(drawing.coordinates.M, [2, 0])
  const imported = JSON.parse(command(exe, ["from-tikz", tikz]))
  assert.ok(imported.blocks[0].items.some((item) => item.model?.type === "tikz"))
  const poster = command(exe, [
    "poster",
    "scene.json",
    "--samples",
    "12",
    "--theme",
    "warm-monograph",
  ])
  assert.match(poster, /^<svg .*data-time="[^"]+" data-issues="0"/)
  assert.doesNotMatch(poster, /<foreignObject|<script/)
  assert.match(command(exe, ["to-tikz", "scene.json", "--portable"]), /\\begin\{tikzpicture\}/)
  command(exe, ["export", "scene.json", "-o", "scene.html"])
  command(exe, ["autoload", "-o", "autoload.js"])
  writeFileSync(
    join(dir, "article.html"),
    '<script defer src="./autoload.js"></script><pre><code class="language-lyranim">' +
      JSON.stringify(tape) +
      "</code></pre>",
  )
  // Exercise the browser path only after testing the install with KaTeX
  // alone. Playwright and React types are supplied by the host project.
  symlinkSync(resolve("node_modules/playwright"), join(dir, "node_modules/playwright"), "dir")
  const audit = JSON.parse(command(exe, ["audit", "scene.json", "--both-themes"]))
  assert.equal(audit.themes, 2)
  assert.equal(audit["cvd-contrast"], 0)
  assert.ok(audit.minCvdContrast.protanopia >= 3 && audit.minCvdContrast.deuteranopia >= 3)
  assert.equal(audit.failed + audit.browserErrors, 0)
  const manuscript = JSON.parse(
    command(exe, ["upgrade-tex", resolve("examples/manuscript.tex"), "-o", "figures"]),
  )
  assert.equal(manuscript.passed, 4)
  assert.equal(manuscript.errors, 0)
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
    await page.goto(pathToFileURL(join(dir, "article.html")).href)
    await page.waitForSelector("lyranim-player .katex")
    await page.goto(pathToFileURL(join(dir, "figures/index.html")).href)
    await page.waitForFunction(
      () => [...document.querySelectorAll("lyranim-player")].filter((p) => p.player).length === 4,
    )
    assert.deepEqual(errors, [])
  } finally {
    cli.kill()
    await browser.close()
  }
  console.log(
    "Installed ESM, v1 and v2 subpaths, strict declarations, CLI, Studio, offline HTML, autoloader, manuscript, two-theme audit, vector exports and 1080p60 PNGs passed.",
  )
} finally {
  rmSync(dir, { recursive: true, force: true })
}
