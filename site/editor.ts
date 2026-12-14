import { get } from "./ui"
export type Language = "ts" | "dsl" | "tikz"
export const code = get<HTMLTextAreaElement>("code")
const paint = get("highlight"),
  numbers = get("numbers"),
  position = get("position")
const editor = get("editor")
type Pair = [number, number]
type Ranges = Array<Pair[]>
export function jsonRanges(text: string, data: { blocks: { items?: object[] }[] }): Ranges {
  const objects = new WeakMap<object, Pair>()
  const stack: { key: string | number; start: number; value: Record<string | number, unknown> }[] =
    []
  for (const m of text.matchAll(/"(?:\\.|[^"\\])*"|[{}[\],:]/g)) {
    const token = m[0],
      at = m.index!
    const top = stack.at(-1)
    if (token === "{" || token === "[") {
      const value = (top ? top.value[top.key] : data) as Record<string | number, unknown>
      stack.push({ value, key: 0, start: at })
    } else if (token === "}" || token === "]") {
      const { value, start } = stack.pop()!
      if (value && typeof value === "object") objects.set(value, [start, at + 1])
    } else if (top && token === "," && Array.isArray(top.value)) top.key = Number(top.key) + 1
    else if (
      top &&
      token[0] === '"' &&
      !Array.isArray(top.value) &&
      /^\s*:/.test(text.slice(at + token.length))
    )
      top.key = JSON.parse(token)
  }
  return data.blocks.map((b) => b.items?.map((it) => objects.get(it)!) ?? [objects.get(b)!])
}
// The generated TypeScript form of a study contains an editable JSON
// literal. Inspect the same item boundaries in that literal as in DSL.
export function typedRanges(text: string): Ranges {
  const m =
    /^\s*const\s+tape\s*=\s*(\{[\s\S]*\})\s*;?\s*return\s+L\.parseTape\(\s*tape\s*\)\s*;?\s*$/.exec(
      text,
    )
  if (!m) return []
  const start = text.indexOf("{")
  try {
    const data = JSON.parse(m[1])
    return jsonRanges(m[1], data).map((items) => items.map(([a, b]) => [a + start, b + start]))
  } catch {
    return []
  }
}
let source = "",
  language: Language = "tikz",
  ranges: Ranges = [],
  ids: string[] = []
let active: HTMLElement | undefined,
  marked = 0
let row = 0,
  height = 23
