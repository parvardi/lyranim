import katex, { type KatexOptions } from "katex"
import type { XY } from "../math.js"
import { type Box } from "../layout/index.js"
const forbidden =
  /\\(?:def|gdef|edef|xdef|let|futurelet|newcommand|renewcommand|providecommand|includegraphics|htmlStyle|htmlData|htmlClass|href|url|input|write|global|catcode|require|csname|verb|openout|read|usepackage)\b/i
export function instrument(source: string) {
  let serial = 0
  // Double braces are marks at formula level. Leave TeX's own nested argument groups intact.
  let out = "",
    depth = 0
  const plain = !/[\\{}]/.test(source)
  for (let i = 0; i < source.length; i++) {
    const c = source[i]
    if (c === "\\") {
      out += c + (source[++i] ?? "")
      continue
    }
    if (
      !depth &&
      source.startsWith("{{", i) &&
      !/[a-zA-Z]$/.test(out.match(/\\[a-zA-Z]+$/)?.[0] ?? "")
    ) {
      let j = i + 2,
        k = 0
      for (; j < source.length; j++) {
        if (source[j] === "\\") {
          j++
          continue
        }
        if (!k && source.startsWith("}}", j)) break
        if (source[j] === "{") k++
        if (source[j] === "}") k--
      }
      if (j >= source.length) throw Error("Unclosed token")
      out += "\\htmlId{ly" + serial++ + "}{" + source.slice(i + 2, j) + "}"
      i = j + 1
      continue
    }
    if (c === "{") depth++
    if (c === "}") depth--
    if (plain && /[a-zA-Z0-9]/.test(c) && !["^", "_"].includes(source[i - 1]))
      out += "\\htmlId{ly" + serial++ + "}{" + c + "}"
    else out += c
  }
  return out
}
export function copyTex(source: string) {
  return source.replace(/\\htmlId\{[\w-]+\}/g, "")
}
export function checkedOptions(
  source: string,
  macros: Record<string, string> = {},
  display = true,
): KatexOptions {
  if (!source.trim() || source.length > 8192 || forbidden.test(source))
    throw Error("Unsafe or empty formula")
  if (
    Object.keys(macros).length > 64 ||
    Object.entries(macros).some(
      ([key, v]) =>
        !/^\\[a-zA-Z]{1,40}$/.test(key) ||
        typeof v !== "string" ||
        v.length > 256 ||
        forbidden.test(v),
    )
  )
    throw Error("Invalid macro")
  return {
    displayMode: display,
    output: "html",
    strict: "ignore",
    throwOnError: true,
    maxSize: 12,
    maxExpand: 500,
    macros: { ...macros },
    trust(context) {
      if (context.command === "\\htmlId" && /^[a-zA-Z][\w-]{0,79}$/.test(context.id)) return true
      throw Error("Untrusted math command " + context.command)
    },
  }
}
export function markup(source: string, macros: Record<string, string> = {}, display = true) {
  const options = checkedOptions(source, macros, display)
  return katex.renderToString(instrument(source), options)
}
export function typeset(
  el: HTMLElement,
  source: string,
  macros?: Record<string, string>,
  display = true,
) {
  delete el.dataset.broken
  el.classList.remove("ly-error")
  el.dataset.latex = copyTex(source)
  el.setAttribute("aria-label", el.dataset.latex)
  el.setAttribute("role", "math")
  try {
    el.innerHTML = markup(source, macros, display)
    const keys = new Set<string>()
    for (const node of el.querySelectorAll<HTMLElement>("[id]")) {
      if (keys.has(node.id)) throw Error("Duplicate token " + node.id)
      keys.add(node.id)
      node.dataset.term = node.id
      node.removeAttribute("id")
    }
  } catch (e) {
    el.textContent = source
    el.dataset.broken = String(e)
    el.classList.add("ly-error")
  }
}
export function logicalBox(el: Element, root: HTMLElement): Box {
  const a = el.getBoundingClientRect(),
    b = root.getBoundingClientRect(),
    scale = b.width / root.offsetWidth || 1
  return {
    x: (a.left - b.left) / scale,
    y: (a.top - b.top) / scale,
    w: a.width / scale,
    h: a.height / scale,
  }
}
export function terms(el: HTMLElement, root: HTMLElement) {
  return [...el.querySelectorAll<HTMLElement>("[data-term]")].map((node) => {
    const box = logicalBox(node, root),
      id = node.dataset.term!
    return {
      node,
      box,
      id,
      key: /^ly\d+$/.test(id) ? node.textContent! : id,
      at: [box.x + box.w / 2, box.y + box.h / 2] as XY,
    }
  })
}
export function matches(from: string[], to: string[]) {
  const used = new Map<string, number>()
  return to.map((key) => {
    const indices = from.flatMap((v, i) => (v === key ? [i] : []))
    const count = used.get(key) ?? 0
    used.set(key, count + 1)
    return indices[count % indices.length] ?? -1
  })
}
