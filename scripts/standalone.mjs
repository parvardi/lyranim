import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"
import { adaptTape, themes } from "../dist/index.js"
const katex = dirname(fileURLToPath(import.meta.resolve("katex")))
const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8")
// A data URL has no base for the package-local, side-effect-free re-export.
export const engineSource = () =>
  read("../dist/index.js").replaceAll(/from\s*["']\.\/katex\.js["']/g, 'from"katex"')
export function notices() {
  return (
    "/*!\n" +
    [
      read("../LICENSE"),
      readFileSync(join(katex, "../LICENSE"), "utf8"),
      read("../licenses/KaTeX-FONTS.txt"),
    ]
      .join("\n")
      .replaceAll("*/", "* /") +
    "\n*/"
  )
}
export function embedStyles() {
  const sheets = []
  const katexStyle = readFileSync(join(katex, "katex.min.css"), "utf8").replace(
    /@font-face\{[^}]*\}/g,
    (rule) => {
      sheets.push(
        rule.replace(
          /src:url\((fonts\/[\w-]+\.woff2)\)[^}]+/,
          (_, p) =>
            "src:url(data:font/woff2;base64," +
            readFileSync(join(katex, p)).toString("base64") +
            ") format('woff2')",
        ),
      )
      return ""
    },
  )
  if (!sheets.length || sheets.some((s) => s.includes("url(fonts/")))
    throw Error("Failed to embed KaTeX fonts")
  return { fonts: sheets.join(""), css: katexStyle + "\n" + read("../dist/style.css") }
}

const safe = (value) =>
  JSON.stringify(value)
    .replaceAll("<", "\\u003c")
    .replaceAll(">", "\\u003e")
    .replaceAll("&", "\\u0026")
const moduleURL = (source) =>
  "data:text/javascript;base64," + Buffer.from(source).toString("base64")
/** Generate a one-tag distribution from an installed package without a bundler. */
export function autoloadScript() {
  const renderer = moduleURL("export default globalThis.katex")
  const engine = moduleURL(
    engineSource().replaceAll(/from\s*["']katex["']/g, () => 'from"' + renderer + '"'),
  )
  return (
    notices() +
    readFileSync(join(katex, "katex.min.js"), "utf8") +
    ';\nimport("' +
    engine +
    '").then(L=>{globalThis.Lyranim=L;L.defineLyranim(' +
    safe(embedStyles()) +
    ');if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",()=>L.autoload(),{once:true});else L.autoload()});\n'
  )
}
/** Only the compiled package and its pinned renderer can supply JavaScript.
 * Scene data is parsed from a non-executable JSON script by the player. */
export function standaloneHTML(input, options = {}) {
  const tape = adaptTape(input)
  const theme = options.theme ?? tape.theme ?? "obsidian-cinema"
  if (!Object.hasOwn(themes, theme)) throw RangeError("Unknown theme")
  const mode = options.mode ?? (tape.cues ? "scroll" : "cinema")
  if (!["cinema", "scroll", "classroom"].includes(mode)) throw RangeError("Unknown mode")
  const time = options.time ?? 0
  if (!Number.isFinite(time) || time < 0 || time > tape.duration)
    throw RangeError("Invalid initial time")
  const { fonts, css } = embedStyles()
  const imports = {
    lyranim: moduleURL(engineSource()),
    katex: moduleURL("export default globalThis.katex"),
  }
  const k = readFileSync(join(katex, "katex.min.js"), "utf8").replace(/<\/script/gi, "<\\/script")
  const title = tape.title.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
  return [
    "<!doctype html>",
    '<html lang="en"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    "<title>" + title + "</title>",
    "<style>" +
      notices() +
      fonts +
      css +
      "body{margin:0;background:" +
      themes[theme].paper +
      "}lyranim-player{max-width:1200px;margin:auto}</style>",
    '<script type="importmap">' + JSON.stringify({ imports }) + "</script>",
    "<script>" + k + "</script></head><body>",
    '<lyranim-player mode="' +
      mode +
      '" theme="' +
      theme +
      '" time="' +
      time +
      '"' +
      (options.autoplay ? " autoplay" : "") +
      (options.controls === false ? ' controls="false"' : "") +
      ">",
    '<script type="application/json">' + safe(tape) + "</script></lyranim-player>",
    '<script type="module">import * as L from "lyranim"; L.defineLyranim();',
    'const el=document.querySelector("lyranim-player");const p=await el.ready;',
    options.state ? "Object.assign(p.state," + safe(options.state) + ");p.seek(p.time);" : "",
    "</script></body></html>",
  ].join("\n")
}