function caret() {
  const left = code.value.slice(0, code.selectionStart)
  position.textContent =
    "Ln " + left.split("\n").length + " · Col " + (left.length - left.lastIndexOf("\n"))
}
function redraw() {
  const text = code.value,
    lines = text.split("\n")
  const first = Math.max(0, Math.min(lines.length - 1, row * 16 - 4))
  const last = Math.min(lines.length, row * 16 + Math.ceil(code.clientHeight / height) + 22)
  const start = first ? lines.slice(0, first).join("\n").length + 1 : 0
  const end = last < lines.length ? lines.slice(0, last).join("\n").length + 1 : text.length
  const lexer =
    language === "tikz"
      ? /(%[^\n]*)|(\\[A-Za-z]+)|(\$[^$\n]*\$)|(-?\b\d+(?:\.\d+)?)|(\([A-Za-z]+\)|\[[^\]\n]+\])/g
      : /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|(\b(?:return|yield|function|number|const|let|true|false|null|export|default)\b)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|(-?\b\d+(?:\.\d+)?)|(\bL\.\w+)/g
  const colored = document.createDocumentFragment(),
    gutter = document.createDocumentFragment()
  const spacer = (count: number, el: DocumentFragment) => {
    const box = document.createElement("div")
    box.style.height = count * height + "px"
    if (el === colored) box.style.width = Math.max(0, code.scrollWidth - 24) + "px"
    el.append(box)
  }
  spacer(first, gutter)
  spacer(first, colored)
  for (let n = first + 1; n <= last; n++) {
    const span = document.createElement(n === marked ? "mark" : "span")
    span.textContent = String(n)
    gutter.append(span, "\n")
  }
  let pos = start
  for (const m of text.matchAll(lexer)) {
    const i = m.index!
    if (i >= end) break
    if (i + m[0].length <= start) continue
    const token = document.createElement("span")
    const key = m.slice(1).findIndex(Boolean)
    token.className =
      key === 2 && language === "dsl" && /^\s*:/.test(text.slice(i + m[0].length))
        ? "symbol"
        : ["comment", "symbol", "literal", "number", "variable"][key]
    token.textContent = text.slice(Math.max(i, start), Math.min(i + m[0].length, end))
    colored.append(text.slice(pos, Math.max(i, start)), token)
    pos = i + m[0].length
  }
  colored.append(text.slice(pos, end))
  if (last < lines.length) {
    spacer(lines.length - last, colored)
    spacer(lines.length - last, gutter)
  }
  numbers.replaceChildren(gutter)
  paint.replaceChildren(colored)
}
export function scrollEditor(force = false) {
  const next = Math.floor(code.scrollTop / (16 * height))
  if (force || row !== next) {
    row = next
    redraw()
  }
  paint.scrollTop = numbers.scrollTop = code.scrollTop
  paint.scrollLeft = code.scrollLeft
}
new ResizeObserver(() => {
  height = parseFloat(getComputedStyle(code).lineHeight)
  scrollEditor(true)
}).observe(editor)
code.onscroll = () => scrollEditor()
export function updateEditor(lang: Language, value?: string) {
  language = lang
  if (value !== undefined) {
    code.value = value
    code.scrollLeft = code.scrollTop = 0
    code.setSelectionRange(0, 0)
  }
  marked = 0
  caret()
  scrollEditor(true)
}
export function bindSource(text: string, blocks: string[], spans: Ranges = []) {
  active?.classList.remove("origin")
  source = text
  ids = blocks
  ranges = spans
  active = undefined
}
function span(el: HTMLElement): Pair | undefined {
  if (code.value !== source) return
  const id = el.closest<HTMLElement>("[data-block]")?.dataset.block
  if (!id) return
  if (language === "dsl" || ranges.length)
    return ranges[ids.indexOf(id)]?.[Number(el.dataset.item ?? 0)]
  const pair = el.dataset.source?.split(":").map(Number)
  if (pair && language === "ts" && source.startsWith("const diagram: string = String.raw\x60")) {
    const offset = source.indexOf("\x60") + 1
    pair[0] += offset
    pair[1] += offset
  }
  if (pair && pair.length === 2 && pair[1] <= source.length) return pair as Pair
}
function mark(el?: HTMLElement, select = false) {
  if (active === el && !select) return
  active?.classList.remove("origin")
  active = el
  active?.classList.add("origin")
  const range = el && span(el)
  marked = range ? source.slice(0, range[0]).split("\n").length : 0
  if (range && select) {
    code.focus({ preventScroll: true })
    code.setSelectionRange(...range)
    code.scrollTop = Math.max(0, (marked - 4) * height)
    const column = range[0] - 1 - source.lastIndexOf("\n", range[0] - 1)
    const measure = document.createElement("canvas").getContext("2d")!
    measure.font = getComputedStyle(code).font
    const x = measure.measureText(
      source.slice(range[0] - column, range[0]).replaceAll("\t", "  "),
    ).width
    code.scrollLeft = x < code.clientWidth * 0.7 ? 0 : Math.max(0, x - 40)
    caret()
    if (editor.getBoundingClientRect().top >= innerHeight - 70)
      editor.scrollIntoView({ block: "nearest" })
  }
  scrollEditor(true)
}
const preview = get("preview")
const enabled = () => get("inspect").getAttribute("aria-pressed") === "true"
function target(e: PointerEvent) {
  if (enabled())
    return (e.target as Element).closest<HTMLElement>("[data-item],.ly-prose") ?? undefined
}
let down: { el?: HTMLElement; x: number; y: number } | undefined
preview.addEventListener(
  "pointerdown",
  (e) => {
    down = { el: target(e), x: e.clientX, y: e.clientY }
  },
  true,
)
preview.addEventListener("pointerup", (e) => {
  const selection = getSelection()
  if (
    down?.el &&
    Math.hypot(down.x - e.clientX, down.y - e.clientY) < 4 &&
    (!selection?.toString() || !preview.contains(selection.anchorNode))
  )
    mark(down.el, true)
  down = undefined
})
preview.onpointerover = (e) => {
  const el = target(e)
  if (!e.buttons && !down && el !== active && enabled()) mark(el)
}
preview.onpointercancel = () => {
  down = undefined
}
preview.onpointerleave = () => {
  if (document.activeElement !== code) mark()
}
get("inspect").onclick = () => {
  const on = get("stage").classList.toggle("inspecting")
  get("inspect").setAttribute("aria-pressed", String(on))
  if (!on) mark()
}
function locate() {
  caret()
  if (!enabled()) return
  mark(
    [...preview.querySelectorAll<HTMLElement>("[data-item],.ly-prose")].find((el) => {
      const r = span(el)
      return r && r[0] <= code.selectionStart && code.selectionStart < r[1]
    }),
  )
}
code.onclick = code.onkeyup = locate
code.onkeydown = (e) => {
  if (e.key === "Tab" && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
    e.preventDefault()
    code.setRangeText("  ", code.selectionStart, code.selectionEnd, "end")
    code.dispatchEvent(new InputEvent("input"))
  }
}
const split = get("split"),
  workspace = get("workspace")
