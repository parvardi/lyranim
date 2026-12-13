const paths: Record<string, string> = {
  code: "M8 6l-6 6 6 6m8-12 6 6-6 6M14 3l-4 18",
  grid: "M3 3h7v7H3zm11 0h7v7h-7zM3 14h7v7H3zm11 0h7v7h-7z",
  book: "M12 6c-3-2-6-2-10-1v14c4-1 7-1 10 1 3-2 6-2 10-1V5c-4-1-7-1-10 1zm0 0v14",
  github:
    "M9 21.6v-3.1c-3 .7-3.7-1.4-3.7-1.4C4.7 16 4 15.8 4 15.8m11 5.8v-3.8c0-1.1-.4-1.8-.9-2.2 3.1-.4 6.4-1.5 6.4-6.9 0-1.5-.5-2.6-1.4-3.6.1-.4.6-1.8-.1-3.2-1.3-.3-3.1.8-3.9 1.3a13 13 0 0 0-6.2 0C8 2.7 6.3 1.6 5 1.9c-.7 1.4-.2 2.8-.1 3.2C4 6.1 3.5 7.2 3.5 8.7c0 5.4 3.2 6.5 6.4 6.9-.6.5-.9 1.3-.9 2.3v.6",
  sun: "M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0M12 1v2m0 18v2M1 12h2m18 0h2M4 4l1.5 1.5m13 13L20 20M4 20l1.5-1.5m13-13L20 4",
  moon: "M21 13A9 9 0 1 1 11 3a7 7 0 0 0 10 10Z",
  link: "M10 13a5 5 0 0 0 7.2.2l3-3a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7.2-.2l-3 3a5 5 0 0 0 7 7l2-2",
  download: "M12 3v12m-5-5 5 5 5-5M3 15v5h18v-5",
  left: "M15 5l-7 7 7 7",
  right: "M9 5l7 7-7 7",
  down: "M6 9l6 6 6-6",
  close: "M5 5l14 14M19 5 5 19",
  film: "M3 5h18v14H3zM3 9h18M7 5v4m5-4v4m5-4v4",
  layers: "M12 3 2 8l10 5 10-5zM2 12l10 5 10-5M2 16l10 5 10-5",
  play: "M6.5 4v16l13-8Z",
  pause: "M6.5 4h3v16h-3zm8 0h3v16h-3z",
  folder: "M3 20V5a1 1 0 0 1 1-1h6l3 3h6a2 2 0 0 1 2 2v1M3 20l3-10h16l-3 10Z",
  copy: "M9 9h12v12H9zM5 15H3V3h12v2",
  inspect: "M3 9V3h6m6 0h6v6M3 15v6h6m2-10 10 4-4 2-2 4Z",
  expand: "M8 3H3v5m13-5h5v5M3 16v5h5m8 0h5v-5",
  collapse: "M3 8h5V3m8 0v5h5M3 16h5v5m8 0v-5h5",
  restart: "M3 4v6h6m-6 0a9 9 0 1 1 1 7",
  move: "M12 2v20M2 12h20M9 5l3-3 3 3M9 19l3 3 3-3M5 9l-3 3 3 3m14-6 3 3-3 3",
  search: "M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0M16 16l5 5",
  tex: "M3 9V5h14v4M10 5v13m-3 0h6m3-3 6 6m0-6-6 6",
  file: "M5 2h9l5 5v15H5zM14 2v6h5M8 12h8m-8 5h6",
  image: "M3 4h18v16H3zM7 9h.01M3 17l6-5 4 3 3-4 5 5",
  check: "M4 12l5 5L20 6",
}
export const get = <T extends HTMLElement = HTMLButtonElement>(id: string) =>
  document.getElementById(id) as T
export function icon(el: HTMLElement, name: string) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg")
  svg.setAttribute("viewBox", "0 0 24 24")
  svg.setAttribute("aria-hidden", "true")
  svg.setAttribute("class", "ui-icon icon-" + name)
  const path = document.createElementNS(svg.namespaceURI, "path")
  path.setAttribute("d", paths[name])
  svg.append(path)
  el.replaceChildren(svg)
}
document.querySelectorAll<HTMLElement>("[data-icon]").forEach((el) => icon(el, el.dataset.icon!))
let toastTimer = 0
export function notify(message: string) {
  const toast = get("toast")
  toast.textContent = message
  toast.hidden = false
  clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => (toast.hidden = true), 3600)
}
export function download(filename: string, data: string, type: string) {
  const link = document.createElement("a")
  link.href = URL.createObjectURL(new Blob([data], { type }))
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
  notify("Saved " + filename)
}
export async function copy(text: string, message: string) {
  try {
    await navigator.clipboard.writeText(text)
    notify(message)
  } catch {
    const dialog = get<HTMLDialogElement>("manual")
    const box = dialog.querySelector("textarea")!
    box.value = text
    dialog.showModal()
    box.select()
  }
}
for (const dialog of document.querySelectorAll("dialog"))
  dialog.addEventListener("click", (e) => {
    if (e.target !== dialog) return
    const r = dialog.getBoundingClientRect()
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
      dialog.close()
  })
