import { type State } from "../models.js"
import { type LyranimTapeV1, type Stroke } from "../tape.js"
import { Frame, html, svg } from "./frame.js"
import { instrument } from "../tex/index.js"
export function download(data: string, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }))
  const a = document.createElement("a")
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}
function latexText(v: string) {
  return v.replace(
    /[\\&$#%_{}~^]/g,
    (x) =>
      ({ "\\": "\\textbackslash{}", "~": "\\textasciitilde{}", "^": "\\textasciicircum{}" })[x] ??
      "\\" + x,
  )
}
function printedMath(el: HTMLElement) {
  const ids = new Set(
    [...el.querySelectorAll<HTMLElement>(".ly-cancel")].map((n) => n.dataset.term),
  )
  if (!ids.size || !el.dataset.formula) return el.dataset.latex
  return instrument(el.dataset.formula).replace(/\\htmlId\{([\w-]+)\}/g, (_, id) =>
    ids.has(id) ? "\\cancel" : "",
  )
}
function texPage(t: LyranimTapeV1, frames: Frame[]) {
  const lines = [
    "\\documentclass{article}",
    "\\usepackage[margin=16mm]{geometry}",
    "\\usepackage{amsmath,amssymb,tikz,graphicx,cancel}",
    "\\providecommand{\\htmlId}[2]{#2}",
    ...Object.entries(frames[0].macros).map(
      ([key, value]) => "\\providecommand{" + key + "}{" + value + "}",
    ),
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
    lines.push(
      "\\noindent\\resizebox{\\linewidth}{!}{%",
      "\\begin{tikzpicture}[x=1pt,y=-1pt]",
      "\\useasboundingbox (0,0) rectangle (960," + f.block.height + ");",
    )
    for (const field of f.block.items)
      if (field.kind === "field") {
        const [x, y] = field.at,
          dx = field.width / field.rows[0].length,
          dy = field.height / field.rows.length
        field.rows.forEach((row, j) =>
          row.forEach((color, i) => {
            lines.push(
              "\\definecolor{lysample}{HTML}{" +
                color.slice(1).toUpperCase() +
                "}\\fill[lysample] (" +
                (x + i * dx).toFixed(2) +
                "," +
                (y + j * dy).toFixed(2) +
                ") rectangle ++(" +
                (dx + 0.1).toFixed(2) +
                "," +
                (dy + 0.1).toFixed(2) +
                ");",
            )
          }),
        )
      }
    for (const p of f.root.querySelectorAll<SVGPathElement>(":scope > svg > path")) {
      const hex = (key: string) => p.getAttribute(key)?.slice(1).toUpperCase()
      const style: string[] = []
      for (const [name, key] of [
        ["draw", "stroke"],
        ["fill", "fill"],
      ]) {
        const color = hex(key)
        if (!color || color.length !== 6) continue
        lines.push("\\definecolor{ly" + name + "}{HTML}{" + color + "}")
        style.push(name + "=ly" + name)
      }
      if (p.getAttribute("stroke-dasharray")?.includes(" ")) style.push("dashed")
      const d = p
        .getAttribute("d")!
        .replace(
          /[ML]([-\d.]+) ([-\d.]+)/g,
          (m, x, y) => (m[0] === "L" ? " -- " : "") + "(" + x + "," + y + ")",
        )
        .replace(
          /C([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+)/g,
          " .. controls ($1,$2) and ($3,$4) .. ($5,$6)",
        )
        .replace("Z", " -- cycle")
      lines.push(
        "\\path[" +
          style.join(",") +
          ",line width=" +
          (p.getAttribute("stroke-width") ?? 1) +
          "pt,fill opacity=" +
          Number(p.getAttribute("fill-opacity") ?? 1) * Number(p.getAttribute("opacity") ?? 1) +
          ",draw opacity=" +
          (p.getAttribute("opacity") ?? 1) +
          "] " +
          d +
          ";",
      )
    }
    for (const el of f.root.querySelectorAll<HTMLElement>(".ly-type")) {
      const body = el.dataset.latex
        ? "$\\displaystyle " + printedMath(el) + "$"
        : latexText(el.textContent ?? "")
      const anchor = el.style.transform.startsWith("translate(0")
        ? "west"
        : el.style.transform.startsWith("translate(-100%")
          ? "east"
          : "center"
      const rgb = el.style.color.match(/\d+/g)?.slice(0, 3).join(",") ?? "0,0,0"
      lines.push("\\definecolor{lytext}{RGB}{" + rgb + "}")
      lines.push(
        "\\node[text=lytext,inner sep=0pt,anchor=" +
          anchor +
          ",scale=" +
          (parseFloat(el.style.fontSize) / 10).toFixed(2) +
          "] at (" +
          parseFloat(el.style.left) +
          "," +
          parseFloat(el.style.top) +
          ") {" +
          body +
          "};",
      )
    }
    lines.push("\\end{tikzpicture}}\\par")
  }
  return lines.concat("\\end{document}").join("\n")
}
async function vectorPage(frames: Frame[]) {
  const height = frames.reduce((s, f) => s + f.block.height, 0)
  const root = document.createElementNS("http://www.w3.org/2000/svg", "svg")
  root.setAttribute("width", "960")
  root.setAttribute("height", String(height))
  const style = svg("style", root)
  const rules: string[] = []
  for (const sheet of document.styleSheets) {
    try {
      for (const rule of sheet.cssRules) {
        if (rule instanceof CSSFontFaceRule && rule.cssText.includes("KaTeX")) {
          const match = rule.cssText.match(/url\(["']?([^"')]+\.woff2)["']?\)/)
          if (!match) continue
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
    const layer = svg("g", root, { transform: "translate(0," + y + ")" })
    svg("rect", layer, { width: 960, height: f.block.height, fill: "#FAF8F3" })
    layer.append(f.stage.cloneNode(true))
    const foreign = svg("foreignObject", layer, { width: 960, height: f.block.height })
    const div = html("div", "ly-frame", foreign)
    div.style.cssText = f.root.style.cssText
    // The SVG rectangle is the paper. Only the math layer belongs above the paths.
    div.style.background = "transparent"
    div.style.setProperty("--paper", "#FAF8F3")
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
  const page = html("div", "ly-paper", document.body)
  page.style.setProperty("--paper", "#FAF8F3")
  try {
    const frames = t.blocks.map((b) => new Frame(page, t, b, "warm-monograph"))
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
    page.remove()
  }
}
