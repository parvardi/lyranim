import { createRequire } from "node:module"
import { readFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"
const root = fileURLToPath(new URL("../", import.meta.url))
const katex = dirname(fileURLToPath(import.meta.resolve("katex")))
const shell = `<!doctype html><meta charset="utf-8"><title>Lyranim rendering stage</title>
<link rel="stylesheet" href="/katex/katex.min.css"><link rel="stylesheet" href="/style.css">
<style>body{margin:0;background:#070B14}#mount{width:960px}</style>
<script type="importmap">{"imports":{"katex":"/katex/katex.mjs"}}</script>
<div id="mount"></div>
<script type="module">
import * as L from "/dist/index.js"
window.L=L
window.load=async (tape,opts={})=>{
 window.p?.destroy()
 window.p=L.player(document.querySelector("#mount"),tape,{controls:false,...opts})
 await p.ready
}
window.at=async f=>{
 p.seek(f*p.tape.duration)
 await document.fonts.ready
 const r=p.audit()
 await document.fonts.ready
 return p.audit()
}
</script>`
export async function browserSession(hidpi = false, { unlocked = false } = {}) {
  const { chromium } = await import("playwright").catch(() => {
    try {
      return createRequire(join(process.cwd(), "package.json"))("playwright")
    } catch {
      throw Error(
        "Install playwright and run npx playwright install chromium to use browser checks.",
      )
    }
  })
  const browser = await chromium.launch({
    args: unlocked ? ["--disable-frame-rate-limit", "--disable-gpu-vsync"] : [],
  })
  try {
    const page = await browser.newPage({
      viewport: { width: 960, height: 540 },
      deviceScaleFactor: hidpi ? 2 : 1,
    })
    const errors = []
    page.on("pageerror", (e) => {
      errors.push(String(e))
      console.error(e)
    })
    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url())
      const p = url.pathname
      if (url.origin !== "http://lyranim.local") return route.abort()
      if (p === "/") return route.fulfill({ body: shell, contentType: "text/html" })
      let file
      if (p === "/style.css") file = join(root, "src/player/style.css")
      if (/^\/dist\/[\w/-]+\.js$/.test(p)) file = join(root, p)
      if (/^\/katex\/(katex\.mjs|katex\.min\.css|fonts\/[\w-]+\.woff2?)$/.test(p))
        file = join(katex, p.slice(7))
      if (!file) return route.abort()
      const contentType = p.endsWith("css")
        ? "text/css"
        : p.endsWith("js")
          ? "text/javascript"
          : "font/woff2"
      await route.fulfill({ body: await readFile(file), contentType })
    })
    await page.goto("http://lyranim.local/")
    await page.waitForFunction(() => window.L !== undefined, null, { timeout: 8000 })
    return { page, errors, close: () => browser.close() }
  } catch (e) {
    await browser.close()
    throw e
  }
}
