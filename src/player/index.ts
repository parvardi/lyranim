import { stepIndex } from "../discrete/steps.js"
import { traceParameter } from "../locus.js"
import { Circle, dragVertex } from "../geometry/index.js"
import { phaseDragBounds } from "../science/phase.js"
import { cameraAt } from "./snapshot.js"
import { SpringTrack } from "../easing.js"
import { type XY, clamp, lerp, pathData, add, sub, round } from "../math.js"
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
import { state, modelValue, canOrbit, expandModel } from "../models.js"
import { Frame, html, svg, reasons, rich } from "./frame.js"
import { arrowGeometry } from "../geometry/ink.js"
import { download, worksheet } from "./worksheet.js"
import { typeset } from "../tex/index.js"
import { clocks } from "./narration.js"
export { syncNarration, narrationTimeline, wordOffsets, parseWebVTT } from "./narration.js"
export type { NarrationWord, NarrationOptions } from "./narration.js"
export type { FrameOptions } from "./still.js"
export { worksheet, toSVG } from "./worksheet.js"
export type Mode = "classroom" | "cinema"
export type PlayerOptions = {
  mode?: Mode
  theme?: Theme
  controls?: boolean
  autoplay?: boolean
  onTimeUpdate?: (time: number) => void
  onEnd?: () => void
  springFrequency?: number
  playbackRate?: number
  time?: number
  captions?: boolean
  notes?: Stroke[]
}
/** Mount a tape. Await ready for font metrics and call destroy on unmount. */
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
  let controls = options.controls !== false,
    captions = options.captions
  let currentCaption: NonNullable<LyranimTapeV1["cues"]>[number] | undefined
  const caption = html("div", "ly-caption", root)
  const sliders = html("div", "ly-sliders", root),
    bar = html("div", "ly-controls", root)
  const button = (name: string, fn: () => void, parent: HTMLElement = bar) => {
    const el = html("button", "", parent, name)
    el.type = "button"
    el.onclick = fn
    return el
  }
  let time = options.time ?? 0,
    playing = false,
    startOnReady = options.autoplay,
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
    termBlocks = new Map<string, number[]>(),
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
    termBlocks.clear()
    holders.length = 0
    heights.length = 1
    page.replaceChildren()
    root.className = "ly-player ly-" + mode + (pen ? " ly-pen" : "")
    root.style.setProperty("--paper", themes[theme].paper)
    draw.hidden = undo.hidden = mode === "cinema"
    tape.blocks.forEach((b, i) => {
      // A dependency may reach many pages back. Keep the actual source
      // block available while its named term is in a live cue.
      if (tape.cues?.length && mode === "classroom") {
        for (const m of JSON.stringify(b.items).matchAll(/\\htmlId\{([A-Za-z][\w-]*)\}/g)) {
          const list = termBlocks.get(m[1]) ?? []
          if (list.at(-1) !== i) list.push(i)
          termBlocks.set(m[1], list)
        }
      }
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
  viewport.addEventListener(
    "touchmove",
    () => {
      if (!drag) detach()
    },
    { passive: true },
  )
  viewport.addEventListener("keydown", (e) => {
    if (["PageDown", "PageUp", "Home", "End", "ArrowUp", "ArrowDown"].includes(e.key)) detach()
    if (e.key === " " && !(e.target as Element).closest("[data-reason]")) {
      e.preventDefault()
      playing ? pause() : play()
    }
  })
  viewport.addEventListener("scroll", () => {
    if (mode === "classroom" && !follow) seek(time)
  })
  const observer = new ResizeObserver(resize)
  observer.observe(viewport)
  function binding(block: Block, name: string) {
    return block.items.find((p) =>
      p.kind === "model"
        ? p.model.slider === name
        : p.kind === "field"
          ? p.evolution?.slider === name
          : p.kind === "redraw" && p.slider === name,
    )
  }
  function setSlider(name: string, value: number, animate = playing) {
    const x = tape.sliders?.find((x) => x.name === name)
    if (!x || !Number.isFinite(value)) throw Error("Invalid slider")
    const item = binding(tape.blocks[active()], name)
    const stepped = item?.kind === "redraw" && item.discrete
    const goal = clamp(
      stepped ? Math.round((value - x.min) / x.step) * x.step + x.min : value,
      x.min,
      x.max,
    )
    if (animate && playing && !stepped) {
      let motion = sliding.get(name)
      if (!motion) {
        const sample = (s: number) =>
          store.params[name] ??
          (item?.kind === "model"
            ? modelValue(item.model, s, store.params)
            : item?.kind === "redraw"
              ? lerp(...item.range, progress(s, item.timing))
              : item?.kind === "field" && item.evolution
                ? progress(s, item.evolution.timing)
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
    renderTime(seconds, snap, audit, false)
  }
  function renderTime(seconds: number, snap: boolean, audit: boolean, mediaFrame: boolean) {
    if (destroyed) return
    const previous = time
    time = clamp(seconds, 0, tape.duration)
    const index = active(),
      cinema = mode === "cinema"
    if (index !== lastIndex || snap) {
      holders.forEach((el, i) => (el.hidden = cinema && i !== index))
      if (!cinema && follow) viewport.scrollTop = heights[index]
      lastIndex = index
    }
    const top = cinema ? 0 : viewport.scrollTop,
      bottom = cinema ? 0 : top + viewport.clientHeight
    // Use the same conversion as seeking. 1.001 * 1000 rounds below 1001.
    const cues = tape.cues?.filter((c) => c.tStartMs / 1000 <= time && time < c.tEndMs / 1000)
    const ids = cues?.flatMap((c) => c.termIds ?? []) ?? []
    const referenced = ids.length ? new Set(ids.flatMap((k) => termBlocks.get(k) ?? [])) : undefined
    for (let i = 0; i < holders.length; i++) {
      const b = tape.blocks[i]
      const visible =
        i === index ||
        referenced?.has(i) ||
        (!cinema && heights[i + 1] >= top - 600 && heights[i] < bottom + 600)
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
          b.items.some((x) => x.kind === "model" && canOrbit(x.model)),
        )
      }
      f.render(
        !cinema && i > index ? (tape.blocks[i + 1]?.start ?? tape.duration) : time,
        store,
        notes,
        audit,
      )
      if (cinema) {
        const { x, y, zoom } = cameraAt(b, time)
        f.root.style.transform = "translate(" + x + "px," + y + "px) scale(" + zoom + ")"
      }
    }
    arrows.replaceChildren()
    if (cues) {
      for (const el of page.querySelectorAll<HTMLElement>("[data-term]"))
        el.classList.toggle("ly-focus", ids.includes(el.dataset.term!))
      const arrow = cues.find((c) => c.action === "connect_terms_arrow")
      if (arrow?.termIds?.length) {
        const tokens = holders.flatMap((_, i) => {
            const frame = frames.get(i)
            if (!frame) return []
            const { x, y, zoom } = cinema
              ? cameraAt(frame.block, time)
              : { x: 0, y: heights[i], zoom: 1 }
            return frame.marks.map((m) => ({
              id: m.id,
              x: x + m.x * zoom,
              y: y + m.y * zoom,
              h: m.h * zoom,
            }))
          }),
          [a, b] = arrow.termIds.map((id) => tokens.find((x) => x.id === id))
        if (a && b) {
          // A virtualized block can be measured at different scroll offsets.
          // Use the same 0.001 px precision as the head for both dock heights.
          const y = round(a.y + a.h / 2 + 7),
            v = round(b.y - b.h / 2 - 7)
          const { shaft, heads } = arrowGeometry(
            {
              points: [
                [38, v],
                [b.x, v],
              ],
            },
            2,
          )
          svg("path", arrows, {
            d:
              "M" +
              a.x +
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
              (shaft.points.at(-1)?.[0] ?? b.x),
            stroke: themes[theme].amber,
            fill: "none",
            "stroke-width": 2,
          })
          for (const head of heads)
            svg("path", arrows, {
              d: pathData(head.points, true),
              fill: themes[theme].amber,
            })
        }
      }
      // V6 action captions interrupt the block introduction, then return to it.
      const cue = cues.findLast((c) => c.subtitleTex || c.narrationText)
      caption.hidden = !controls || !captions || !cue
      // A selection in a subtitle must survive both replay and a pause.
      if (!caption.hidden && cue && currentCaption !== cue) {
        caption.replaceChildren()
        const macros = frames.get(index)!.macros
        if (cue.subtitleTex) typeset(html("span", "", caption), cue.subtitleTex, macros, false)
        else if (tape.blocks[index].items.some((item) => item.kind === "legacy"))
          rich(caption, cue.narrationText!, macros)
        else caption.textContent = cue.narrationText!
        currentCaption = cue
      }
    }
    scrub.value = String(time)
    clock.textContent = time.toFixed(1) + " / " + tape.duration.toFixed(1) + " s"
    sliders.hidden =
      !controls || !ranges.some(({ x }) => !x.blockId || x.blockId === tape.blocks[index].id)
    for (const { x, range, output } of ranges) {
      range.parentElement!.hidden = !!x.blockId && x.blockId !== tape.blocks[index].id
      const p = binding(tape.blocks[index], x.name)
      const v =
        store.params[x.name] ??
        (p?.kind === "model"
          ? modelValue(p.model, time, store.params)
          : p?.kind === "redraw"
            ? p.discrete
              ? lerp(
                  ...p.range,
                  stepIndex(p.frames.length, clamp(progress(time, p.timing))) /
                    Math.max(1, p.frames.length - 1),
                )
              : lerp(...p.range, progress(time, p.timing))
            : p?.kind === "field" && p.evolution
              ? progress(time, p.evolution.timing)
              : x.value)
      range.value = String(sliding.get(x.name)?.target ?? v)
      output.value = range.value
    }
    if (!mediaFrame && time !== previous) clocks.get(root)?.seek(time)
    options.onTimeUpdate?.(time)
  }
  function pause() {
    // A scrub or explicit pause may arrive before the first font layout.
    startOnReady = false
    playing = false
    clocks.get(root)?.pause()
    cancelAnimationFrame(raf)
    toggle.textContent = "Play"
  }
  function play() {
    if (playing || destroyed) return
    if (time >= tape.duration) seek(0)
    playing = true
    clocks.get(root)?.play()
    toggle.textContent = "Pause"
    stamp = performance.now()
    function step(now: number) {
      if (!playing) return
      const dt = Math.max(0, now - stamp) / 1000
      advance(dt)
      const synchronized = clocks.get(root)?.read?.()
      renderTime(synchronized ?? time + dt * rate, false, false, synchronized !== undefined)
      stamp = now
      if (time < tape.duration) raf = requestAnimationFrame(step)
      else {
        pause()
        options.onEnd?.()
      }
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
      const item = frame.block.items.find(
        (x) =>
          x.kind === "model" &&
          (x.model.type === "locus"
            ? x.model.slider === id
            : x.model.type === "ode" || x.model.type === "olympiad"
              ? x.model.handle === id
              : x.model.type === "triangle" && (x.model.handles ?? ["A", "B", "C"]).includes(id)),
      )
      const m = item?.kind === "model" ? item.model : undefined
      const b =
        m?.type === "ode" ? phaseDragBounds(m) : m?.type === "triangle" ? m.bounds : undefined
      const target: XY = b ? [clamp(p[0], b[0], b[1]), clamp(p[1], b[2], b[3])] : p
      if (m?.type === "locus") setSlider(id, traceParameter(m, p), false)
      else if (m?.type === "olympiad") {
        const v = expandModel(m, time, store).find(
          (q) => q.kind === "path" && q.closed && q.points.length === 4,
        )
        if (v?.kind === "path") {
          const point: XY = [
            clamp(target[0], 18, 942),
            clamp(target[1], 18, frame.block.height - 18),
          ]
          store.points[id] = dragVertex(
            v.points,
            0,
            point,
            m.construction === "cyclic" ? "cyclic" : "convex",
            Circle(m.center, m.scale),
            0.28,
          )[0]
          seek(time)
        }
      } else if (playing) {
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
  function explain(target: EventTarget | null) {
    const el = (target as Element)?.closest<HTMLElement>("[data-reason]")
    const note = el && reasons.get(el)
    if (!note) return false
    pause()
    copy.hidden = true
    const dialog = html("dialog", "ly-reason", root)
    dialog.setAttribute("aria-label", note.title)
    dialog.style.color = themes[theme].ink
    dialog.style.backgroundColor = themes[theme].paper
    const close = button("Close", () => dialog.close(), dialog)
    close.style.color = "#f3f6fc"
    html("h3", "", dialog, note.title)
    if (note.body) html("p", "", dialog, note.body)
    if (note.tex) {
      const macros = (tape.metadata?.continuity as { macros?: Record<string, string> })?.macros
      typeset(html("div", "", dialog), note.tex, macros)
    }
    const r = note.lines,
      source = (tape.metadata?.lean as { source?: string })?.source
    if (r)
      html(
        "small",
        "",
        dialog,
        "Lean · " + (r.start === r.end ? "line " + r.start : "lines " + r.start + "–" + r.end),
      )
    const code =
      note.lean ??
      (r && typeof source === "string"
        ? source
            .split("\n")
            .slice(r.start - 1, r.end)
            .join("\n")
        : undefined)
    if (code) html("pre", "", dialog, code)
    dialog.onclose = () => dialog.remove()
    dialog.showModal()
    return true
  }
  viewport.addEventListener("keydown", (e) => {
    if ((e.key === "Enter" || e.key === " ") && explain(e.target)) {
      e.preventDefault()
      e.stopPropagation()
    }
  })
  viewport.onclick = (e) => {
    const range = root.ownerDocument.getSelection()
    if ((!range || range.isCollapsed || !root.contains(range.anchorNode)) && explain(e.target))
      return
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
    clocks.get(root)?.destroy()
    observer.disconnect()
    root.remove()
  }
  mount()
  const ready = document.fonts.ready.then(() => {
    seek(time)
    if (startOnReady) play()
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
    setControls(visible: boolean, showCaptions = captions) {
      controls = visible
      captions = showCaptions
      bar.hidden = !controls
      if (!controls) penMode(false)
      seek(time)
    },
    exportPage,
    audit,
    destroy,
    get playbackRate() {
      return rate
    },
    set playbackRate(v: number) {
      if (!(v > 0 && Number.isFinite(v))) throw RangeError("Invalid rate")
      clocks.get(root)?.rate(v)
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
export { renderPosterSvg, type PosterOptions } from "./poster.js"
