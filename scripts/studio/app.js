import * as L from "/engine.js"
const $ = (id) => document.getElementById(id)
const code = $("code"),
  numbers = $("numbers"),
  ink = $("highlight"),
  preview = $("preview"),
  scrub = $("scrub"),
  theme = $("theme"),
  rate = $("rate")
const documents = {
  tikz: String.raw`% Orthogonal projection
% Drag A, B or P to move the triangle.
\begin{tikzpicture}
  \coordinate (A) at (0,0);
  \coordinate (B) at (7,1);
  \coordinate (P) at (2.4,3.2);

  \coordinate (H) at ($(A)!(P)!(B)$);

  \draw[blue, thick, fill=blue,
        fill opacity=0.08]
    (A) -- (P) -- (B) -- cycle;
  \draw[orange, thick, dashed]
    (P) -- (H);
  \fill[orange] (H) circle (0.05);

  \node[left]  at (A) {$A$};
  \node[right] at (B) {$B$};
  \node[above] at (P) {$P$};
  \node[below] at (H) {$H$};

  \node[teal] at (3.5,-0.65)
    {$PH \perp AB$};
\end{tikzpicture}`,
  ts: String.raw`// Run to enable live TypeScript.
const size: number = 52
const equation = L.tex(
  "\\frac{a+b}{c}=d", [480,240],
  {size}
)
const condition = L.tex(
  "c\\ne 0", [480,390],
  {color:"amber",size:26}
)

return L.scene("Clear the denominator",
  function* () {
    yield L.play(
      L.Write(equation),
      L.Write(condition)
    )
    yield L.wait(1)
    yield L.TransformMatchingTex(
      equation, "a+b=c\\cdot d",
      {duration:2, pathArc:1.4}
    )
    yield L.wait(1)
  }
)`,
  json: JSON.stringify(
    {
      version: 1,
      title: "Orbit",
      duration: 5,
      blocks: [
        {
          id: "main",
          start: 0,
          height: 540,
          items: [
            L.ring([480, 270], 170, {
              color: "violet",
              effects: [{ kind: "create", start: 0, duration: 3 }],
            }),
            L.tex("e^{i\\theta}", [480, 270], { size: 52 }),
          ],
        },
      ],
    },
    null,
    2,
  ),
}
const names = { ts: "algebra.ts", json: "orbit.json", tikz: "projection.tex" }
let lang,
  player,
  serial = 0,
  program = false,
  source = "",
  ranges = [],
  active,
  frame,
  kernel,
  workerReady,
  request,
  speeds = [],
  updated = false,
  frames = 0,
  stamp = 0,
  checked = -Infinity

function status(text, problem = false) {
  $("status").textContent = text
  $("status").classList.toggle("problem", problem)
  $("live").hidden = lang === "ts" || problem
}
function report(e) {
  status(e.message || String(e), true)
}
function position() {
  const s = code.value.slice(0, code.selectionStart)
  $("position").textContent =
    "Ln " + s.split("\n").length + "  Col " + (s.length - s.lastIndexOf("\n"))
}
// Keep the complete text for the caret, copying and source ranges. Only
// style a window around the visible lines. Fixed, integral row heights avoid
// rounding drift when the skipped region is thousands of lines tall.
const lineHeight = parseFloat(getComputedStyle(code).lineHeight)
let section,
  selectedLine,
  windowStart = 0,
  windowEnd = 0,
  lineCount = 0
