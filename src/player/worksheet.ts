import { preparePaper, fontStyle } from "./styles.js"
import { type State } from "../models.js"
import { type LyranimTapeV1, type Stroke } from "../tape.js"
import { Frame, html, svg } from "./frame.js"
import { latexText, macroDefinitions, worksheetPicture } from "../tikz/export.js"
import { type FrameOptions, type Snapshot, measuredStill, snapshot } from "./still.js"
import { themes } from "../tape.js"
export function download(data: string, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }))
  const a = document.createElement("a")
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}
function texPage(t: LyranimTapeV1, frames: Frame[]) {
  const lines = [
    "\\documentclass{article}",
    "\\usepackage[margin=16mm]{geometry}",
    "\\usepackage{amsmath,amssymb,tikz,graphicx,cancel}",
    "\\providecommand{\\htmlId}[2]{#2}",
    ...macroDefinitions(frames[0].macros),
    "\\begin{document}",
    ...(frames.length === 1 &&
    frames[0].block.items.some((p) => p.kind === "text" && p.value === t.title)
      ? []
      : ["\\section*{" + latexText(t.title) + "}"]),
  ]
  for (const f of frames) {
    const legacy = f.block.items.find((i) => i.kind === "legacy")
    if (legacy?.kind === "legacy") {
      const b = legacy.block
      lines.push("\\subsection*{" + latexText(b.title) + "}")
      for (const v of [
        b.before,
        b.tex ? "\\[" + b.tex + "\\]" : null,
        b.text,
        b.after,
        b.question,
        b.answer,
      ])
        if (v)
          lines.push(
            v
              .split(/(\$[^$]+\$|\\\[[\s\S]*?\\\])/g)
              .map((p, i) => (i % 2 ? p : latexText(p)))
              .join("") + "\\par",
          )
    }
    lines.push("\\noindent\\resizebox{\\linewidth}{!}{%", worksheetPicture(f), "}\\par")
  }
  return lines.concat("\\end{document}").join("\n")
}
async function vectorPage(frames: Frame[], s?: Snapshot) {
  const height = s ? 540 : frames.reduce((s, f) => s + f.block.height, 0)
  const root = document.createElementNS("http://www.w3.org/2000/svg", "svg")
  root.setAttribute("width", "960")
  root.setAttribute("height", String(height))
  root.setAttribute("viewBox", "0 0 960 " + height)
  const style = svg("style", root)
  const rules: string[] = []
  const scope = frames[0].root.getRootNode()
  // A blog's own .katex rules do not belong in an isolated SVG.
  const sheets =
    scope instanceof ShadowRoot
      ? [...scope.styleSheets, fontStyle(document)?.sheet]
      : document.styleSheets
  for (const sheet of sheets) {
    if (!sheet) continue
    try {
      for (const rule of sheet.cssRules) {
        if (rule instanceof CSSFontFaceRule && rule.cssText.includes("KaTeX")) {
          const match = rule.cssText.match(/url\(["']?([^"')]+\.woff2)["']?\)/)
          if (!match) {
            if (rule.cssText.includes("data:")) rules.push(rule.cssText)
            continue
          }
          const blob = await (await fetch(new URL(match[1], sheet.href ?? location.href))).blob()
          const data = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader()
            reader.onload = () => resolve(String(reader.result))
            reader.onerror = reject
            reader.readAsDataURL(blob)
          })
          rules.push(rule.cssText.replace(/src:[^;]+;/, "src:url(" + data + ") format('woff2');"))
        } else if (rule instanceof CSSStyleRule && /\.ly-|\.katex/.test(rule.selectorText))
          rules.push(rule.cssText)
      }
    } catch {
      /* Cross-origin stylesheets may not expose their rules. */
    }
  }
  style.textContent = rules.join("\n")
  let y = 0
  for (const f of frames) {
    const paper = themes[f.theme].paper
    if (!s || s.background)
      svg("rect", root, { y, width: 960, height: s ? 540 : f.block.height, fill: paper })
    const camera = s?.camera ?? { x: 0, y, zoom: 1 }
    const layer = svg("g", root, {
      transform: "translate(" + camera.x + "," + camera.y + ") scale(" + camera.zoom + ")",
    })
    layer.append(f.stage.cloneNode(true))
    const foreign = svg("foreignObject", layer, { width: 960, height: f.block.height })
    const div = html("div", "ly-frame", foreign)
    div.style.cssText = f.root.style.cssText
    // The SVG rectangle is the paper. Only the math layer belongs above the paths.
    div.style.background = "transparent"
    div.style.setProperty("--paper", paper)
    div.append(f.layer.cloneNode(true))
    layer.append(f.notes.cloneNode(true))
    y += f.block.height
  }
  return new XMLSerializer().serializeToString(root)
}
export async function worksheet(
  t: LyranimTapeV1,
  state: State,
  notes: Stroke[],
  format: "tex" | "svg" | "pdf",
) {
  const host = html("div", "ly-paper", document.body)
  const page = preparePaper(host, format === "pdf")
  page.style.setProperty("--paper", "#FAF8F3")
  try {
    const frames = t.blocks.map((b) => new Frame(page, t, b, "warm-monograph", true))
    const render = () =>
      frames.forEach((f, i) => f.render(t.blocks[i + 1]?.start ?? t.duration, state, notes))
    render()
    await document.fonts.ready
    render()
    if (page.querySelector("[data-broken]")) throw Error("Cannot export invalid math")
    if (format === "tex") return texPage(t, frames)
    if (format === "svg") return await vectorPage(frames)
    await window.print()
    return ""
  } finally {
    host.remove()
  }
}

export function toSVG(
  tape: LyranimTapeV1,
  timestampMs = tape.duration * 1000,
  options: FrameOptions = {},
) {
  const s = snapshot(tape, timestampMs, options)
  return measuredStill(s, (f) => vectorPage([f], s))
}
