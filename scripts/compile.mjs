import { build, transform } from "esbuild"
import { minify } from "terser"
import { define as engineBindings, shareLiterals, compactNames } from "./share-literals.mjs"
import { declarations } from "./declarations.mjs"
import { encode } from "./text-resource.mjs"
import { chmod, readFile, writeFile, copyFile } from "node:fs/promises"
import { globSync } from "node:fs"
import { spawnSync } from "node:child_process"
import * as api from "../dist/index.js"
import { embedStyles, notices } from "./standalone.mjs"
import meta from "../package.json" with { type: "json" }

// tsc emits declarations and the readable module graph. Re-export each
// public subpath from one bundled runtime, keeping constructors identical.
const wrappers = new Map()
const files = [
  ...globSync("dist/*/index.js"),
  "dist/adapters/lyran-ai-v6.js",
  ...["author", "tape", "math", "models", "easing", "element"].map((x) => "dist/" + x + ".js"),
]
for (const file of files) {
  // The showcase and the capability manifest are standalone modules.
  if (file === "dist/showcase/index.js" || file === "dist/capabilities/index.js") continue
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
  // The capability manifest reports the engine version of this build.
  define: { __LYRANIM_VERSION__: JSON.stringify(meta.version) },
}
async function esm(entry, output, options) {
  const runtime = entry === "src/index.ts"
  const { outputFiles } = await build({
    ...config,
    ...options,
    ...(runtime ? { define: { ...config.define, ...engineBindings } } : {}),
    entryPoints: [entry],
    charset: "utf8",
    minify: false,
    minifySyntax: true,
    write: false,
  })
  const input = outputFiles[0].text
  const { code } = await minify(runtime ? shareLiterals(input) : input, {
    module: true,
    ecma: 2022,
    ...(runtime ? compactNames() : {}),
    compress: { passes: 3, reduce_vars: !runtime },
    format: { comments: false },
  })
  await writeFile(output, code + "\n")
}

// Bundle Node-only code separately from the browser runtime. Assets are
// local plain files in development and one compressed resource in the CLI.
async function cli() {
  const pages = {}
  // Package just the five public resources. The markup and its style rules
  // share selectors, so keep them together in the same resource.
  for (const name of ["index.html", "studio.css", "app.js", "worker.js", "sandbox.html"]) {
    const file = "scripts/studio/" + name
    let body = await readFile(file, "utf8")
    // Only the static sandbox template contains an inline script. Minify
    // the packaged code with the same target as its external worker.
    const compact = (html) => html.replace(/\n\s*/g, " ")
    if (file.endsWith("/sandbox.html")) {
      const parts = body.split(/<\/?script>/)
      if (parts.length !== 3) throw Error("Expected one inline sandbox script")
      const [html, script, tail] = parts
      const { code } = await transform(script, { format: "iife", target: "es2022", minify: true })
      // Preserve newlines in script strings and generated template literals.
      body = compact(html) + "<script>" + code + "</script>" + compact(tail)
    } else if (file.endsWith(".html")) body = compact(body)
    else if (file.endsWith("/app.js")) {
      // This client is a standalone ESM entry. Keep names shared between
      // sandbox scripts intact and only optimize local bindings in the app.
      body = (await minify(body, { module: true, ecma: 2022, compress: { passes: 3 } })).code
    } else
      body = (
        await transform(body, {
          loader: file.endsWith(".css") ? "css" : "js",
          minify: true,
          target: "es2022",
          charset: "utf8",
        })
      ).code
    pages[file.replace("scripts/", "./")] = body
  }
  const studio = Buffer.from(JSON.stringify(pages))
  await writeFile("dist/studio.json", studio)
  const node = { platform: "node", target: "node22" }
  await esm("scripts/command-loader.mjs", "dist/cli.js", node)
  await chmod("dist/cli.js", 0o644)
  await esm("scripts/lyranim.mjs", "dist/commands.js", {
    plugins: [
      {
        name: "resources",
        setup(b) {
          b.onResolve({ filter: /text-resource\.mjs$/ }, () => ({
            path: "./cli.js",
            external: true,
          }))
        },
      },
    ],
    ...node,
    external: ["../dist/index.js", "../dist/showcase/index.js", "playwright", "katex"],
    define: { ...config.define, PACKED_STUDIO: studio.toString() },
  })
  await writeFile("dist/commands.bin", encode(await readFile("dist/commands.js")))
  // PyPI ships the readable translator. The npm CLI ships the same code
  // without docstrings, comments or indentation width; the script refuses
  // to write a module whose AST differs from the source.
  const strip = spawnSync(
    process.env.PYTHON ?? "python3",
    ["-I", "scripts/strip-python.py", "python/lyranim/_manim.py", "dist/manim.py"],
    { encoding: "utf8" },
  )
  if (strip.status !== 0)
    throw Error("Cannot compact dist/manim.py: " + (strip.stderr || strip.error?.message))
  await writeFile("dist/manim.py.bin", encode(await readFile("dist/manim.py")))
}
// Use a single JSON payload. With the templates it exceeds gzip's 32 KiB
// history, so duplicating it in the ESM facade would ship two full copies.
const manifest = await import("../dist/capabilities/index.js")
const capabilities = JSON.stringify({
  ...manifest.LYRANIM_CAPABILITIES,
  engineVersion: meta.version,
})
const helper = (await minify("export " + manifest.capabilityExports, { module: true, ecma: 2022 }))
  .code