function gutter() {
  // Only integer row numbers and dimensions enter this markup.
  const blank = (n) => '<div style="height:' + n * lineHeight + 'px"></div>'
  let ids = blank(windowStart)
  for (let i = windowStart + 1; i <= windowEnd; i++)
    ids += (i === selectedLine ? "<mark>" + i + "</mark>" : i) + "\n"
  numbers.innerHTML = ids + blank(lineCount - windowEnd)
  numbers.scrollTop = code.scrollTop
}
function scroll(force) {
  const x = code.scrollLeft,
    y = code.scrollTop
  const page = Math.floor(y / (20 * lineHeight))
  if (force === true || page !== section) {
    section = page
    paint()
  }
  ink.scrollTop = numbers.scrollTop = y
  ink.scrollLeft = x
}
new ResizeObserver(() => scroll(true)).observe(code)
function colorize() {
  selectedLine = 0
  position()
  scroll(true)
}
function paint() {
  const s = code.value
  // The widest line can be offscreen. Preserve the textarea's scroll
  // extent even when the visible slice contains only very short rows.
  const width = code.scrollWidth
  const lines = s.split("\n")
  const head = Math.min(lines.length - 1, Math.max(0, section * 20 - 4))
  const limit = Math.min(
    lines.length,
    section * 20 + Math.ceil(code.clientHeight / lineHeight) + 24,
  )
  const start = head ? lines.slice(0, head).join("\n").length + 1 : 0
  const end = limit < lines.length ? lines.slice(0, limit).join("\n").length + 1 : s.length + 1

  const re =
    lang === "tikz"
      ? /(%[^\n]*)|(\\[a-zA-Z]+)|(\$[^$\n]*\$)|(-?\d+\.?\d*)/g
      : /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|(\b(?:const|let|return|yield|function|number|true|false|export|default)\b)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|(-?\b\d+\.?\d*)/g
  const out = document.createDocumentFragment()
  function reserve(text, n) {
    const el = document.createElement("span")
    el.textContent = text
    el.style.cssText = "display:block;content-visibility:hidden;height:" + n * lineHeight + "px"
    el.style.width = width + "px"
    out.append(el)
  }
  if (head) reserve(s.slice(0, start), head)
  let i = start
  // Read from the start so a multiline comment keeps its color as its
  // opening delimiter scrolls away. Avoid inserting invisible token nodes.
  for (const m of s.matchAll(re)) {
    if (m.index + m[0].length <= start) continue
    if (m.index >= end) break
    const a = Math.max(m.index, start),
      b = Math.min(m.index + m[0].length, end)
    const span = document.createElement(m[1] ? "small" : m[2] ? "em" : m[3] ? "b" : "u")
    span.textContent = s.slice(a, b)
    out.append(s.slice(i, a), span)
    i = b
  }
  const all = s + "\n"
  out.append(all.slice(i, end))
  if (limit < lines.length) reserve(all.slice(end), lines.length - limit)
  ink.replaceChildren(out)
  windowStart = head
  windowEnd = limit
  lineCount = lines.length
  gutter()
}

