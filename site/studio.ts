import "katex/dist/katex.min.css"
import "../src/player/style.css"
import "./common.css"
import "./studio.css"
import {
  adaptTape,
  parseTape,
  fromTikz,
  player,
  decodeScene,
  toTikzTexMeasured,
  type LyranimTapeV1,
  type SharedScene,
  type Player,
  type Mode,
  type Theme,
  type Stroke,
} from "../src/index"
import { restoreState } from "../src/web/share"
import { get, notify, copy, icon, download } from "./ui"
import {
  hero,
  studies,
  catalogue,
  catalogueReady,
  lesson,
  bookState,
  localState,
} from "./catalogue"
import { code, updateEditor, bindSource, jsonRanges, typedRanges, type Language } from "./editor"
import { runTypeScript, stopWorker, preloadCompiler } from "./worker"
import { exportsUI } from "./exports"
import { constructions } from "../src/capabilities/templates"

const algebra = String.raw`// Run once to enable live edits.
const size: number = 58
const x = L.tex("x(y+z)", [480, 245], {
  size,
  color: "cyan"
})

return L.scene("The distributive law",
  function* () {
    yield L.cue("factor")
    yield L.Write(x)
    yield L.wait(0.5)
    yield L.cue("expand")
    yield L.TransformMatchingTex(
      x, "xy+xz", {
        duration: 2.5,
        pathArc: 1.1,
        trail: true
      }
    )
    yield L.wait(1)
  }
)`

const preview = get("preview"),
  workspace = get("workspace")
const scrub = get<HTMLInputElement>("scrub"),
  rate = get<HTMLSelectElement>("rate")
const title = get("title"),
  status = get("status")
const setIndex = catalogue(
  (i) => openStudy(i),
  (lang, body) => {
    pause()
    stopWorker()
    drafts = {}
    source = ""
    editorTab(lang, lang === "dsl" ? JSON.stringify(JSON.parse(body), null, 2) : body)
    void refresh()
    window.scrollTo(0, 0)
  },
)
let p: Player | undefined,
  tape = studies[0],
  index = 0
let mode: Mode = "cinema",
  theme: Theme = "obsidian-cinema"
let lang: Language = "tikz",
  liveTS = false
let drafts: Partial<Record<Language, string>> = {}
let generation = 0,
  revision = 0,
  activeBook = false,
  bookNotes: Stroke[] = []
let source = "",
  custom = false,
  expanded = false,
  dirty = false,
  refreshing = false
const ext = { dsl: "json", ts: "ts", tikz: "tex" }

function typedDraft() {
  // Only the bundled example is inserted as a literal. All external scene
  // data is serialized, and TypeScript always needs an explicit Run.
  if (tape === studies[0])
    return (
      "const diagram: string = String.raw\x60" +
      hero +
      '\x60\n\nreturn L.fromTikz(diagram, {\n  title: "Cubic Bézier curve"\n})'
    )
  return "const tape = " + JSON.stringify(tape, null, 2) + "\n\nreturn L.parseTape(tape)"
}

