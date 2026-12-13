// The global script scopes KaTeX in shadow DOM. Use the same boundary
// while measuring a still, a worksheet or a glyph on an unrelated page.
import type { PlayerStyles } from "../element.js"

let bundle: PlayerStyles | undefined
export function installMeasurements(styles: PlayerStyles) {
  bundle = styles
}
export function fontStyle(doc: Document) {
  const existing = doc.querySelector<HTMLStyleElement>("style[data-lyranim-fonts]")
  if (existing || !bundle) return existing
  const sheet = doc.createElement("style")
  sheet.dataset.lyranimFonts = ""
  sheet.textContent = bundle.fonts
  doc.head.append(sheet)
  return sheet
}
export function preparePaper(root: HTMLElement, print = false) {
  if (!bundle) return root
  fontStyle(root.ownerDocument)
  const paper = root.cloneNode(false) as HTMLElement
  root.className = print ? "ly-paper" : ""
  root.style.cssText = "display:contents;zoom:1"
  const shadow = root.attachShadow({ mode: "open" })
  const sheet = root.ownerDocument.createElement("style")
  sheet.textContent = bundle.css
  shadow.append(sheet, paper)
  if (print) {
    // Only page-level print rules must cross the shadow boundary, to
    // show the sheet in place of the host site in the print dialog.
    const media = root.ownerDocument.createElement("style")
    media.media = "print"
    media.textContent = [...sheet.sheet!.cssRules]
      .filter((r) => r instanceof CSSMediaRule && r.conditionText === "print")
      .map((r) => r.cssText)
      .join("")
    root.append(media)
  }
  return paper
}
