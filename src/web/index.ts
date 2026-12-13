import { adaptTape } from "../adapters/lyran-ai-v6.js"
import { defineLyranim } from "../element.js"
import { fromTikz } from "../tikz/index.js"
import { type LyranimTapeV1 } from "../tape.js"
export { encodeScene, decodeScene, type SceneView, type SharedScene } from "./share.js"

const selector =
  'pre > code.language-lyranim, pre.lyranim > code, pre.language-lyranim > code, script[type="text/tikz-lyranim"]'
const observers = new WeakMap<ParentNode, MutationObserver>()
const alerts = new WeakMap<Element, HTMLElement>()

/** Compile data fences only. Never execute notebook or page text as JS. */
export function readFence(source: string, tikz = false): LyranimTapeV1 {
  const s = source.trim()
  if (!s || s.length > 8000000) throw Error("Expected a nonempty Lyranim fence under 8 MB")
  return tikz || s.startsWith("\\") || s.startsWith("%") ? fromTikz(s) : adaptTape(s)
}

/** Upgrade current and newly inserted fences. The return value stops observation. */
export function autoload(root: Document | HTMLElement | ShadowRoot = document) {
  defineLyranim()
  observers.get(root)?.disconnect()
  const doc = root.ownerDocument ?? document
  let headResult: Element | undefined
  // HTML parsers put an initial non-executable script in the implicit head
  // when a fragment starts with it. Keep the result visible and in order.
  function place(block: Element, el: HTMLElement, replace: boolean) {
    if (block.parentNode === doc.head && doc.body) {
      doc.body.insertBefore(
        el,
        headResult?.parentNode === doc.body ? headResult.nextSibling : doc.body.firstChild,
      )
      headResult = el
      if (replace) block.remove()
    } else if (replace) block.replaceWith(el)
    else block.after(el)
  }
  function upgrade(el: Element) {
    const tikz = el.localName === "script"
    const block = tikz ? el : el.parentElement
    if (
      !block?.parentNode ||
      el.closest("lyranim-player,[data-lyranim-ignore]") ||
      !root.contains(el) ||
      !el.textContent?.trim()
    )
      return
    const source = el.textContent
    alerts.get(block)?.remove()
    alerts.delete(block)
    const player = doc.createElement("lyranim-player")
    try {
      const tape = readFence(source, tikz)
      player.tape = tape
      for (const name of [
        "mode",
        "theme",
        "time",
        "rate",
        "autoplay",
        "loop",
        "controls",
        "captions",
      ]) {
        const attr = "data-" + name
        const value = el.getAttribute(attr) ?? block.getAttribute(attr)
        if (value !== null && (value !== "false" || name === "controls"))
          player.setAttribute(name, value)
      }
      if (!player.hasAttribute("time") && !player.hasAttribute("autoplay"))
        player.setAttribute("time", String(tape.duration))
      if (block.id) player.id = block.id
      player.setAttribute("aria-label", block.getAttribute("aria-label") ?? tape.title)
      place(block, player, true)
    } catch (e) {
      const alert = doc.createElement("output")
      alert.setAttribute("role", "alert")
      alert.setAttribute("data-lyranim-error", "")
      alert.textContent = "Lyranim: " + String(e)
      alerts.set(block, alert)
      place(block, alert, false)
    }
  }
  function scan(node: Node) {
    const el = node.nodeType === 1 ? (node as Element) : node.parentElement
    if (el?.closest("lyranim-player")) return
    const self = el?.closest(selector)
    if (self) upgrade(self)
    else if ("querySelectorAll" in node)
      (node as ParentNode).querySelectorAll(selector).forEach(upgrade)
  }
  scan(root)
  const watcher = new MutationObserver((list) => {
    for (const record of list) {
      if (record.type !== "childList") scan(record.target)
      else record.addedNodes.forEach(scan)
    }
  })
  watcher.observe(root, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ["class", "type"],
  })
  observers.set(root, watcher)
  return () => {
    watcher.disconnect()
    if (observers.get(root) === watcher) observers.delete(root)
  }
}