function report(message: string, error = false) {
  status.textContent = message
  status.classList.toggle("problem", error)
}
function updateTheme(value: Theme) {
  theme = value
  const dark = value === "obsidian-cinema"
  document.documentElement.classList.toggle("light", !dark)
  const button = get("theme")
  button.title = dark ? "Warm monograph" : "Obsidian cinema"
  button.setAttribute("aria-label", "Use " + button.title.toLowerCase() + " theme")
  icon(button, dark ? "sun" : "moon")
  document.documentElement.dataset.theme = theme
}
function updateLayout() {
  const wide = mode === "classroom" || expanded
  workspace.classList.toggle("wide", wide)
  workspace.classList.toggle("large", expanded)
  get("classroom").setAttribute("aria-pressed", String(mode === "classroom"))
  get("cinema").setAttribute("aria-pressed", String(mode === "cinema"))
  icon(get("expand"), expanded ? "collapse" : "expand")
  get("expand").title = expanded ? "Restore editor" : "Expand preview"
  get("expand").setAttribute("aria-label", get("expand").title)
}
function info() {
  title.textContent = tape.title
  const bezier = index === 0 && (!custom || tape.title === studies[0].title)
  preview.classList.toggle("hero", bezier)
  const message =
    mode === "classroom"
      ? "Scroll to review earlier work. Return to live to follow the playhead."
      : bezier
        ? "Drag the gold points, adjust t or select part of the equation."
        : index === 13 && !custom
          ? "Drag a vertex and watch the nine points move together."
          : tape.sliders?.length
            ? "Scrub a parameter, or press Reset to follow the animation."
            : "Click a shape to inspect its source. Drag across an equation to select it."
  get("hint").querySelector("span")!.textContent = message
  setIndex(custom ? -1 : index)
  scrub.max = String(tape.duration)
}
function editorTab(next: Language, text: string) {
  lang = next
  liveTS = false
  drafts[next] = text
  stopWorker()
  for (const el of document.querySelectorAll<HTMLElement>("[data-lang]"))
    el.setAttribute("aria-pressed", String(el.dataset.lang === lang))
  get("run").hidden = lang !== "ts"
  if (lang === "ts") preloadCompiler()
  updateEditor(lang, text)
}
function openSource() {
  const raw = index === 0 ? hero : JSON.stringify(tape, null, 2)
  drafts = {}
  editorTab(index === 0 ? "tikz" : "dsl", raw)
  source = raw
  bindSource(
    raw,
    tape.blocks.map((b) => b.id),
    index ? jsonRanges(raw, tape) : [],
  )
}
function syncPlay() {
  const name = p?.playing ? "Pause" : "Play",
    button = get("play")
  if (button.dataset.action !== name) {
    button.dataset.action = name
    button.setAttribute("aria-label", name)
    icon(button, name.toLowerCase())
  }
}
const offset = () => (activeBook ? lesson().blocks[index].start : 0)
function currentTime() {
  return Math.min(tape.duration, Math.max(0, (p?.time ?? 0) - offset()))
}
function fill(input: HTMLInputElement) {
  input.style.setProperty(
    "--percent",
    (100 * (+input.value - Number(input.min))) / (Number(input.max) - Number(input.min)) + "%",
  )
}
function sync() {
  if (!p) return
  if (activeBook) {
    const next = lesson().blocks.findLastIndex((b) => b.start <= p!.time)
    if (next >= 0 && next !== index) {
      index = next
      tape = studies[index]
      info()
      openSource()
      report("Live classroom")
    }
  }
  const t = currentTime()
  scrub.value = String(t)
  fill(scrub)
  get("time").textContent = t.toFixed(2) + " / " + tape.duration.toFixed(2)
  p.root.querySelectorAll<HTMLInputElement>(".ly-sliders input").forEach(fill)
  syncPlay()
  dirty = true
}
function pause() {
  p?.pause()
  syncPlay()
}
function seek(t: number) {
  if (!p) return
  pause()
  const local = Math.max(
    0,
    Math.min(t, tape.duration - (activeBook && index < studies.length - 1 ? 1e-6 : 0)),
  )
  p.seek(offset() + local, true)
  sync()
}
function snapshot(): SharedScene {
  if (!p) throw Error("No preview yet")
  const point = structuredClone(activeBook ? localState(p.state, index) : p.state)
  const notes = activeBook ? p.notes.filter((n) => n.blockId === tape.blocks[0].id) : p.notes
  const draft =
    source && source === code.value && (lang !== "dsl" || source !== JSON.stringify(tape, null, 2))
      ? { lang, source }
      : undefined
  return {
    tape,
    time: currentTime(),
    rate: p.playbackRate,
    theme,
    mode,
    notes,
    state: point,
    draft,
  }
}
exportsUI(snapshot, pause)