// Match JSON ranges to object identity, including nested arrays and quoted braces.
function jsonRanges(s, data) {
  const map = new WeakMap(),
    stack = []
  for (const { 0: token, index } of s.matchAll(/"(?:\\.|[^"\\])*"|[{}[\],:]/g)) {
    const top = stack.at(-1)
    if (token === "[" || token === "{") {
      const value = top ? top.value[top.key] : data
      stack.push({ value, key: 0, start: index })
    } else if (token === "]" || token === "}") {
      const { value, start } = stack.pop()
      if (value && typeof value === "object") map.set(value, [start, index + 1])
    } else if (token === "," && Array.isArray(top?.value)) top.key++
    else if (
      token[0] === '"' &&
      top &&
      !Array.isArray(top.value) &&
      /^\s*:/.test(s.slice(index + token.length))
    )
      top.key = JSON.parse(token)
  }
  return data.blocks.map((b) => b.items?.map((x) => map.get(x)) ?? [map.get(b)])
}
function range(el) {
  const block = el.closest("[data-block]")?.dataset.block
  if (!block) return
  const item = +(el.dataset.item || 0)
  if (lang === "json") return ranges[player.tape.blocks.findIndex((b) => b.id === block)]?.[item]
  const pair = el.dataset.source?.split(":").map(Number)
  return pair?.[1] <= source.length ? pair : undefined
}
function mark(el, select = false) {
  // An incoming file is mounted for font measurement before its player and
  // source map are committed. A pointer can enter it during this interval.
  if (el && !player?.root.contains(el)) return
  active?.classList.remove("origin")
  active = el
  active?.classList.add("origin")
  const pair = el && range(el)
  selectedLine = 0
  if (!pair || code.value !== source) return gutter()
  const [start, end] = pair
  const line = source.slice(0, start).split("\n").length
  selectedLine = line
  gutter()
  if (select) {
    code.focus({ preventScroll: true })
    code.setSelectionRange(start, end)
    code.scrollTop = Math.max(0, (line - 4) * lineHeight)
    // A compact JSON tape may have thousands of columns. Locate the actual
    // start glyph in the syntax layer so tabs and Unicode retain their width.
    scroll()
    let at = start
    const cursor = document.createRange()
    for (const child of ink.childNodes) {
      const text = child.firstChild ?? child
      if (at < text.length) {
        cursor.setStart(text, at)
        cursor.setEnd(text, at + 1)
        const x =
          cursor.getBoundingClientRect().left + ink.scrollLeft - ink.getBoundingClientRect().left
        code.scrollLeft = x < code.clientWidth * 0.65 ? 0 : x - Math.min(70, code.clientWidth / 5)
        break
      }
      at -= text.length
    }
    scroll()
    position()
  }
}
function locate(e) {
  if ($("inspect").getAttribute("aria-pressed") === "true")
    return e.target.closest("[data-item],.ly-prose")
}
let down
preview.addEventListener("pointerdown", (e) => (down = [locate(e), e.clientX, e.clientY]), true)
preview.addEventListener("pointerup", (e) => {
  if (
    down?.[0] &&
    Math.hypot(down[1] - e.clientX, down[2] - e.clientY) < 4 &&
    (!getSelection().toString() || !preview.contains(getSelection().anchorNode))
  )
    mark(down[0], true)
  down = null
})
preview.onpointerover = (e) => {
  const el = locate(e)
  if (el !== active && !e.buttons) mark(el)
}
preview.onpointerleave = () => {
  if (document.activeElement !== code) mark()
}
$("inspect").onclick = () => {
  const on = $("stage").classList.toggle("inspecting")
  $("inspect").setAttribute("aria-pressed", String(on))
  if (!on) mark()
}
function toCanvas() {
  position()
  if (!player || code.value !== source) return
  const offset = code.selectionStart
  mark(
    [...preview.querySelectorAll("[data-item],.ly-prose")].find((el) => {
      const pair = range(el)
      return pair && pair[0] <= offset && offset < pair[1]
    }),
  )
}
code.onclick = code.onkeyup = toCanvas
code.onscroll = scroll

