// A downloadable edition of the same gallery. Keep the standalone worker
// in the sandbox, including when the file is opened without an HTTP server.
import { build, transform } from "esbuild"
import { readFileSync, writeFileSync } from "node:fs"
import { embedStyles } from "./standalone.mjs"
import pkg from "../package.json" with { type: "json" }
const read = (name) => readFileSync("gallery/" + name, "utf8")
const data = (name, type) =>
  "data:" + type + ";base64," + readFileSync("gallery/public/" + name).toString("base64")

const { outputFiles } = await build({
  entryPoints: ["gallery/main.ts"],
  loader: { ".css": "empty" },
  // Respect the gallery's Vite ?raw imports. JS examples stay inert until Run.
  plugins: [
    {
      name: "raw-examples",
      setup(build) {
        build.onLoad({ filter: /\.(mjs|tex)$/ }, ({ suffix, path }) =>
          suffix === "?raw" ? { contents: readFileSync(path, "utf8"), loader: "text" } : undefined,
        )
      },
    },
  ],
  define: { OFFLINE_WORKER: JSON.stringify(read("public/kernel.js")) },
  platform: "browser",
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2022",
  charset: "utf8",
  write: false,
  legalComments: "none",
  supported: { "inline-script": true },
})
const js = outputFiles[0].text
const { fonts, css } = embedStyles()
const site = read("app.css").replace("/previews.webp", data("previews.webp", "image/webp"))
const style = (
  await transform(fonts + css + site, { loader: "css", minify: true, charset: "utf8" })
).code
const notices = JSON.stringify([
  read("public/NOTICES.txt"),
  read("public/KaTeX-FONTS.txt"),
]).replaceAll("<", "\\u003c")
if (/<\/script/i.test(js) || /<\/style/i.test(style)) throw Error("Unsafe HTML closing tag")
const page = read("index.html")
  .replaceAll("/mark.svg", data("mark.svg", "image/svg+xml"))
  .replace('href="./"', 'href="#26"')
  .replace("</head>", () => "<style>" + style + "</style></head>")
  .replace(
    '<script type="module" src="/main.ts"></script>',
    () =>
      '<script type="application/json" id="notices">' +
      notices +
      "</script>\n<script>" +
      js +
      "</script>",
  )
const file = "dist/lyranim-gallery-" + pkg.version + ".html"
writeFileSync(file, page)
console.log(file, Buffer.byteLength(page), "bytes")
