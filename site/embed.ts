import "./common.css"
import "./embed.css"
import { get, copy, notify } from "./ui"
import type * as API from "../src/index"
declare const Lyranim: typeof API

async function initialize() {
  await customElements.whenDefined("lyranim-player")
  // Wait for deferred scripts and their DOMContentLoaded observers.
  if (document.readyState !== "complete")
    await new Promise((resolve) => window.addEventListener("load", resolve, { once: true }))
  const factor = get<API.LyranimElement>("factor")
  const projection = get<API.LyranimElement>("projection")
  const octave = get<API.LyranimElement>("octave")
  const [p, diagram, voice] = await Promise.all([factor.ready, projection.ready, octave.ready])
  get("fence").textContent = "```lyranim\n" + JSON.stringify(p.tape, null, 2) + "\n```"
  const item = diagram.tape.blocks[0].items[0]
  if (item.kind === "model" && item.model.type === "tikz")
    get("tikz").textContent =
      '<script type="text/tikz-lyranim" data-theme="warm-monograph">\n' +
      item.model.source +
      "\n</script>"
  const vtt = await (await fetch("./octave.vtt")).text()
  Lyranim.syncNarration(voice, vtt, {
    audio: get<HTMLAudioElement>("audio"),
    transcript: get("transcript"),
    duration: 6,
    onError: (e) => notify(String(e)),
  })
}
document.querySelectorAll<HTMLButtonElement>("[data-copy]").forEach((b) => {
  b.onclick = () => copy(get(b.dataset.copy!).textContent!, "Copied to clipboard")
})
initialize().catch((e) => notify(String(e)))