function seek(t) {
  player?.pause()
  player?.seek(t)
  sync()
}
function play() {
  if (player?.playing) player.pause()
  else player?.play()
  sync()
}
function sync() {
  const on = player?.playing
  $("play").setAttribute("aria-label", on ? "Pause" : "Play")
  $("play")
    .querySelector("path")
    .setAttribute("d", on ? "M6 4h2v12H6ZM12 4h2v12h-2Z" : "M6 4v12l10-6Z")
}
function time(t) {
  scrub.value = t
  const f = t / Number(scrub.max) || 0
  $("needle").style.left = f * 100 + "%"
  $("time").textContent = t.toFixed(3) + " / " + Number(scrub.max).toFixed(2) + " s"
  const v = speeds[Math.round(f * 500)] ?? 0
  $("velocity").textContent = "Velocity  " + (v * Number(rate.value)).toFixed(2) + " / s"
  updated = true
}
function timeline(tape) {
  const { duration } = tape
  scrub.max = duration
  const keys = new Set([0, duration])
  speeds = new Array(501).fill(0)
  function cue(c) {
    keys.add(c.start)
    keys.add(c.start + c.duration)
    for (
      let i = Math.max(0, Math.ceil((c.start * 500) / duration));
      i <= Math.min(500, ((c.start + c.duration) * 500) / duration);
      i++
    ) {
      const t = (i * duration) / 500,
        h = Math.min(0.0001, c.duration / 4000)
      if (h)
        speeds[i] = Math.max(
          speeds[i],
          Math.abs(L.progress(t + h, c) - L.progress(t - h, c)) / (2 * h),
        )
    }
  }
  for (const b of tape.blocks) {
    keys.add(b.start)
    b.focus?.forEach(cue)
    for (const item of b.items) {
      item.effects?.forEach(cue)
      if (item.model?.type === "tikz") {
        const spec = item.model
        const { items } = L.compileTikz(spec.source, { ...spec, ...spec.timing })
        for (const x of items) x.effects?.forEach(cue)
      } else if (item.model) cue(item.model.timing)
      else if (item.evolution) cue(item.evolution.timing)
      else if (item.timing) cue(item.timing)
    }
  }
  for (const c of tape.cues ?? []) for (const ms of [c.tStartMs, c.tEndMs]) keys.add(ms / 1000)
  const peak = Math.max(0.001, ...speeds)
  $("plot").firstElementChild.setAttribute(
    "d",
    "M0 50" +
      speeds.map((v, i) => "L" + i + " " + (50 - (44 * v) / peak).toFixed(2)).join("") +
      "V50Z",
  )
  $("ticks").replaceChildren(
    ...[...keys]
      .filter((t) => t >= 0 && t <= duration)
      .sort((a, b) => a - b)
      .map((t) => {
        const b = document.createElement("button")
        b.style.left = (100 * t) / duration + "%"
        b.title = "Keyframe " + t.toFixed(3) + " s"
        b.setAttribute("aria-label", b.title)
        b.onclick = () => seek(t)
        return b
      }),
  )
}
function hud(now) {
  if (now - stamp > 500) {
    $("fps").textContent = Math.round((1000 * frames) / (now - stamp)) + " FPS"
    stamp = now
    frames = 0
  }
  frames++
  if (player && updated && now - checked > 220) {
    checked = now
    try {
      const r = player.audit(),
        issues = $("issues")
      const list = ["overlaps", "clipped", "broken", "contrast"].flatMap((k) =>
        r[k].map((x) => k + " · " + x),
      )
      issues.textContent = list.length
        ? list.length + " issue" + (list.length === 1 ? "" : "s")
        : "0 collisions"
      issues.title = list.join("\n") || "No overlaps, clipping, math errors or contrast issues"
      issues.classList.toggle("problem", !!list.length)
    } catch (e) {
      report(e)
    }
    updated = false
  }
  requestAnimationFrame(hud)
}
requestAnimationFrame(hud)
scrub.oninput = () => seek(+scrub.value)
rate.onchange = () => {
  if (player) {
    player.playbackRate = +rate.value
    time(player.time)
  }
}
theme.onchange = () => player?.setTheme(theme.value)
$("play").onclick = play
$("prev").onclick = () => seek((player?.time ?? 0) - 1 / 60)
$("next").onclick = () => seek((player?.time ?? 0) + 1 / 60)
document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
    e.preventDefault()
    $("reference").click()
    return
  }
  if ($("api").open) return
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
    e.preventDefault()
    $("save").click()
    return
  }
  if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && lang === "ts") {
    $("run").click()
    return
  }
  if (e.target.closest("textarea,button,input,select,[role=dialog]")) return
  if (e.key === " " && e.target.closest(".ly-viewport")) {
    queueMicrotask(sync)
    return
  }
  const btn = { " ": "play", ",": "prev", ".": "next" }[e.key]
  if (btn) {
    e.preventDefault()
    $(btn).click()
  }
})

