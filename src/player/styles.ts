// A bundle normally scopes KaTeX inside shadow DOM. Offscreen vector
// export and outline extraction briefly need the same type metrics.
let css = ""
export function installMeasurements(style: string) {
  css = style
}
export function preparePaper(root: HTMLElement) {
  if (css) {
    const sheet = root.ownerDocument.createElement("style")
    sheet.textContent = css
    root.prepend(sheet)
  }
}