// Keep the board, block-local ink, camera and scroll offsets in 960 px
// logical coordinates. Only the outer viewing window fits narrow devices.
let nativePaper = false
let stopSizing: (() => void) | undefined
function fitClassroom(root: HTMLElement) {
  const viewport = root.querySelector<HTMLElement>(".ly-viewport")!
  const scrollTop = viewport.scrollTop
  const wrapper = document.createElement("div")
  wrapper.className = "sheet-view"
  viewport.before(wrapper)
  wrapper.append(viewport)
  const toggle = document.createElement("button")
  toggle.className = "paper-size"
  toggle.type = "button"
  root.querySelector(".ly-controls")!.append(toggle)
  let last = 0
  function resize() {
    const width = wrapper.clientWidth
    if (!width || width === last) return
    last = width
    const gutter = viewport.offsetWidth - viewport.clientWidth
    const full = 960 + gutter
    toggle.hidden = width >= full
    toggle.textContent = nativePaper ? "Fit page" : "100%"
    toggle.title = nativePaper ? "Fit the whole page" : "Read at native size"
    toggle.setAttribute("aria-label", toggle.title)
    if (width >= full || nativePaper) {
      wrapper.style.height = ""
      viewport.style.removeProperty("width")
      viewport.style.removeProperty("height")
      viewport.style.removeProperty("transform")
      return
    }
    const ratio = width / full
    const rows = Math.max(1, Math.min(3, Math.floor((innerHeight * 0.76) / (540 * ratio))))
    const height = Math.min(
      viewport.querySelector<HTMLElement>(".ly-page")!.offsetHeight,
      rows * 540,
    )
    viewport.style.width = full + "px"
    viewport.style.height = height + "px"
    viewport.style.transform = "scale(" + ratio + ")"
    viewport.scrollLeft = 0
    wrapper.style.height = height * ratio + "px"
  }
  toggle.onclick = () => {
    nativePaper = !nativePaper
    last = 0
    resize()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(wrapper)
  resize()
  viewport.scrollTop = scrollTop
  return () => observer.disconnect()
}

async function mount(
  scene: LyranimTapeV1,
  id: number,
  time: number,
  book: boolean,
  view?: SharedScene,
  resume = false,
) {
  const holder = document.createElement("div")
  holder.className = "pending"
  preview.append(holder)
  let next: Player | undefined
  try {
    const data = book ? lesson() : scene
    const t0 = book ? data.blocks[index].start : 0
    const end = scene.duration - (book && index < studies.length - 1 ? 1e-6 : 0)
    if (activeBook && p) bookNotes = p.notes
    if (book && view?.notes) {
      bookNotes = bookNotes.filter((note) => note.blockId !== scene.blocks[0].id).concat(view.notes)
    }
    next = player(holder, data, {
      theme,
      mode,
      time: t0 + Math.min(time, end),
      playbackRate: Number(rate.value),
      notes: book ? bookNotes : view?.notes,
      onTimeUpdate: () => {
        if (next && p === next && !refreshing) sync()
      },
      onEnd: syncPlay,
    })
    if (view?.state) {
      restoreState(next.state, book ? bookState(view.state, index) : view.state)
      next.seek(next.time, true)
    }
    await next.ready
    if (id !== generation) {
      next.destroy()
      holder.remove()
      return false
    }
    const old = p?.root.parentElement
    stopSizing?.()
    p?.destroy()
    old?.remove()
    p = next
    activeBook = book
    tape = scene
    holder.className = ""
    info()
    stopSizing = mode === "classroom" ? fitClassroom(p.root) : undefined
    if (resume) p.play()
    sync()
    return true
  } catch (e) {
    next?.destroy()
    holder.remove()
    throw e
  }
}
function completed(start: number, id: number, kind = "edit") {
  preview.getBoundingClientRect()
  const ms = performance.now() - start
  report(
    kind === "edit"
      ? "Preview updated in " + ms.toFixed(1) + " ms"
      : kind === "shared"
        ? "Shared scene loaded"
        : "Ready to edit",
  )
  document.dispatchEvent(new CustomEvent("lyranim-preview", { detail: { id, ms, lang, kind } }))
}
function fail(e: unknown, id: number) {
  if (id === generation) report(e instanceof Error ? e.message : String(e), true)
}
async function refresh() {
  const start = performance.now(),
    id = ++generation
  const text = code.value
  drafts[lang] = text
  updateEditor(lang)
  if (lang === "ts" && !liveTS) {
    report("Run to enable live edits")
    return
  }
  try {
    let next: LyranimTapeV1,
      ranges: ReturnType<typeof jsonRanges> = []
    if (lang === "ts") {
      const data = await runTypeScript(text)
      if (id !== generation) return
      next = parseTape(data)
      ranges = typedRanges(text)
    } else if (lang === "tikz") {
      next = fromTikz(text, {
        title:
          text === hero
            ? studies[0].title
            : (constructions.find((t) => t.lang === "tikz" && t.source === text)?.title ??
              "TikZ diagram"),
      })
    } else {
      const data = JSON.parse(text)
      next = adaptTape(data)
      ranges = jsonRanges(text, data)
    }
    const resume = !!p?.playing
    const time =
      !p || source === "" || currentTime() >= tape.duration - 0.001 ? next.duration : currentTime()
    if (!(await mount(next, id, time, false, undefined, resume))) return
    source = text
    custom = JSON.stringify(tape) !== JSON.stringify(studies[index])
    bindSource(
      source,
      tape.blocks.map((b) => b.id),
      ranges,
    )
    info()
    completed(start, id)
  } catch (e) {
    fail(e, id)
  }
}
async function select(next: Language) {
  if (next === lang) return
  const id = ++generation
  pause()
  stopWorker()
  try {
    let nextSource = drafts[next]
    if (nextSource === undefined) {
      if (next === "ts") nextSource = typedDraft()
      else if (next === "dsl") nextSource = JSON.stringify(tape, null, 2)
      else {
        const s = snapshot()
        nextSource = await toTikzTexMeasured(tape, (s.time ?? 0) * 1000, {
          theme,
          state: s.state,
          notes: s.notes,
        })
      }
    }
    if (id !== generation) return
    editorTab(next, nextSource)
    source = ""
    if (next === "ts") {
      if (nextSource === typedDraft()) {
        source = nextSource
        bindSource(
          source,
          tape.blocks.map((b) => b.id),
          typedRanges(source),
        )
      }
      report("Run to preview the TypeScript draft")
      return
    }
    if (
      (next === "dsl" && nextSource === JSON.stringify(tape, null, 2)) ||
      (next === "tikz" && tape === studies[0] && nextSource === hero)
    ) {
      source = nextSource
      bindSource(
        source,
        tape.blocks.map((b) => b.id),
        next === "dsl" ? jsonRanges(source, tape) : [],
      )
      report("Ready to edit")
      return
    }
    await refresh()
  } catch (e) {
    fail(e, id)
  }
}
function resetLink() {
  if (location.hash) history.replaceState(null, "", location.pathname + location.search)
}
async function openStudy(i: number, scroll = true) {
  const id = ++generation,
    start = performance.now()
  if (scroll) resetLink()
  index = i
  custom = false
  tape = studies[i]
  openSource()
  info()
  const t = index === 0 ? tape.duration : tape.duration * 0.75
  try {
    if (activeBook && mode === "classroom" && p) {
      seek(t)
    } else if (!(await mount(tape, id, t, mode === "classroom"))) return
    completed(start, id, "study")
    if (scroll) window.scrollTo(0, 0)
  } catch (e) {
    fail(e, id)
  }
}

async function shared() {
  const id = ++generation,
    start = performance.now()
  try {
    const [view] = await Promise.all([decodeScene(location.hash), catalogueReady])
    if (id !== generation) return
    const key = JSON.stringify(view.tape)
    const i = studies.findIndex((t) => JSON.stringify(t) === key)
    index = Math.max(0, i)
    custom = i < 0
    mode = view.mode ?? "cinema"
    updateTheme(view.theme ?? view.tape.theme ?? "obsidian-cinema")
    if (view.rate !== undefined) {
      if (![...rate.options].some((o) => o.value === String(view.rate)))
        rate.add(new Option(view.rate + "×", String(view.rate)))
      rate.value = String(view.rate)
    }
    updateLayout()
    if (
      !(await mount(
        view.tape,
        id,
        view.time ?? view.tape.duration,
        !custom && mode === "classroom",
        view,
      ))
    )
      return
    drafts = {}
    const draft = view.draft
    const text = draft?.source ?? JSON.stringify(tape, null, 2)
    editorTab(draft?.lang ?? "dsl", text)
    source = text
    let ranges = lang === "ts" ? typedRanges(text) : []
    if (lang === "dsl") {
      try {
        ranges = jsonRanges(text, draft ? JSON.parse(text) : tape)
      } catch {
        /* A malformed draft must not prevent playback of the validated tape. */
      }
    }
    bindSource(
      text,
      tape.blocks.map((b) => b.id),
      ranges,
    )
    if (lang === "ts") report("Shared code is paused. Review before Run.")
    else completed(start, id, "shared")
    window.scrollTo(0, 0)
  } catch (e) {
    if (id !== generation) return
    if (!p) await openStudy(0, false)
    notify("The scene link could not be opened. " + String(e))
  }
}
async function changeMode(next: Mode) {
  if (mode === next || !p) return
  const view = snapshot(),
    resume = p.playing
  const id = ++generation
  mode = next
  updateLayout()
  try {
    if (!(await mount(tape, id, view.time!, !custom && mode === "classroom", view, resume))) return
    if (mode === "classroom") get("stage").scrollIntoView({ block: "nearest" })
  } catch (e) {
    fail(e, id)
  }
}

let count = 0,
  last = performance.now(),
  checked = 0
function sample(now: number) {
  count++
  if (now - last > 500) {
    get("fps").textContent = Math.round((count * 1000) / (now - last)) + " FPS"
    count = 0
    last = now
  }
  if (p && dirty && now - checked >= 220) {
    dirty = false
    checked = now
    refreshing = true
    try {
      const report = p.audit()
      const issues = [...report.overlaps, ...report.clipped, ...report.broken, ...report.contrast]
      const el = get("issues")
      el.textContent = issues.length
        ? issues.length + " issue" + (issues.length > 1 ? "s" : "")
        : "0 collisions"
      el.title =
        issues.join("\n") ||
        "No overlaps, clipping, broken formulas or contrast issues in this frame"
      el.classList.toggle("problem", !!issues.length)
    } catch (e) {
      get("issues").textContent = "Check failed"
      get("issues").classList.add("problem")
      fail(e, generation)
    } finally {
      refreshing = false
    }
  }
  requestAnimationFrame(sample)
}

get("theme").onclick = () => {
  updateTheme(theme === "obsidian-cinema" ? "warm-monograph" : "obsidian-cinema")
  p?.setTheme(theme)
  sync()
}
get("cinema").onclick = () => changeMode("cinema")
get("classroom").onclick = () => changeMode("classroom")
get("expand").onclick = () => {
  expanded = !expanded
  updateLayout()
  get("stage").scrollIntoView({ block: "nearest" })
}
get("previous").onclick = () => openStudy(index > 1 ? index - 1 : studies.length - 1)
get("next").onclick = () => openStudy((index % 36) + 1)
get("example").onclick = () => {
  ++generation
  pause()
  get<HTMLDialogElement>("chooser").close()
  drafts = {}
  source = ""
  editorTab("ts", algebra)
  report("Run to preview the TypeScript draft")
  window.scrollTo(0, 0)
}
get("reset").onclick = async () => {
  if (!p) return
  if (activeBook) bookNotes = p.notes
  const id = ++generation
  try {
    await mount(tape, id, index === 0 ? tape.duration : tape.duration * 0.75, activeBook, {
      ...snapshot(),
      state: undefined,
    })
  } catch (e) {
    fail(e, id)
  }
}
get("play").onclick = () => {
  if (!p) return
  if (p.playing) pause()
  else {
    if (currentTime() >= tape.duration - 0.00001) seek(0)
    p.play()
  }
  syncPlay()
}
get("restart").onclick = () => seek(0)
scrub.oninput = () => seek(+scrub.value)
rate.onchange = () => {
  if (p) p.playbackRate = Number(rate.value)
}
get("run").onclick = () => {
  if (lang === "ts") {
    liveTS = true
    report("Running in sandbox…")
    refresh()
  }
}
get("languages").onclick = (e) => {
  const next = (e.target as HTMLElement).closest<HTMLElement>("[data-lang]")?.dataset.lang
  if (next) select(next as Language)
}
code.oninput = () => {
  if (code.value !== drafts[lang]) refresh()
}
const file = get<HTMLInputElement>("file")
get("open").onclick = () => file.click()
file.onchange = async () => {
  const f = file.files?.[0]
  if (!f) return
  file.value = ""
  const n = ++revision
  const data = await f.text()
  if (n !== revision) return
  editorTab(/\.ts$/i.test(f.name) ? "ts" : /\.(tex|tikz)$/i.test(f.name) ? "tikz" : "dsl", data)
  source = ""
  await refresh()
}
get("copy").onclick = () => copy(code.value, "Source copied")
get("save").onclick = () => download("lesson." + ext[lang], code.value, "text/plain")
document.addEventListener("keydown", (e) => {
  if (document.querySelector("dialog[open]")) return
  if (e.key === "Escape" && expanded) get("expand").click()
  if (e.ctrlKey || e.metaKey) {
    const id = ({ s: "save", k: "reference", enter: "run" } as Record<string, string>)[
      e.key.toLowerCase()
    ]
    if (id) {
      e.preventDefault()
      get(id).click()
    }
    return
  }
  if ((e.target as HTMLElement).closest("textarea,button,select,input,a,.ly-viewport")) return
  if (e.key === " ") {
    e.preventDefault()
    get("play").click()
  }
  if (e.key === "," || e.key === ".") seek(currentTime() + (e.key === "," ? -1 : 1) / 60)
})
// Move keyboard focus without replacing a shared scene in the address bar.
get("skip").onclick = (event) => {
  event.preventDefault()
  preview.focus({ preventScroll: true })
  preview.scrollIntoView({ block: "nearest" })
}
function route() {
  if (location.hash.startsWith("#scene=")) return shared()
  if (location.hash === "#showcase") get("showcase").scrollIntoView()
}
window.addEventListener("hashchange", route)
updateTheme(theme)
updateLayout()
requestAnimationFrame(sample)
if (location.hash.startsWith("#scene=")) void shared()
else void openStudy(0, false).then(route)
