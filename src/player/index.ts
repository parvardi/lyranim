import { SpringTrack } from "../easing.js"
import { type XY, clamp, mix, lerp, pathData, add, sub } from "../math.js"
import {
  type Block,
  type LyranimTapeV1,
  type Stroke,
  type Theme,
  progress,
  themes,
  parseTape,
} from "../tape.js"
import { adaptTape, type LyranVectorTapeV6 } from "../adapters/lyran-ai-v6.js"
import { state, modelValue } from "../models.js"
import { Frame, html, svg, arrowHead } from "./frame.js"
import { download, worksheet } from "./worksheet.js"
import { typeset, terms } from "../tex/index.js"
export { worksheet } from "./worksheet.js"
export type Mode = "classroom" | "cinema"
export type PlayerOptions = {
  mode?: Mode
  theme?: Theme
  controls?: boolean
  autoplay?: boolean
  springFrequency?: number
  playbackRate?: number
  time?: number
  captions?: boolean
  notes?: Stroke[]
}
export function player(
  parent: HTMLElement,
  input: LyranimTapeV1 | LyranVectorTapeV6 | unknown,
  options: PlayerOptions = {},
) {
  const tape = adaptTape(input)
  let mode = options.mode ?? (tape.cues ? "classroom" : "cinema"),
    theme = options.theme ?? tape.theme ?? "obsidian-cinema"
  const root = html("div", "ly-player", parent),
    viewport = html("div", "ly-viewport", root),
    page = html("div", "ly-page", viewport)
  viewport.tabIndex = 0
  viewport.setAttribute("aria-label", tape.title)
  const controls = options.controls !== false
  const caption = html("div", "ly-caption", root)
  const sliders = html("div", "ly-sliders", root),
    bar = html("div", "ly-controls", root)
  const button = (name: string, fn: () => void, parent = bar) => {
    const el = html("button", "", parent, name)
    el.type = "button"
    el.onclick = fn
    return el
  }
  let time = options.time ?? 0,
    playing = false,
    follow = true,
    pen = false,
    raf = 0,
    stamp = 0,
    lastIndex = -1,
    destroyed = false
  if (options.notes?.length) parseTape({ ...tape, strokes: options.notes })
  let notes: Stroke[] = structuredClone(options.notes ?? []),
    selection = ""
  const live = button(
    "↓ Back to live explanation",
    () => {
      follow = true
      live.hidden = true
      penMode(false)
      seek(time, true)
    },
    root,
  )
  const copy = button(
    "Copy LaTeX",
    async () => {
      try {
        await navigator.clipboard.writeText(selection)
        copy.textContent = "Copied"
      } catch {
        copy.textContent = selection
      }
    },
    root,
  )
  copy.hidden = live.hidden = true
  live.className = "ly-live"
  copy.className = "ly-copy"
  const toggle = button("Play", () => (playing ? pause() : play()))
  toggle.className = "ly-play"
  const scrub = html("input", "", bar)
  scrub.type = "range"
  scrub.min = "0"
  scrub.max = String(tape.duration)
  scrub.step = "0.001"
  scrub.setAttribute("aria-label", "Scrub replay")
  scrub.oninput = () => {
    pause()
    follow = true
    live.hidden = true
    seek(+scrub.value, true)
  }
  const clock = html("span", "ly-clock", bar)
  function penMode(on: boolean) {
    pen = on
    root.classList.toggle("ly-pen", on)
    draw.setAttribute("aria-pressed", String(on))
    if (on) {
      pause()
      detach()
    }
  }
  const draw = button("Pen", () => penMode(!pen))
  const undo = button("Undo", () => {
    notes.pop()
    seek(time)
  })
  const formats = html("select", "", bar)
  formats.setAttribute("aria-label", "Worksheet format")
  for (const label of ["Worksheet", "TeX", "SVG", "PDF"]) {
    const opt = html("option", "", formats, label)
    opt.value = label.toLowerCase()
  }
  formats.onchange = async () => {
    const value = formats.value as "tex" | "svg" | "pdf"
    formats.selectedIndex = 0
    pause()
    const data = await exportPage(value)
    if (data) download(data, "worksheet." + value, value === "svg" ? "image/svg+xml" : "text/plain")
  }
  if (tape.source && /^https:\/\//.test(tape.source)) {
    const link = html("a", "", bar, "Source")
    link.href = tape.source
    link.target = "_blank"
    link.rel = "noreferrer"
  }
  bar.hidden = !controls
  sliders.hidden = !controls || !tape.sliders?.length
  caption.hidden = true
  const store = state()
  const omega = options.springFrequency ?? 42
  let rate = options.playbackRate ?? 1
  if (!(omega > 0 && rate > 0 && Number.isFinite(rate + omega)))
    throw RangeError("Invalid playback parameters")
  const sliding = new Map<string, SpringTrack>()
  const dragging = new Map<string, [SpringTrack, SpringTrack]>()
  function advance(dt: number) {
    for (const [key, motion] of sliding) {
      const x = tape.sliders!.find((x) => x.name === key)!
      store.params[key] = clamp(motion.advance(dt), x.min, x.max)
      if (motion.settled) {
        store.params[key] = motion.target
        sliding.delete(key)
      }
    }
    for (const [id, [x, y]] of dragging) {
      store.points[id] = [x.advance(dt), y.advance(dt)]
      if (x.settled && y.settled) {
        store.points[id] = [x.target, y.target]
        dragging.delete(id)
      }
    }
  }
  const ranges = (tape.sliders ?? []).map((x) => {
    const el = html("label", "", sliders, x.label ?? x.name),
      range = html("input", "", el),
      output = html("output", "", el)
    Object.assign(range, { type: "range", min: x.min, max: x.max, step: x.step, value: x.value })
    range.setAttribute("aria-label", x.name)
    range.oninput = () => setSlider(x.name, +range.value, playing)
    return { range, output, x }
  })
  if (ranges.length)
    button(
      "Reset",
      () => {
        sliding.clear()
        for (const k of Object.keys(store.params)) delete store.params[k]
        seek(time)
      },
      sliders,
    )
  const frames = new Map<number, Frame>(),
    holders: HTMLElement[] = [],
    heights = [0]
  const active = () =>
    Math.max(
      0,
      tape.blocks.findLastIndex((b) => b.start <= time),
    )
  let arrows: SVGSVGElement
  function mount() {
    lastIndex = -1
    frames.clear()
    holders.length = 0
    heights.length = 1
    page.replaceChildren()
    root.className = "ly-player ly-" + mode + (pen ? " ly-pen" : "")
    root.style.setProperty("--paper", themes[theme].paper)
    draw.hidden = undo.hidden = mode === "cinema"
    tape.blocks.forEach((b, i) => {
      heights.push(heights[i] + b.height)
      const el = html("div", "ly-slot", page)
      el.style.height = b.height + "px"
      holders.push(el)
    })
    arrows = svg("svg", page, { width: 960, height: heights.at(-1)!, class: "ly-arrows" })
    resize()
    seek(time, true)
  }
  function resize() {
    if (mode === "cinema") page.style.transform = "scale(" + viewport.clientWidth / 960 + ")"
    else page.style.transform = "none"
  }
  function detach() {
    if (mode === "classroom") {
      follow = false
      live.hidden = false
    }
  }
  viewport.addEventListener("wheel", detach, { passive: true })
  viewport.addEventListener("touchmove", detach, { passive: true })
  viewport.addEventListener("keydown", (e) => {
    if (["PageDown", "PageUp", "Home", "End", "ArrowUp", "ArrowDown"].includes(e.key)) detach()
    if (e.key === " ") {
      e.preventDefault()
      playing ? pause() : play()
    }
  })
  viewport.addEventListener("scroll", () => {
    if (mode === "classroom" && !follow) seek(time)
  })
  const observer = new ResizeObserver(resize)
  observer.observe(viewport)
  function setSlider(name: string, value: number, animate = playing) {
    const x = tape.sliders?.find((x) => x.name === name)
    if (!x || !Number.isFinite(value)) throw Error("Invalid slider")
    const goal = clamp(value, x.min, x.max)
    if (animate && playing) {
      let motion = sliding.get(name)
      if (!motion) {
        const item = tape.blocks[active()].items.find((p) =>
          p.kind === "model" ? p.model.slider === name : p.kind === "redraw" && p.slider === name,
        )
        const sample = (s: number) =>
          store.params[name] ??
          (item?.kind === "model"
            ? modelValue(item.model, s, store.params)
            : item?.kind === "redraw"
              ? lerp(...item.range, progress(s, item.timing))
              : x.value)
        motion = new SpringTrack(
          sample(time),
          (rate * (sample(time + 1e-4) - sample(time - 1e-4))) / 2e-4,
          omega,
        )
        sliding.set(name, motion)
      }
      motion.retarget(goal)
    } else {
      sliding.delete(name)
      store.params[name] = goal
      seek(time)
    }
  }
  function seek(seconds: number, snap = false, audit = false) {
    if (destroyed) return
    time = clamp(seconds, 0, tape.duration)
    const index = active(),
      cinema = mode === "cinema"
    if (index !== lastIndex || snap) {
      holders.forEach((el, i) => (el.hidden = cinema && i !== index))
      if (!cinema && follow) viewport.scrollTop = heights[index]
      lastIndex = index
    }
    for (let i = 0; i < holders.length; i++) {
      const b = tape.blocks[i]
      const visible =
        i === index ||
        (!cinema &&
          heights[i + 1] >= viewport.scrollTop - 600 &&
          heights[i] < viewport.scrollTop + viewport.clientHeight + 600)
      if (!visible) {
        frames.get(i)?.root.remove()
        frames.delete(i)
        continue
      }
      let f = frames.get(i)
      if (!f) {
        f = new Frame(holders[i], tape, b, theme)
        frames.set(i, f)
        f.root.classList.toggle(
          "ly-orbit",
          b.items.some((x) => x.kind === "model" && x.model.type === "mesh"),
        )
      }
      f.render(
        !cinema && i > index ? (tape.blocks[i + 1]?.start ?? tape.duration) : time,
        store,
        notes,
        audit,
      )
      if (cinema) {
        let center: XY = [480, b.height / 2],
          zoom = Math.min(1, 540 / b.height)
        for (const cue of b.focus ?? [])
          if (time >= cue.start) {
            const k = progress(time, cue)
            center = mix(center, cue.center, k)
            zoom = lerp(zoom, cue.zoom, k)
          }
        f.root.style.transform =
          "translate(" +
          (480 - center[0] * zoom) +
          "px," +
          (270 - center[1] * zoom) +
          "px) scale(" +
          zoom +
          ")"
      }
    }
    arrows.replaceChildren()
    if (tape.cues) {
      const cues = tape.cues.filter((c) => c.tStartMs <= time * 1000 && time * 1000 < c.tEndMs)
      const ids = cues.flatMap((c) => c.termIds ?? [])
      for (const el of page.querySelectorAll<HTMLElement>("[data-term]"))
        el.classList.toggle("ly-focus", ids.includes(el.dataset.term!))
      const arrow = cues.find((c) => c.action === "connect_terms_arrow")
      if (arrow?.termIds?.length) {
        const tokens = terms(page, page),
          [a, b] = arrow.termIds.map((id) => tokens.find((x) => x.id === id))
        if (a && b) {
          const y = a.box.y + a.box.h + 7,
            v = b.box.y - 7
          svg("path", arrows, {
            d:
              "M" +
              a.at[0] +
              " " +
              y +
              "H38 Q20 " +
              y +
              " 20 " +
              (y + 18) +
              " V" +
              (v - 18) +
              " Q20 " +
              v +
              " 38 " +
              v +
              " H" +
              b.at[0],
            stroke: themes[theme].amber,
            fill: "none",
            "stroke-width": 2,
          })
          svg("path", arrows, {
            d: pathData(arrowHead([38, v], [b.at[0], v]), true),
            fill: themes[theme].amber,
          })
        }
      }
      const cue = cues.find((c) => c.subtitleTex || c.narrationText)
      caption.hidden = !controls || !options.captions || !cue
      if (!caption.hidden && cue) {
        if (cue.subtitleTex) typeset(caption, cue.subtitleTex, frames.get(index)?.macros, false)
        else caption.textContent = cue.narrationText!
      }
    }
    scrub.value = String(time)
    clock.textContent = time.toFixed(1) + " / " + tape.duration.toFixed(1) + " s"
    sliders.hidden =
      !controls || !ranges.some(({ x }) => !x.blockId || x.blockId === tape.blocks[index].id)
    for (const { x, range, output } of ranges) {
      range.parentElement!.hidden = !!x.blockId && x.blockId !== tape.blocks[index].id
      const p = tape.blocks[index].items.find(
        (p) =>
          (p.kind === "model" && p.model.slider === x.name) ||
          (p.kind === "redraw" && p.slider === x.name),
      )
      const v =
        store.params[x.name] ??
        (p?.kind === "model"
          ? modelValue(p.model, time, store.params)
          : p?.kind === "redraw"
            ? lerp(p.range[0], p.range[1], progress(time, p.timing))
            : x.value)
      range.value = String(sliding.get(x.name)?.target ?? v)
      output.value = range.value
    }
  }
  function pause() {
    playing = false
    cancelAnimationFrame(raf)
    toggle.textContent = "Play"
  }
  function play() {
    if (playing || destroyed) return
    if (time >= tape.duration) seek(0)
    playing = true
    toggle.textContent = "Pause"
    stamp = performance.now()
    function step(now: number) {
      if (!playing) return
      const dt = Math.max(0, now - stamp) / 1000
      advance(dt)
      seek(time + dt * rate)
      stamp = now
      if (time < tape.duration) raf = requestAnimationFrame(step)
      else pause()
    }
    raf = requestAnimationFrame(step)
  }
  let drag: undefined | { frame: Frame; id?: string; last: XY; stroke?: Stroke; orbit?: boolean }
  const local = (f: Frame, e: PointerEvent): XY => {
    const box = f.root.getBoundingClientRect()
    return [
      clamp(((e.clientX - box.left) * 960) / box.width, 0, 960),
      clamp(((e.clientY - box.top) * f.block.height) / box.height, 0, f.block.height),
    ]
  }
  viewport.onpointerdown = (e) => {
    const el = e.target as HTMLElement
    if (e.offsetX >= viewport.clientWidth && el === viewport) detach()
    const frame = [...frames.values()].find((f) => f.root.contains(el))
    if (!frame) return
    const id = el.dataset.drag,
      orbit = frame.root.classList.contains("ly-orbit") && !el.closest(".ly-type")
    if (!(id || pen || orbit)) return
    const last = local(frame, e)
    viewport.setPointerCapture(e.pointerId)
    e.preventDefault()
    drag = { frame, last, id, orbit }
    if (pen) {
      const stroke = {
        blockId: frame.block.id,
        id: "ink-" + Date.now(),
        width: 3,
        color: "#f78748",
        points: [{ localX: last[0], localY: last[1] }],
      }
      drag.stroke = stroke
      notes.push(stroke)
    }
  }
  viewport.onpointermove = (e) => {
    if (!drag) return
    const { frame, id, last, stroke, orbit } = drag,
      p = local(frame, e)
    if (stroke) {
      stroke.points.push({ localX: p[0], localY: p[1] })
      frame.annotate(time, notes)
    } else if (id) {
      const item = frame.block.items.find((x) => x.kind === "model" && x.model.type === "triangle")
      const b =
        item?.kind === "model" && item.model.type === "triangle" ? item.model.bounds : undefined
      const target: XY = b ? [clamp(p[0], b[0], b[1]), clamp(p[1], b[2], b[3])] : p
      if (playing) {
        let pair = dragging.get(id)
        if (!pair) {
          const start = store.points[id] ?? last
          pair = [new SpringTrack(start[0], 0, omega), new SpringTrack(start[1], 0, omega)]
          dragging.set(id, pair)
        }
        pair[0].retarget(target[0])
        pair[1].retarget(target[1])
      } else {
        dragging.delete(id)
        store.points[id] = target
        seek(time)
      }
    } else if (orbit) {
      if (tape.blocks.length === 1) store.orbit = add(store.orbit, sub(p, last))
      else
        store.orbits![frame.block.id] = add(
          store.orbits![frame.block.id] ?? store.orbit,
          sub(p, last),
        )
      seek(time)
    }
    drag.last = p
  }
  viewport.onlostpointercapture = () => {
    drag = undefined
  }
  viewport.onclick = (e) => {
    const math = (e.target as Element).closest<HTMLElement>("[data-latex]")
    copy.hidden = !math
    if (math) {
      copy.textContent = "Copy LaTeX"
      selection = math.dataset.latex!
    }
  }
  function exportPage(format: "tex" | "svg" | "pdf") {
    return worksheet(tape, store, notes, format)
  }
  function audit() {
    seek(time, false, true)
    return frames.get(active())!.audit()
  }
  function setMode(next: Mode) {
    mode = next
    follow = true
    live.hidden = true
    penMode(false)
    mount()
  }
  function destroy() {
    destroyed = true
    pause()
    observer.disconnect()
    root.remove()
  }
  mount()
  const ready = document.fonts.ready.then(() => {
    seek(time)
    if (options.autoplay) play()
  })
  return {
    root,
    tape,
    ready,
    play,
    pause,
    seek,
    setMode,
    setSlider,
    exportPage,
    audit,
    destroy,
    get playbackRate() {
      return rate
    },
    set playbackRate(v: number) {
      if (!(v > 0 && Number.isFinite(v))) throw RangeError("Invalid rate")
      rate = v
    },
    get time() {
      return time
    },
    get playing() {
      return playing
    },
    get notes() {
      return structuredClone(notes)
    },
    get state() {
      return store
    },
    setTheme(next: Theme) {
      theme = next
      mount()
    },
    append(block: Block, duration: number) {
      parseTape({ ...tape, blocks: [...tape.blocks, block], duration })
      tape.blocks.push(block)
      tape.duration = duration
      scrub.max = String(duration)
      mount()
    },
  }
}
export type Player = ReturnType<typeof player>