await writeFile("dist/capabilities.json", capabilities + "\n")
await writeFile(
  "dist/capabilities/manifest.js",
  'import LYRANIM_CAPABILITIES from "../capabilities.json" with {type:"json"};export {LYRANIM_CAPABILITIES};\n' +
    helper +
    "\n",
)
for (const ext of [".js", ".mjs"])
  await writeFile(
    "dist/capabilities/index" + ext,
    'export{LYRANIM_CAPABILITIES,capabilityExports}from"./manifest.js";\n',
  )
// Omit internal catalogue maintenance notes from the installable types.
await writeFile(
  "dist/capabilities/index.d.mts",
  (await readFile("dist/capabilities/index.d.ts", "utf8"))
    .replaceAll(/\/\*\*[^]*?\*\//g, "")
    .replaceAll(/\n +/g, "\n"),
)
// Ship one stylesheet for ESM users, Studio and the embedded player.
// Preserve the authored rules, including their cascade order.
const css = await transform(await readFile("src/player/style.css", "utf8"), {
  loader: "css",
  minifyWhitespace: true,
  charset: "utf8",
})
await writeFile("dist/style.css", css.code)
await Promise.all([
  // The re-export can be removed with the unused text renderer. Direct
  // imports of KaTeX retain its document-mode initialization in every bundle.
  writeFile("dist/katex.js", 'export{default}from"katex"\n'),
  esm("src/index.ts", "dist/index.js", {
    plugins: [
      {
        name: "renderer",
        setup(b) {
          b.onResolve({ filter: /^katex$/ }, () => ({ path: "./katex.js", external: true }))
        },
      },
    ],
  }),
  cli(),
  build({ ...config, entryPoints: ["src/react.ts"], bundle: false, outfile: "dist/react.js" }),
  declarations([...wrappers.keys()]),
  esm("src/showcase/index.ts", "dist/showcase/catalog.js", { external: ["../index.js"] }),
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
// Both one-file browser releases include KaTeX, scoped styles and WOFF2.
// The ESM tarball reuses the user's installed KaTeX instead.
const bootstrap = await transform(await readFile("scripts/autoload.mjs", "utf8"), {
  format: "iife",
  target: "es2022",
  minify: true,
})
await writeFile(
  "dist/lyranim-autoload.global.js",
  (await readFile("dist/lyranim-embed.global.js", "utf8")) + "\n" + bootstrap.code,
)
for (const [file, wrapper] of wrappers) {
  await writeFile(file, wrapper)
  if (file === "dist/element.js" || file.startsWith("dist/adapters/")) continue
  // Retain the original tsc paths for local importers. Ship the ESM
  // facades as .mjs/.d.mts pairs, which npm groups by extension.
  const base = file.slice(0, -3)
  await writeFile(base + ".mjs", wrapper)
  await copyFile(base + ".d.ts", base + ".d.mts")
}
// Preserve the v1 public entry. npm sorts by extension and basename.
// Separating the catalogue keeps the engine export list close to the
// small subpath modules in the compressor's sliding window.
await writeFile("dist/showcase/index.js", 'export * from "./catalog.js";\n')
if (!(await readFile("dist/showcase/catalog.js", "utf8")).includes('"../index.js"'))
  throw Error("Showcase must share the engine")
