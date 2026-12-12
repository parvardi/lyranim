import { build } from "esbuild"
import { readFile, writeFile } from "node:fs/promises"
import { globSync } from "node:fs"
import * as api from "../dist/index.js"
import { embedStyles, notices } from "./standalone.mjs"

// tsc emits declarations and the readable module graph. Re-export each
// public subpath from one bundled runtime, keeping constructors identical.
const wrappers = new Map()
const files = [
  ...globSync("dist/*/index.js"),
  "dist/adapters/lyran-ai-v6.js",
  ...["author", "tape", "math", "models", "easing", "element"].map((x) => "dist/" + x + ".js"),
]
for (const file of files) {
  if (file === "dist/showcase/index.js") continue
  const mod = await import("../" + file)
  const keys = Object.keys(mod)
  for (const key of keys)
    if (api[key] !== mod[key]) throw Error("Conflicting export " + file + " " + key)
  const rel = file.split("/").length === 3 ? "../" : "./"
  wrappers.set(file, "export{" + keys.join(",") + '}from"' + rel + 'index.js";\n')
}
const config = {
  bundle: true,
  minify: true,
  platform: "browser",
  format: "esm",
  target: "es2022",
  legalComments: "none",
}
await Promise.all([
  build({
    ...config,
    entryPoints: ["src/index.ts"],
    external: ["katex"],
    outfile: "dist/index.js",
  }),
  build({
    ...config,
    entryPoints: ["src/showcase/index.ts"],
    external: ["../index.js"],
    outfile: "dist/showcase/index.js",
  }),
  build({
    ...config,
    entryPoints: ["src/index.ts"],
    format: "iife",
    globalName: "Lyranim",
    outfile: "dist/lyranim-embed.global.js",
    banner: { js: notices() },
    footer: { js: "Lyranim.defineLyranim(" + JSON.stringify(embedStyles()) + ");" },
  }),
])
for (const [file, wrapper] of wrappers) await writeFile(file, wrapper)
if (!(await readFile("dist/showcase/index.js", "utf8")).includes('"../index.js"'))
  throw Error("Showcase must share the engine")
