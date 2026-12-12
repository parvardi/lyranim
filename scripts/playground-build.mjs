import { build } from "esbuild"
import { readFile, writeFile, copyFile } from "node:fs/promises"
const { metafile } = await build({
  entryPoints: ["gallery/kernel.ts"],
  outfile: "gallery/public/kernel.js",
  platform: "browser",
  bundle: true,
  format: "iife",
  minify: true,
  metafile: true,
  define: { "process.env.NODE_ENV": '"production"' },
})
const dependencies = new Set()
for (const file of Object.keys(Object.values(metafile.outputs)[0].inputs)) {
  if (!file.startsWith("node_modules/")) continue
  const parts = file.split("/")
  dependencies.add(parts.slice(1, parts[1].startsWith("@") ? 3 : 2).join("/"))
}
await copyFile("licenses/KaTeX-FONTS.txt", "gallery/public/KaTeX-FONTS.txt")
const licenses = [await readFile("LICENSE", "utf8")]
for (const dep of [...dependencies].sort()) {
  const base = "node_modules/" + dep
  const { version } = JSON.parse(await readFile(base + "/package.json", "utf8"))
  licenses.push(dep + " " + version + "\n\n" + (await readFile(base + "/LICENSE", "utf8")))
}
await writeFile("gallery/public/NOTICES.txt", licenses.join("\n" + "-".repeat(72) + "\n\n"))
