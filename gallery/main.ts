import "katex/dist/katex.min.css"
import "../src/player/style.css"
import "./app.css"
import {
  player,
  canOrbit,
  fromTikz,
  tapeBytes,
  renderPosterSvg,
  adaptTape,
  type LyranimTapeV1,
  type Mode,
  type Player,
  type Theme,
  type Stroke,
} from "../src/index.js"
import { showcase, classroomShowcase } from "../src/showcase/index.js"
import { evaluate } from "./sandbox.js"
import theorem from "../examples/theorem-stage.mjs?raw"
import projection from "../examples/projection.tex?raw"
import { matches, studyKeywords } from "./search.js"
import { download } from "../src/player/worksheet.js"
const get = <T extends HTMLElement = HTMLButtonElement>(id: string) =>
  document.getElementById(id) as T
const list = get("list"),
  source = get<HTMLTextAreaElement>("source"),
  language = get<HTMLSelectElement>("language"),
  status = get("status")
let index = 0,
  mode: Mode = "cinema",
  theme: Theme = "obsidian-cinema",
  current: Player,
  classroomNotes: Stroke[] = [],
  showingClass = false,
  custom: LyranimTapeV1 | undefined,
  editorIndex = 0,
  preferred: Theme | undefined,
  revision = 0
const drafts = new Map<string, string>()
const number = (n: number) => String(n + 1).padStart(2, "0")
get("studies").textContent = showcase.length + " studies"
const buttons = showcase.map((t, i) => {
  const tile = document.createElement("button")
  tile.className = "tile"
  tile.dataset.search = studyKeywords(t)
  const preview = document.createElement("span")
  preview.className = "preview"
  preview.style.backgroundPosition = "center " + (i / (showcase.length - 1)) * 100 + "%"
  preview.style.backgroundSize = "100% " + showcase.length * 100 + "%"
  const title = document.createElement("span"),
    category = document.createElement("small")
  category.textContent = number(i) + "  /  " + t.metadata!.group
  title.append(category, t.title)
  tile.append(preview, title)
  list.append(tile)
  tile.onclick = () => {
    select(i, true)
    if (matchMedia("(max-width: 1050px)").matches) {
      get("stage").scrollIntoView({ block: "center" })
      current.root.querySelector<HTMLElement>(".ly-viewport")!.focus({ preventScroll: true })
    }
  }
  return tile
})
get<HTMLInputElement>("search").oninput = (e) => {
  const match = matches((e.target as HTMLInputElement).value)
  buttons.forEach((b) => (b.hidden = !match(b.dataset.search!)))
  const count = buttons.filter((b) => !b.hidden).length
  list.classList.toggle("empty", !count)
  get("studies").textContent = count + (count === 1 ? " study" : " studies")
  list.scrollTop = 0
  if (count === showcase.length) reveal()
}
function reveal() {
  if (matchMedia("(max-width: 1050px)").matches) return
  const active = buttons[index]
  if (active.hidden) return
  if (
    active.offsetTop < list.scrollTop ||
    active.offsetTop + active.offsetHeight > list.scrollTop + list.clientHeight
  ) {
    const previous = buttons
      .slice(0, index)
      .reverse()
      .find((b) => !b.hidden)
    list.scrollTop = (previous ?? active).offsetTop
  }
}
new ResizeObserver(reveal).observe(list)
function updatePan() {
  get("pan").hidden = mode !== "classroom" || get("stage").clientWidth >= 960
}
new ResizeObserver(updatePan).observe(get("stage"))
function themeAction() {
  const paper = theme === "warm-monograph"
  const button = get("theme")
  button.firstElementChild!.textContent = paper ? "☾" : "☼"
  button.lastElementChild!.textContent = paper ? " Dark" : " Paper"
  button.title = paper ? "Switch to obsidian cinema" : "Switch to warm monograph"
  button.setAttribute("aria-label", button.title)
}
function pressed(id: string, value: boolean) {
  get(id).setAttribute("aria-pressed", String(value))
}
function info(t: LyranimTapeV1) {
  get("counter").textContent = number(index) + " / " + showcase.length
  buttons.forEach((b, i) => b.setAttribute("aria-current", String(i === index)))
  reveal()
  const content = t.blocks.flatMap((b) => b.items)
  const hint = content.some((x) => x.kind === "model" && canOrbit(x.model))
    ? "Drag the surface to orbit."
    : content.some((x) => x.kind === "model" && x.model.type === "triangle")
      ? "Drag a cyan vertex to reconstruct the triangle."
      : content.some(
            (x) => x.kind === "model" && x.model.type === "tikz" && x.model.draggable !== false,
          )
        ? "Drag a base point to update the construction."
        : content.some((x) => x.kind === "model" && x.model.type === "ode" && x.model.handle)
          ? "Drag the coral point to change the initial state."
          : content.some((x) => "reason" in x && x.reason)
            ? "Click a justification to inspect the proof step."
            : t.sliders?.length
              ? "Move the slider to explore. Reset resumes the timeline."
              : "Select any formula to copy its LaTeX."
  get("hint").textContent = hint
  const view = current
  const activeTheme = theme
  tapeBytes({ ...t, theme }).then((n) => {
    if (view === current && theme === activeTheme && t === (custom ?? showcase[index]))
      get("download").textContent = (n / 1000).toFixed(2) + " KB gzip · JSON ↓"
  })
}
function show(t: LyranimTapeV1, autoplay = false, at = 0.45) {
  const full = mode === "classroom" && !custom
  if (showingClass) classroomNotes = current.notes
  current?.destroy()
  showingClass = full
  current = player(get("stage"), full ? classroomShowcase() : t, {
    mode,
    theme,
    notes: full ? classroomNotes : undefined,
    time: (full ? index * 10 : 0) + t.duration * at,
    autoplay,
  })
  pressed("classroom", mode === "classroom")
  pressed("cinema", mode === "cinema")
  themeAction()
  updatePan()
  info(t)
}
function select(i: number, play = false) {
  revision++
  index = (i + showcase.length) % showcase.length
  custom = undefined
  if (location.hash !== "#" + number(index)) history.replaceState(null, "", "#" + number(index))
  const t = showcase[index]
  if (mode === "classroom" && showingClass) {
    current.pause()
    current.seek(index * 10 + (play ? 0 : 4.5), true)
    if (play) current.play()
    info(t)
  } else {
    theme = preferred ?? t.theme ?? "obsidian-cinema"
    show(t, play, play ? 0 : 0.45)
  }
  editorIndex = index
  refreshEditor()
}
function changeMode(v: Mode) {
  if (mode === v) return
  const t = custom ?? showcase[index],
    at = (current.time - (mode === "classroom" && !custom ? index * 10 : 0)) / t.duration
  mode = v
  show(t, current.playing, at)
}
get("prev").onclick = () => select(index - 1, true)
get("next").onclick = () => select(index + 1, true)
get("cinema").onclick = () => changeMode("cinema")
get("classroom").onclick = () => changeMode("classroom")
get("theme").onclick = () => {
  preferred = theme = theme === "warm-monograph" ? "obsidian-cinema" : "warm-monograph"
  current.setTheme(theme)
  themeAction()
  info(custom ?? showcase[index])
}
get("download").onclick = () =>
  download(
    JSON.stringify({ ...(custom ?? showcase[index]), theme }, null, 2),
    "lyranim-" + number(index) + ".json",
    "application/json",
  )
