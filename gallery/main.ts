import "katex/dist/katex.min.css"
import "../src/player/style.css"
import "./app.css"
import {
  player,
  tapeBytes,
  adaptTape,
  type LyranimTapeV1,
  type Mode,
  type Player,
  type Theme,
  type Slider,
} from "../src/index.js"
import { showcase } from "../src/showcase/index.js"
import { evaluate } from "./sandbox.js"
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
  custom: LyranimTapeV1 | undefined,
  editing = false
const number = (n: number) => String(n + 1).padStart(2, "0")
const buttons = showcase.map((t, i) => {
  const tile = document.createElement("button")
  tile.className = "tile"
  tile.dataset.search = (t.title + " " + t.metadata!.group + " " + number(i)).toLowerCase()
  const preview = document.createElement("span")
  preview.className = "preview"
  preview.style.backgroundPosition = "center " + (i / 23) * 100 + "%"
  const title = document.createElement("span"),
    category = document.createElement("small")
  category.textContent = number(i) + "  /  " + t.metadata!.group
  title.append(category, t.title)
  tile.append(preview, title)
  list.append(tile)
  tile.onclick = () => select(i, true)
  return tile
})
get<HTMLInputElement>("search").oninput = (e) => {
  const q = (e.target as HTMLInputElement).value.toLowerCase().trim()
  buttons.forEach((b) => (b.hidden = !b.dataset.search!.includes(q)))
  list.classList.toggle(
    "empty",
    buttons.every((b) => b.hidden),
  )
}
function readingRoom() {
  // Keep one absolute clock for a continuous class. Each plate has its own clock origin.
  const sliders: Slider[] = []
  const blocks = showcase.map((t, i) => {
    const b = structuredClone(t.blocks[0]),
      offset = i * 10
    b.start = offset
    sliders.push(
      ...(t.sliders ?? []).map((x) => ({ ...x, name: "p" + i + "-" + x.name, blockId: b.id })),
    )
    for (const item of b.items) {
      for (const e of item.effects ?? []) e.start += offset
      const m = item.kind === "model" ? item.model : item.kind === "redraw" ? item : null
      if (m) {
        m.timing.start += offset
        if (m.slider) m.slider = "p" + i + "-" + m.slider
      }
    }
    return b
  })
  return { version: 1 as const, title: "Lyranim • 24 studies", duration: 240, blocks, sliders }
}
function pressed(id: string, value: boolean) {
  get(id).setAttribute("aria-pressed", String(value))
}
function info(t: LyranimTapeV1) {
  get("counter").textContent = number(index) + " / 24"
  buttons.forEach((b, i) => b.setAttribute("aria-current", String(i === index)))
  const active = buttons[index]
  if (
    active.offsetTop - list.offsetTop < list.scrollTop ||
    active.offsetTop - list.offsetTop + active.offsetHeight > list.scrollTop + list.clientHeight
  )
    list.scrollTop = active.offsetTop - list.offsetTop - 60
  const hint = t.blocks
    .flatMap((b) => b.items)
    .some((x) => x.kind === "model" && x.model.type === "mesh")
    ? "Drag the surface to orbit."
    : t.blocks
          .flatMap((b) => b.items)
          .some((x) => x.kind === "model" && x.model.type === "triangle")
      ? "Drag a cyan vertex to reconstruct the triangle."
      : t.sliders?.length
        ? "Move the slider to explore. Reset resumes the timeline."
        : "Select any formula to copy its LaTeX."
  get("hint").textContent = hint
  tapeBytes(t).then(
    (n) => (get("download").textContent = (n / 1000).toFixed(2) + " KB gzip · JSON ↓"),
  )
}
function show(t: LyranimTapeV1, autoplay = false, at = 0.45) {
  const full = mode === "classroom" && !custom
  current?.destroy()
  current = player(get("stage"), full ? readingRoom() : t, {
    mode,
    theme,
    time: (full ? index * 10 : 0) + t.duration * at,
    autoplay,
  })
  pressed("classroom", mode === "classroom")
  pressed("cinema", mode === "cinema")
  get("theme").textContent = theme === "warm-monograph" ? "☾ Dark" : "☼ Paper"
  info(t)
}
function select(i: number, play = false) {
  index = (i + 24) % 24
  custom = undefined
  history.replaceState(null, "", "#" + number(index))
  const t = showcase[index]
  theme = t.theme ?? "obsidian-cinema"
  if (mode === "classroom" && current?.tape.blocks.length === 24) {
    current.pause()
    current.seek(index * 10 + (play ? 0 : 4.5), true)
    if (play) current.play()
    info(t)
  } else show(t, play, play ? 0 : 0.45)
  reset()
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
  theme = theme === "warm-monograph" ? "obsidian-cinema" : "warm-monograph"
  current.setTheme(theme)
  get("theme").textContent = theme === "warm-monograph" ? "☾ Dark" : "☼ Paper"
}
get("download").onclick = () =>
  download(
    JSON.stringify(custom ?? showcase[index], null, 2),
    "lyranim-" + number(index) + ".json",
    "application/json",
  )
function toggle(value: boolean) {
  editing = value
  pressed("edit", editing)
  pressed("gallery", !editing)
  get("editor").hidden = !editing
  if (value) {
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
function reset() {
  status.textContent = "⌘ / Ctrl + Enter to run. Only run code you trust."
  const t = showcase[index]
  source.value =
    language.value === "JSON"
      ? JSON.stringify(t, null, 2)
      : `// Edit the current tape or start from New example.
const heading = tape.blocks[0].items[2]
const title: string = ${JSON.stringify(t.title)}
heading.value = title
heading.color = "amber"

// L contains the full TypeScript API.
const { Indicate } = L
heading.effects = Indicate(heading, { duration: 1.5 }).actions.map(a => a.effect)
return tape`
}
get("revert").onclick = () => select(index)
language.onchange = () => {
  reset()
  if (language.value === "JSON" && custom) source.value = JSON.stringify(custom, null, 2)
}
get("example").onclick = () => {
  language.value = "TypeScript"
  source.value = starter
  status.textContent = "Run to preview the new scene."
}
async function run() {
  get("run").disabled = true
  status.textContent = "Compiling…"
  try {
    const raw =
      language.value === "JSON" ? source.value : await evaluate(source.value, showcase[index])
    const t = adaptTape(JSON.parse(raw))
    custom = t
    show(t, true, 0)
    await current.ready
    status.textContent =
      t.title + " · " + t.duration + " seconds · " + t.blocks.length + " block(s)"
  } catch (e) {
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
select(Math.max(0, (Number(location.hash.slice(1)) || 22) - 1))
setInterval(() => {
  if (mode !== "classroom" || custom) return
  const next = Math.min(23, Math.floor(current.time / 10))
  if (next !== index) {
    index = next
    info(showcase[index])
    if (!editing) reset()
  }
}, 180)