function resize(percent: number) {
  const size = Math.round(Math.max(27, Math.min(60, percent)))
  workspace.style.setProperty("--width", size + "%")
  split.setAttribute("aria-valuenow", String(size))
}
split.onpointerdown = (e) => split.setPointerCapture(e.pointerId)
split.onpointermove = (e) => {
  if (split.hasPointerCapture(e.pointerId)) {
    const r = workspace.getBoundingClientRect()
    resize((100 * (e.clientX - r.left)) / r.width)
  }
}
split.onkeydown = (e) => {
  if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
    e.preventDefault()
    resize(Number(split.getAttribute("aria-valuenow")) + (e.key === "ArrowRight" ? 2 : -2))
  }
}
const api = get<HTMLDialogElement>("api"),
  query = get<HTMLInputElement>("query")
let declarations: string[] = []
get("reference").onclick = async () => {
  api.showModal()
  query.value =
    code.value.slice(code.selectionStart, code.selectionEnd).match(/^(?:L\.)?(\w+)$/)?.[1] ?? ""
  query.select()
  try {
    if (!declarations.length) declarations = (await (await fetch("./api.txt")).text()).split("\n")
    searchAPI()
  } catch {
    get("matches").textContent = "API reference unavailable."
  }
}
function searchAPI() {
  const q = query.value.trim().replace(/^L\./, "").toLowerCase()
  const rows = declarations.flatMap((line) => {
    const m =
      /^(?:\/\*\* (.*) \*\/)?(export )?(?:declare )?((?:const|type|class|function|interface) ([\w$]+).*)$/.exec(
        line,
      )
    return m && (m[2] ? m[4].toLowerCase().includes(q) : m[4].toLowerCase() === q) ? [m] : []
  })
  const rank = (m: RegExpExecArray) =>
    m[4].toLowerCase() === q ? 0 : m[4].toLowerCase().startsWith(q) ? 1 : 2
  rows.sort((a, b) => rank(a) - rank(b) || a[4].localeCompare(b[4]))
  const result = get("matches")
  result.replaceChildren(
    ...rows.map((m) => {
      const article = document.createElement("article"),
        name = document.createElement("strong"),
        pre = document.createElement("pre")
      name.textContent = m[4] + (m[2] ? "" : " (internal)")
      pre.textContent = m[3].replace(/([,:;])/g, "$1 ")
      article.append(name, pre)
      if (m[1]) article.append(m[1])
      return article
    }),
  )
  if (!rows.length) result.textContent = "No matching names"
  result.scrollTop = 0
}
query.oninput = searchAPI
