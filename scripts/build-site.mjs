import { build as bundle } from "esbuild"
import { build } from "vite"
import { copyFile, writeFile, readFile } from "node:fs/promises"
import { showcase } from "../dist/showcase/index.js"
import { renderPosters } from "./site-posters.mjs"
import { upgradeTex } from "./upgrade-tex.mjs"

const pub = "site/public/"
const copy = (path, name = path.split("/").at(-1)) => copyFile(path, pub + name)
const read = (path) => readFile(path, "utf8")
await Promise.all([
  copy("dist/lyranim-embed.global.js"),
  copy("dist/lyranim-autoload.global.js"),
  copy("dist/index.d.ts", "api.txt"),
  writeFile(pub + "catalogue.json", JSON.stringify(showcase)),
  copy("examples/manuscript.tex"),
  copy("licenses/KaTeX-FONTS.txt"),
])
const sandbox = (await read("scripts/studio/sandbox.html")).replace(
  "<title>",
  `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; worker-src blob:; script-src 'unsafe-inline' 'unsafe-eval' blob:">
<title>`,
)
await writeFile(pub + "sandbox.html", sandbox)
const { metafile } = await bundle({
  stdin: {
    contents: (await read("site/kernel.js")) + "\n" + (await read("scripts/studio/worker.js")),
    resolveDir: "site",
    sourcefile: "kernel.js",
  },
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2022",
  platform: "browser",
  outfile: pub + "kernel.js",
  metafile: true,
  define: { "process.env.NODE_ENV": '"production"' },
})
const deps = new Set(["katex"])
for (const name of Object.keys(metafile.inputs)) {
  if (!name.startsWith("node_modules/")) continue
  const parts = name.slice(13).split("/")
  deps.add(parts.slice(0, parts[0].startsWith("@") ? 2 : 1).join("/"))
}
const notices = [await read("LICENSE"), await read("licenses/KaTeX-FONTS.txt")]
for (const name of [...deps].sort()) {
  const dir = "node_modules/" + name + "/"
  notices.push(
    name +
      " " +
      JSON.parse(await read(dir + "package.json")).version +
      "\n\n" +
      (await read(dir + "LICENSE")),
  )
}
await writeFile(pub + "NOTICES.txt", notices.join("\n\n" + "-".repeat(72) + "\n\n"))
// An original six-second example. Equal temperament, A4 = 440 Hz. Generate
// 16-bit PCM directly so CI needs neither an encoder nor a speech service.
const sr = 22050,
  n = sr * 6,
  wav = Buffer.alloc(n * 2 + 44)
wav.write("RIFF")
wav.writeUInt32LE(wav.length - 8, 4)
wav.write("WAVEfmt ", 8)
wav.writeUInt32LE(16, 16)
wav.writeUInt16LE(1, 20)
wav.writeUInt16LE(1, 22)
wav.writeUInt32LE(sr, 24)
wav.writeUInt32LE(sr * 2, 28)
wav.writeUInt16LE(2, 32)
wav.writeUInt16LE(16, 34)
wav.write("data", 36)
wav.writeUInt32LE(n * 2, 40)
for (let i = 0; i < n; i++) {
  const t = (i % (sr * 1.5)) / sr,
    semitone = [-9, -5, -2, 3][Math.floor(i / (sr * 1.5))]
  const a = t * 2 * Math.PI * 440 * 2 ** (semitone / 12)
  const envelope = Math.min(t * 50, 1, (1.5 - t) * 12) * Math.exp(-1.7 * t)
  wav.writeInt16LE(
    Math.round(14000 * envelope * (Math.sin(a) + 0.18 * Math.sin(2 * a) + 0.05 * Math.sin(3 * a))),
    44 + 2 * i,
  )
}
await writeFile(pub + "octave.wav", wav)
await renderPosters(showcase, pub)
const result = await upgradeTex("examples/manuscript.tex", pub + "manuscript")
if (result.passed !== 4 || result.errors) throw Error("Manuscript audit failed")
console.log("Manuscript gallery", result)
if (!process.argv.includes("--assets-only")) await build({ root: "site" })