async function send(path, data) {
  const r = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  })
  const body = await r.text()
  if (!r.ok) throw Error(body)
  return body
}
function stop() {
  frame?.remove()
  frame = workerReady = undefined
  request?.reject(Error("Canceled"))
  request = undefined
}
window.addEventListener("message", ({ source: from, data }) => {
  if (!frame || from !== frame.contentWindow || !request || data?.id !== request.id) return
  if (data.error) request.reject(Error(data.error))
  else request.resolve(data.tape)
  request = undefined
  if (data.fatal) stop()
})
// Reuse the type erasure when only ordinary quoted strings change. Require
// the literal stream to survive stripping, including the exact line comments.
// Any template, slash outside a string or line comment, stray quote, change
// of delimiter or erased string type sends the full source back to Node.
let previous, stripped
async function erase(source) {
  const parts = (s) =>
    s.split(/(\/\/[^\r\n\u2028\u2029]*|"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'|[\x60"'\/])/)
  if (source.length > 100000) return send("/strip", { source })
  const raw = parts(source)
  if (
    previous?.length === raw.length &&
    raw.every(
      (s, i) =>
        s === previous[i] || (i % 2 && s.length > 1 && s[0] !== "/" && s[0] === previous[i][0]),
    )
  )
    return stripped.map((s, i) => (i % 2 ? raw[i] : s)).join("")
  const code = await send("/strip", { source })
  const js = parts(code)
  if (js.length === raw.length && raw.every((s, i) => !(i % 2) || (s.length > 1 && s === js[i]))) {
    previous = raw
    stripped = js
  }
  return code
}

async function run(source, id) {
  kernel ??= fetch("/kernel").then((r) => r.json())
  if (!frame) {
    frame = document.createElement("iframe")
    frame.sandbox.add("allow-scripts")
    frame.hidden = true
    frame.src = "/sandbox"
    workerReady = new Promise((resolve) => (frame.onload = () => resolve()))
    document.body.append(frame)
  }
  const [code, assets] = await Promise.all([erase(source), kernel, workerReady])
  if (id !== serial) return
  const init = !frame.dataset.loaded
  frame.dataset.loaded = "1"
  request?.reject(Error("Superseded"))
  return new Promise((resolve, reject) => {
    request = { id, resolve, reject }
    frame.contentWindow.postMessage({ kernel: init ? assets : undefined, code, id }, "*")
  })
}

// Reuse mounted fields, mesh data and the current playhead across a
// single fixed-label edit. Effects still need the full KaTeX preflight.
// Check the entire validated scene except for the new label value. Moving
// obstacles require identical measured dimensions for every fixed label.
function relabel(tape) {
  if (
    !player ||
    lang !== "json" ||
    tape.cues ||
    tape.blocks.length !== 1 ||
    document.fonts.status === "loading"
  )
    return false
  const block = tape.blocks[0],
    items = block.items,
    previous = player.tape.blocks[0].items
  const i = items.findIndex(
    (p, j) => (p.kind === "text" || p.kind === "tex") && p.value !== previous[j]?.value,
  )
  const label = items[i],
    old = previous[i]
  if (!old || !label || label.prefer || label.effects?.length || label.reason) return false
  const unchanged = { ...block, items: items.with(i, { ...label, value: old.value }) }
  if (JSON.stringify({ ...tape, blocks: [unchanged] }) !== JSON.stringify(player.tape)) return false
  if (items.some((p) => p.prefer)) {
    const el = player.root.querySelector('.ly-type[data-item="' + i + '"]')
    if (label.kind !== "text" || !el) return false
    // Keep the old collision plan only on an exact match. Measure the
    // candidate in the same CSS, font and transformed coordinate system.
    const copy = el.cloneNode(false)
    copy.textContent = label.value
    el.after(copy)
    const a = el.getBoundingClientRect(),
      b = copy.getBoundingClientRect()
    copy.remove()
    if (a.width !== b.width || a.height !== b.height || document.fonts.status === "loading")
      return false
  }
  previous[i] = label
  try {
    player.seek(player.time)
    player.root.querySelector(".ly-copy").hidden = true
  } catch (e) {
    previous[i] = old
    player.seek(player.time)
    throw e
  }
  return true
}

let first = true
async function refresh() {
  const start = performance.now(),
    id = ++serial,
    s = code.value
  documents[lang] = s
  colorize()
  if (lang === "ts" && !program) {
    status("Run to enable live preview")
    return
  }
  try {
    let tape,
      spans = []
    if (lang === "ts") {
      const data = await run(s, id)
      if (id !== serial) return
      tape = L.parseTape(data)
    } else if (lang === "tikz") tape = L.fromTikz(s, { title: names.tikz })
    else {
      const data = JSON.parse(s)
      tape = L.adaptTape(data)
      spans = jsonRanges(s, data)
    }
    if (first && tape.theme) theme.value = tape.theme
    const resume = !first && player?.playing
    const t = first ? tape.duration : Math.min(player.time, tape.duration)
    if (relabel(tape)) {
      await document.fonts.ready
      if (id !== serial) return
    } else {
      // Mount in a connected, same-size container. A parse or layout failure
      // leaves the last valid preview available for comparison.
      const holder = document.createElement("div")
      preview.append(holder)
      let next
      try {
        next = L.player(holder, tape, {
          theme: theme.value,
          mode: "cinema",
          time: t,
          playbackRate: +rate.value,
          onTimeUpdate: time,
          onEnd: sync,
        })
        timeline(tape)
        await next.ready
      } catch (e) {
        next?.destroy()
        holder.remove()
        throw e
      }
      if (id !== serial) {
        next.destroy()
        holder.remove()
        return
      }
      const old = player?.root.parentElement
      player?.destroy()
      old?.remove()
      player = next
      first = false
    }
    ranges = spans
    source = s
    if (resume) player.play()
    sync()
    time(t)
    const ms = performance.now() - start
    status("Preview updated in " + ms.toFixed(1) + " ms")
    document.dispatchEvent(new CustomEvent("lyranim-preview", { detail: { ms, lang, id } }))
  } catch (e) {
    if (id === serial) report(e)
  }
}
// A paste with line breaks can dispatch several identical input events.
code.oninput = () => {
  if (documents[lang] !== code.value) refresh()
}
code.onkeydown = (e) => {
  if (e.key === "Tab" && !e.shiftKey && !e.metaKey && !e.ctrlKey) {
    e.preventDefault()
    code.setRangeText("  ", code.selectionStart, code.selectionEnd, "end")
    refresh()
  }
}
function select(langName) {
  lang = langName
  program = false
  first = true
  player?.destroy()
  player = undefined
  active = undefined
  source = ""
  preview.replaceChildren()
  $("issues").textContent = ""
  $("issues").classList.remove("problem")
  stop()
  for (const el of $("langs").children)
    el.setAttribute("aria-pressed", String(el.dataset.lang === lang))
  $("filename").textContent = names[lang]
  $("run").hidden = lang !== "ts"
  $("run").textContent = "Run"
  code.value = documents[lang]
  code.setSelectionRange(0, 0)
  code.scrollTop = code.scrollLeft = 0
  refresh()
}
$("run").onclick = () => {
  if (lang !== "ts") return
  program = true
  $("run").textContent = "Re-run"
  refresh()
}
$("langs").onclick = (e) => {
  if (e.target.dataset.lang && e.target.dataset.lang !== lang) select(e.target.dataset.lang)
}
$("open").onchange = async (e) => {
  const f = e.target.files[0]
  if (f)
    load({
      lang: /\.ts$/i.test(f.name) ? "ts" : /\.(tex|tikz)$/i.test(f.name) ? "tikz" : "json",
      source: await f.text(),
      name: f.name,
    })
  e.target.value = ""
}
function load(project) {
  if (project) {
    documents[project.lang] = project.source
    names[project.lang] = project.name
  }
  select(project?.lang || "tikz")
}
$("exports").onclick = async (e) => {
  if (!player || !e.target.matches("button")) return
  try {
    const ext = e.target.textContent.toLowerCase()
    const { tape, time, state, notes } = player,
      options = { time, state, notes, theme: theme.value }
    const result =
      ext === "html"
        ? await send("/html", { tape, options })
        : ext === "tex"
          ? await L.toTikzTexMeasured(tape, time * 1000, options)
          : ext === "svg"
            ? await L.toSVG(tape, time * 1000, options)
            : JSON.stringify({ ...tape, theme: theme.value }, null, 2)
    download(tape.title.replace(/\W+/g, "-") + "." + ext, result)
  } catch (e) {
    report(e)
  }
}
function download(name, result) {
  const link = document.createElement("a")
  link.href = URL.createObjectURL(new Blob([result], { type: "application/octet-stream" }))
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
  status("Saved " + link.download)
}
$("save").onclick = () => download(names[lang], code.value)
const split = $("split")
function resize(v) {
  const x = Math.min(80, Math.max(20, v))
  split.setAttribute("aria-valuenow", String(Math.round(x)))
  split.parentElement.style.setProperty("--split", x + "%")
}
split.onpointerdown = (e) => split.setPointerCapture(e.pointerId)
split.onpointermove = (e) => {
  if (split.hasPointerCapture(e.pointerId)) resize((100 * e.clientX) / innerWidth)
}
split.onkeydown = (e) => {
  if (["ArrowLeft", "ArrowRight"].includes(e.key))
    resize(+split.getAttribute("aria-valuenow") + (e.key === "ArrowLeft" ? -2 : 2))
}
// Single-line declarations are produced by the package build. Keep them
// out of the preview loop, including the initial page load.
const query = $("query"),
  matches = $("matches")
let entries = []
$("reference").onclick = async () => {
  $("api").showModal()
  query.value =
    code.value.slice(code.selectionStart, code.selectionEnd).match(/^(?:L\.)?(\w+)$/)?.[1] ?? ""
  query.select()
  try {
    if (!entries.length)
      entries = (await (await fetch("/api")).text())
        .split("\n")
        .flatMap((line) => {
          const m = line.match(
            /^(?:\/\*\* (.*) \*\/)?(export )?(?:declare )?((?:const|type|class|function|interface) ([\w$]+).*)$/,
          )
          return m ? [{ name: m[4], doc: m[1], public: !!m[2], signature: m[3] }] : []
        })
        .sort((a, b) => a.name.localeCompare(b.name))
    query.oninput()
  } catch (e) {
    matches.textContent = e.message
  }
}
query.oninput = () => {
  const q = query.value.trim().replace(/^L\./, "").toLowerCase()
  const results = entries.filter((e) =>
    e.public ? e.name.toLowerCase().includes(q) : e.name.toLowerCase() === q,
  )
  const rank = (x) => (x.name.toLowerCase() === q ? 0 : x.name.toLowerCase().startsWith(q) ? 1 : 2)
  results.sort(
    (a, b) =>
      rank(a) - rank(b) || Number(Object.hasOwn(L, b.name)) - Number(Object.hasOwn(L, a.name)),
  )
  matches.replaceChildren(
    ...results.map((e) => {
      const row = document.createElement("article")
      const head = document.createElement("strong")
      head.textContent =
        (Object.hasOwn(L, e.name) ? "L." : "") + e.name + (e.public ? "" : " (internal)")
      const decl = document.createElement("pre")
      decl.textContent = e.signature.replace(/"[^"]*"|[,:;|&]/g, (s) =>
        s.length > 1 ? s : "|&".includes(s) ? " " + s + " " : s + " ",
      )
      row.append(head, decl)
      if (e.doc) row.append(e.doc)
      return row
    }),
  )
  if (!results.length) matches.textContent = "No matching names"
  matches.scrollTop = 0
}
load(await (await fetch("/project")).json())
