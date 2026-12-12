import { brotliDecompressSync } from "node:zlib"
import { createServer } from "node:http"
import { readFileSync } from "node:fs"
import { dirname, join, basename } from "node:path"
import { stripTypeScriptTypes } from "node:module"
import { fileURLToPath } from "node:url"
import { once } from "node:events"
import { spawn } from "node:child_process"
import { standaloneHTML } from "./standalone.mjs"

const katex = dirname(fileURLToPath(import.meta.resolve("katex")))
const resources =
  typeof PACKED_STUDIO !== "undefined"
    ? JSON.parse(
        brotliDecompressSync(readFileSync(new URL("./studio.br", import.meta.url))).toString(),
      )
    : {}
const read = (p) => resources[p] ?? readFileSync(new URL(p, import.meta.url), "utf8")
const assets = new Map([
  ["/", "index.html"],
  ["/app.js", "app.js"],
  ["/studio.css", "studio.css"],
  ["/sandbox", "sandbox.html"],
])
const policy =
  "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:"
const isolated =
  "default-src 'none'; frame-ancestors 'self'; base-uri 'none'; worker-src blob:; script-src 'unsafe-inline' 'unsafe-eval' blob:"
const json = "application/json",
  js = "text/javascript",
  css = "text/css",
  html = "text/html"

// Erase types without evaluating the author's program. Keep line and column
// positions intact for the inspector. The outer function allows top-level return.
function strip(body) {
  const code = body.replace(/^([ \t]*)export[ \t]+default\b/m, (s) => "return".padStart(s.length))
  return stripTypeScriptTypes("function lesson(L){\n" + code + "\n}")
    .split("\n")
    .slice(1, -1)
    .join("\n")
}

export async function studio({ file, port = 4477, open = false } = {}) {
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw Error("Invalid port")
  const project = file
    ? {
        name: basename(file),
        source: readFileSync(file, "utf8"),
        lang: /\.tsx?$/i.test(file) ? "ts" : /\.(tex|tikz)$/i.test(file) ? "tikz" : "json",
      }
    : null
  const engine = read("../dist/index.js")
  const server = createServer(async (req, res) => {
    const url = req.url,
      host = "127.0.0.1:" + server.address().port
    const send = (type, body, status = 200) => {
      res.writeHead(status, {
        "Content-Type": type + "; charset=utf-8",
        "Content-Security-Policy": url === "/sandbox" ? isolated : policy,
        "Cross-Origin-Resource-Policy": "same-origin",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store",
      })
      res.end(body)
    }
    try {
      if (
        req.headers.host !== host ||
        (req.headers.origin && req.headers.origin !== "http://" + host) ||
        req.headers["sec-fetch-site"] === "cross-site"
      )
        return send(json, "null", 403)
      if (req.method === "POST" && ["/strip", "/html"].includes(url)) {
        if (req.headers.origin !== "http://" + host || req.headers["content-type"] !== json)
          return send(json, "null", 403)
        const data = []
        let n = 0
        for await (const chunk of req) {
          if ((n += chunk.length) > 16000000) return send(json, "null", 413)
          data.push(chunk)
        }
        const { source, tape, options } = JSON.parse(Buffer.concat(data).toString())
        return send("text/plain", url === "/strip" ? strip(source) : standaloneHTML(tape, options))
      }
      if (req.method !== "GET") return send(json, "null", 405)
      if (url === "/api") return send("text/plain", read("../dist/index.d.ts"))
      if (url === "/project") return send(json, JSON.stringify(project))
      if (url === "/engine.js")
        return send(js, engine.replaceAll(/from\s*["']katex["']/g, 'from"/katex/katex.mjs"'))
      if (url === "/kernel")
        return send(
          json,
          JSON.stringify([
            readFileSync(join(katex, "katex.min.js"), "utf8"),
            engine,
            read("./studio/worker.js"),
          ]),
        )
      if (url === "/player.css") return send(css, read("../src/player/style.css"))
      if (assets.has(url))
        return send(
          url.endsWith(".css") ? css : url.endsWith(".js") ? js : html,
          read("./studio/" + assets.get(url)),
        )
      if (/^\/katex\/(katex\.mjs|katex\.min\.css|fonts\/[\w-]+\.woff2?)$/.test(url))
        return send(
          url.endsWith(".css")
            ? css
            : url.endsWith(".js") || url.endsWith(".mjs")
              ? js
              : "font/woff2",
          readFileSync(join(katex, url.slice(7))),
        )
      send(json, "null", 404)
    } catch (e) {
      send("text/plain", e.message, 400)
    }
  })
  server.listen(port, "127.0.0.1")
  await once(server, "listening")
  const url = "http://127.0.0.1:" + server.address().port + "/"
  console.log("Lyranim Studio  " + url)
  if (open) {
    const opener =
      process.platform === "darwin"
        ? "open"
        : process.platform === "win32"
          ? "explorer.exe"
          : "xdg-open"
    spawn(opener, [url], { stdio: "ignore" })
      .on("error", () => console.log("Open " + url + " in your browser."))
      .unref()
  }
  return server
}
