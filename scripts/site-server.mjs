import { createServer } from "node:http"
import { once } from "node:events"
import { readFile } from "node:fs/promises"
import { resolve, sep, extname } from "node:path"

export async function siteServer(prefix = "/lyranim/", dir = "site/dist") {
  const base = resolve(dir)
  const mime = {
    html: "text/html",
    js: "text/javascript",
    json: "application/json",
    css: "text/css",
    svg: "image/svg+xml",
    wav: "audio/wav",
    vtt: "text/vtt",
    png: "image/png",
    webp: "image/webp",
    woff2: "font/woff2",
    woff: "font/woff",
    ttf: "font/ttf",
  }
  const server = createServer(async (req, res) => {
    try {
      let path = decodeURIComponent(new URL(req.url, "http://localhost").pathname)
      if (!path.startsWith(prefix)) throw Error("outside base")
      if (path.endsWith("/")) path += "index.html"
      const file = resolve(base, path.slice(prefix.length))
      if (!file.startsWith(base + sep)) throw Error("outside site")
      const data = await readFile(file)
      const type = mime[extname(file).slice(1)] ?? "text/plain"
      res.setHeader("Content-Type", type)
      res.setHeader("X-Content-Type-Options", "nosniff")
      res.setHeader("Accept-Ranges", "bytes")
      const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? "")
      if (range) {
        const start = Number(range[1]),
          end = range[2] ? Number(range[2]) : data.length - 1
        if (start >= data.length || end >= data.length || start > end)
          return res.writeHead(416).end()
        res.writeHead(206, {
          "Content-Range": "bytes " + start + "-" + end + "/" + data.length,
          "Content-Length": end - start + 1,
        })
        return res.end(data.subarray(start, end + 1))
      }
      res.writeHead(200, { "Content-Length": data.length })
      res.end(data)
    } catch {
      res.writeHead(404).end()
    }
  })
  server.listen(0, "127.0.0.1")
  await once(server, "listening")
  return { url: "http://127.0.0.1:" + server.address().port + prefix, close: () => server.close() }
}
export function observeErrors(page, errors, base) {
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 450)))
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text().slice(0, 280))
  })
  page.on("response", (r) => {
    if (r.status() >= 400) errors.push(r.status() + " " + r.url().slice(0, 150))
    if (base && r.url().startsWith("http") && !r.url().startsWith(base))
      errors.push("Unexpected request " + r.url().slice(0, 150))
  })
  page.on("requestfailed", (req) =>
    errors.push(req.failure()?.errorText + " " + req.url().slice(0, 150)),
  )
}
