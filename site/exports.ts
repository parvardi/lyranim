import { type SharedScene, toTikzTexMeasured, toSVG, encodeScene, themes } from "../src/index"
import { get, download, notify, copy } from "./ui"

const safe = (x: unknown) =>
  JSON.stringify(x).replaceAll("<", "\\u003c").replaceAll(">", "\\u003e").replaceAll("&", "\\u0026")
function element(s: SharedScene) {
  return (
    '<lyranim-player mode="' +
    s.mode +
    '" theme="' +
    s.theme +
    '" time="' +
    s.time +
    '" rate="' +
    s.rate +
    '">\n' +
    '<script type="application/json">' +
    safe(s.tape) +
    "</script>\n" +
    '<script type="application/json" data-lyranim-view>' +
    safe({ state: s.state, notes: s.notes }) +
    "</script>\n</lyranim-player>"
  )
}
let bundle: Promise<string> | undefined
async function standalone(s: SharedScene) {
  bundle ??= fetch("./lyranim-embed.global.js").then((r) => {
    if (!r.ok) {
      bundle = undefined
      throw Error("Could not load the offline renderer")
    }
    return r.text()
  })
  const engine = (await bundle).replace(/<\/script/gi, "<\\/script")
  const title = s.tape.title
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
  return (
    '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' +
    title +
    "</title><style>body{margin:0;background:" +
    themes[s.theme!].paper +
    "}lyranim-player{display:block;margin:auto;max-width:1200px}</style><body>" +
    element(s) +
    "<script>" +
    engine +
    "</script></body></html>"
  )
}
export function exportsUI(snapshot: () => SharedScene, pause: () => void) {
  const drawer = get<HTMLDialogElement>("exports")
  get("export").onclick = () => {
    pause()
    const s = snapshot()
    get("frameAt").textContent = s.tape.title + " · " + s.time!.toFixed(2) + " s"
    drawer.showModal()
  }
  get("formats").onclick = async (e) => {
    const btn = (e.target as Element).closest<HTMLButtonElement>("[data-format]")
    if (!btn) return
    btn.disabled = true
    try {
      const s = snapshot(),
        ext = btn.dataset.format!
      const { tape, time = 0, theme, state, notes } = s
      const name = (
        tape.title.replace(/[^\p{L}\d_-]+/gu, "-").replace(/^-+|-+$/g, "") || "scene"
      ).slice(0, 96)
      const opts = { theme, state, notes }
      if (ext === "embed") {
        const base =
          location.protocol.startsWith("http") &&
          !["127.0.0.1", "localhost", "[::1]"].includes(location.hostname)
            ? document.baseURI
            : "https://parvardi.github.io/lyranim/"
        const src = new URL("./lyranim-embed.global.js", base).href
        drawer.close()
        await copy('<script defer src="' + src + '"></script>\n' + element(s), "Player HTML copied")
      } else {
        const data =
          ext === "html"
            ? await standalone(s)
            : ext === "tex"
              ? await toTikzTexMeasured(tape, time * 1000, opts)
              : ext === "svg"
                ? await toSVG(tape, time * 1000, opts)
                : JSON.stringify({ ...tape, theme }, null, 2)
        download(
          name + "." + ext,
          data,
          (
            {
              tex: "application/x-tex",
              svg: "image/svg+xml",
              html: "text/html",
              json: "application/json",
            } as Record<string, string>
          )[ext],
        )
        drawer.close()
      }
    } catch (err) {
      drawer.close()
      notify(String(err))
    } finally {
      btn.disabled = false
    }
  }
  get("share").onclick = async () => {
    try {
      const { tape, ...view } = snapshot()
      const hash = await encodeScene(tape, view)
      const url = new URL(location.href)
      url.hash = hash
      history.replaceState(null, "", url)
      await copy(url.href, "Scene link copied")
    } catch (e) {
      notify(String(e))
    }
  }
}