get("poster").onclick = () =>
  download(
    renderPosterSvg(custom ?? showcase[index], { theme }),
    "lyranim-" + number(index) + ".svg",
    "image/svg+xml",
  )
function toggle(value: boolean) {
  pressed("edit", value)
  pressed("gallery", !value)
  get("editor").hidden = !value
  if (value) {
    editorIndex = index
    refreshEditor()
    source.focus({ preventScroll: true })
    get("editor").scrollIntoView({ block: "nearest" })
  }
}
get("edit").onclick = () => toggle(true)
get("gallery").onclick = () => toggle(false)
const starter = `const { scene, tex, Write, TransformMatchingTex, Indicate, wait } = L
return scene("Distribution", function* () {
  const size: number = 72
  const x = tex("{{x}}({{y}}+{{z}})", [480, 270], { size, color: "cyan" })
  yield Write(x)
  yield wait(0.5)
  yield TransformMatchingTex(x, "{{x}}{{y}}+{{x}}{{z}}", {
    duration: 2.5, pathArc: 1.4
  })
  yield Indicate(x)
})`
const key = () => number(editorIndex) + ":" + language.value
function refreshEditor() {
  const t = showcase[editorIndex]
  status.textContent =
    "Study " +
    number(editorIndex) +
    " · ⌘ / Ctrl + Enter to run." +
    (language.value === "TypeScript" ? " Only run code you trust." : "")
  source.value =
    drafts.get(key()) ??
    (language.value === "JSON"
      ? JSON.stringify(custom ?? t, null, 2)
      : language.value === "TikZ"
        ? projection
        : `// Edit the current tape or start from New example.
const heading = tape.blocks[0].items[2]
const title: string = ${JSON.stringify(t.title)}
heading.value = title
heading.color = "amber"

// L contains the full TypeScript API.
const { Indicate } = L
heading.effects = Indicate(heading, { duration: 1.5 }).actions.map(a => a.effect)
return tape`)
  source.scrollTop = 0
}
source.oninput = () => {
  drafts.set(key(), source.value)
}
get("revert").onclick = () => {
  for (const name of drafts.keys())
    if (name.startsWith(number(editorIndex) + ":")) drafts.delete(name)
  select(editorIndex)
}
language.onchange = refreshEditor
get("example").onclick = () => {
  if (language.value === "JSON") language.value = "TypeScript"
  source.value = language.value === "TikZ" ? projection : starter
  drafts.set(key(), source.value)
  status.textContent = "Run to preview the new scene."
}
get("proof").onclick = () => {
  language.value = "TypeScript"
  source.value = theorem.replace("export default ", "") + "\nreturn theoremLesson(L)"
  drafts.set(key(), source.value)
  status.textContent = "Run the proof, then download its SVG poster."
}
async function run() {
  if (get("run").disabled) return
  const requested = ++revision
  get("run").disabled = true
  status.textContent = "Compiling…"
  try {
    const t =
      language.value === "TikZ"
        ? fromTikz(source.value)
        : adaptTape(
            JSON.parse(
              language.value === "JSON"
                ? source.value
                : await evaluate(source.value, showcase[editorIndex]),
            ),
          )
    if (requested !== revision) return
    index = editorIndex
    custom = t
    theme = preferred ?? t.theme ?? theme
    history.replaceState(null, "", "#" + number(index))
    show(t, true, 0)
    await current.ready
    if (requested !== revision) return
    status.textContent =
      t.title + " · " + t.duration + " seconds · " + t.blocks.length + " block(s)"
    if (get("stage").getBoundingClientRect().bottom < 80)
      get("stage").scrollIntoView({ block: "nearest" })
  } catch (e) {
    if (requested !== revision) return
    status.textContent = String(e)
    if (!current.root.isConnected) {
      custom = undefined
      show(showcase[index])
    }
  } finally {
    get("run").disabled = false
  }
}
get("run").onclick = run
source.onkeydown = (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
    e.preventDefault()
    run()
  }
}
function followLink() {
  const n = Number(location.hash.slice(1))
  select(Number.isInteger(n) && n >= 1 && n <= showcase.length ? n - 1 : 25)
}
window.addEventListener("hashchange", followLink)
followLink()
setInterval(() => {
  if (mode !== "classroom" || custom) return
  const next = Math.min(showcase.length - 1, Math.floor(current.time / 10))
  if (next !== index) {
    index = next
    info(showcase[index])
    history.replaceState(null, "", "#" + number(index))
  }
}, 180)
