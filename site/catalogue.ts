import { fromTikz, parseTape, type LyranimTapeV1, type State } from "../src/index"
import { assembleBook } from "../src/showcase/book"
import { matches, studyKeywords } from "../gallery/search"
import geometry from "./hero.tex?raw"
import { get } from "./ui"
import { constructions } from "../src/capabilities/templates"

export const hero = geometry.trim()
export const studies = [fromTikz(hero, { title: "Cubic Bézier curve" })]
export const domains = [
  { title: "Calculus & Analysis", ids: [1, 2, 3, 4, 5, 6, 7, 27, 36] },
  { title: "Complex & Number Theory", ids: [8, 9, 10, 11, 12] },
  { title: "Euclidean, Spherical & Hyperbolic Geometry", ids: [13, 14, 15, 16, 25, 26, 30] },
  { title: "Linear Algebra & Combinatorics", ids: [17, 18, 19, 20, 33] },
  { title: "3D Surfaces & Physics", ids: [21, 22, 23, 31, 32, 35] },
  { title: "Homological Algebra & Formal Lean Proofs", ids: [24, 28, 29, 34] },
]
const indices = domains.flatMap((g) => g.ids)
if (indices.length !== 36 || new Set(indices).size !== 36 || indices.some((i) => i < 1 || i > 36))
  throw Error("Incomplete study index")
export function number(n: number) {
  return n.toString().padStart(2, "0")
}
// Generate coordinates once at build time. Browser math libraries can
// differ in the last bit, affecting identity when a link changes hands.
export const catalogueReady = fetch("./catalogue.json").then(async (response) => {
  if (!response.ok) throw Error("Unable to fetch the showcase")
  const data = await response.json()
  if (!Array.isArray(data) || data.length !== 36) throw Error("Incomplete showcase")
  studies.push(...data.map(parseTape))
})
function studyIndex() {
  return studies.map((t, i) =>
    i
      ? studyKeywords(t) + " " + domains.find((d) => d.ids.includes(i))!.title.toLowerCase()
      : "bezier cubic curve studio starter",
  )
}
export function catalogue(
  load: (n: number) => void,
  openTemplate: (lang: "dsl" | "tikz", text: string) => void,
) {
  const domain = get<HTMLSelectElement>("domain"),
    search = get<HTMLInputElement>("search")
  const list = get("collection"),
    chooser = get<HTMLDialogElement>("chooser")
  const choices = get("options"),
    filter = get<HTMLInputElement>("filter")
  for (const d of domains) domain.append(new Option(d.title, d.title))
  const templates = constructions.map((t) => {
    const button = document.createElement("button")
    button.textContent = t.title
    button.onclick = () => {
      chooser.close()
      openTemplate(t.lang === "tikz" ? "tikz" : "dsl", t.source!)
    }
    choices.append(button)
    return button
  })
  const tiles: HTMLButtonElement[] = [],
    options: HTMLButtonElement[] = []
  let keywords: string[] = []
  function populate() {
    keywords = studyIndex()
    for (const [i, t] of studies.entries()) {
      const option = document.createElement("button")
      option.dataset.study = String(i)
      const n = document.createElement("span")
      n.textContent = i ? number(i) : "＋"
      option.append(n, t.title)
      option.onclick = () => {
        chooser.close()
        load(i)
      }
      choices.append(option)
      options.push(option)
      if (!i) continue
      const tile = document.createElement("button")
      tile.className = "tile"
      tile.dataset.study = String(i)
      const poster = document.createElement("img")
      poster.className = "poster"
      poster.alt = ""
      poster.width = 640
      poster.height = 560
      poster.loading = "lazy"
      poster.src = "./posters/" + number(i) + ".webp"
      const label = document.createElement("small"),
        title = document.createElement("b")
      label.textContent = number(i) + "  /  " + t.metadata!.group
      title.textContent = t.title
      tile.append(poster, label, title)
      tile.onclick = () => load(i)
      tiles.push(tile)
      list.append(tile)
    }
  }
  function filterTiles() {
    const ids = domains.find((d) => d.title === domain.value)?.ids
    const found = matches(search.value)
    tiles.forEach((el, i) => {
      el.hidden = (!ids?.includes(i + 1) && !!ids) || !found(keywords[i + 1])
    })
    get("empty").hidden = tiles.some((t) => !t.hidden)
  }
  search.oninput = domain.onchange = filterTiles
  function filterOptions() {
    const found = matches(filter.value)
    options.forEach((el, i) => {
      el.hidden = !found(keywords[i])
    })
    templates.forEach(
      (el, i) =>
        (el.hidden = !found(
          (
            constructions[i].title +
            " " +
            constructions[i].domain +
            " " +
            constructions[i].lang
          ).toLowerCase(),
        )),
    )
    get("example").hidden = !found("typescript example distributive law algebra")
    choices.scrollTop = 0
  }
  get("choose").onclick = () => {
    filter.value = ""
    filterOptions()
    chooser.showModal()
    filter.focus()
    choices.scrollTop = 0
  }
  filter.oninput = filterOptions
  filter.onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault()
      choices.querySelector<HTMLButtonElement>("button:not([hidden])")?.click()
    }
  }
  let active = 0
  const controls = [get("previous"), get("next"), get("choose"), get("classroom"), search, domain]
  controls.forEach((el) => (el.disabled = true))
  catalogueReady
    .then(() => {
      populate()
      select(active)
      filterTiles()
      controls.forEach((el) => (el.disabled = false))
    })
    .catch((e) => {
      get("empty").textContent = String(e)
      get("empty").hidden = false
    })
  function select(index: number) {
    active = index
    for (const b of [...options, ...tiles]) {
      if (Number(b.dataset.study) === index) b.setAttribute("aria-current", "true")
      else b.removeAttribute("aria-current")
    }
  }
  return select
}

let full: LyranimTapeV1 | undefined
export function lesson() {
  if (full) return full
  const book = assembleBook(studies.slice(1)),
    first = studies[0]
  for (const block of book.blocks) {
    block.start += first.duration
    for (const f of block.focus ?? []) f.start += first.duration
    for (const item of block.items) {
      for (const e of item.effects ?? []) e.start += first.duration
      const motion =
        item.kind === "model"
          ? item.model
          : item.kind === "redraw"
            ? item
            : item.kind === "field"
              ? item.evolution
              : undefined
      if (motion) motion.timing = { ...motion.timing, start: motion.timing.start + first.duration }
    }
  }
  book.blocks.unshift(structuredClone(first.blocks[0]))
  book.duration += first.duration
  book.sliders!.unshift(
    ...(first.sliders ?? []).map((s) => ({ ...s, blockId: first.blocks[0].id })),
  )
  book.title = "Cubic Bézier curve and 36 studies"
  full = book
  return book
}
export function localState(state: State, index: number): State {
  const tape = studies[index],
    key = tape.blocks[0].id
  const params = Object.fromEntries(
    (tape.sliders ?? []).flatMap((s) => {
      const name = index ? "p" + (index - 1) + "-" + s.name : s.name
      return Object.hasOwn(state.params, name) ? [[s.name, state.params[name]]] : []
    }),
  )
  return { params, points: state.points, orbit: state.orbits?.[key] ?? state.orbit, orbits: {} }
}
export function bookState(state: State, index: number): State {
  const params = Object.fromEntries(
    Object.entries(state.params).map(([k, v]) => [index ? "p" + (index - 1) + "-" + k : k, v]),
  )
  return {
    params,
    points: state.points,
    orbit: [0, 0],
    orbits: { [studies[index].blocks[0].id]: state.orbit },
  }
}
