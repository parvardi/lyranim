import type { Player } from "./index.js"
import type { LyranimTapeV1 } from "../tape.js"

export type NarrationWord = { text: string; start: number; end: number; cue?: string }
const id = /^[A-Za-z][\w-]{0,79}$/
function validateWords(words: NarrationWord[]) {
  if (words.length > 100000) throw RangeError("Transcript is too long")
  let last = 0
  for (const w of words) {
    if (
      !w ||
      typeof w.text !== "string" ||
      !w.text.trim() ||
      !Number.isFinite(w.start) ||
      !Number.isFinite(w.end) ||
      w.start < last ||
      w.end <= w.start ||
      (w.cue !== undefined && (typeof w.cue !== "string" || !id.test(w.cue)))
    )
      throw Error("Expected ordered, non-overlapping narration words in seconds")
    last = w.end
  }
  return words
}

/** One absolute start per whitespace-delimited word. All times in seconds. */
export function wordOffsets(text: string, starts: number[], end: number, cue?: string) {
  const words = text.trim().split(/\s+/)
  if (!text.trim() || words.length !== starts.length) throw Error("Expected one offset per word")
  return validateWords(
    words.map((text, i) => ({
      text,
      start: starts[i],
      end: starts[i + 1] ?? end,
      ...(i === 0 && cue !== undefined ? { cue } : {}),
    })),
  )
}

function seconds(raw: string) {
  const m = /^(?:(\d{2,}):)?([0-5]\d):([0-5]\d\.\d{3})$/.exec(raw)
  if (!m) throw Error("Invalid WebVTT timestamp " + raw)
  return Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3])
}
function plain(s: string) {
  const entities: Record<string, string> = {
    lt: "<",
    gt: ">",
    amp: "&",
    nbsp: "\u00a0",
    lrm: "\u200e",
    rlm: "\u200f",
  }
  return s.replace(/<[^>]*>/g, "").replace(/&(lt|gt|amp|nbsp|lrm|rlm);/g, (_, k) => entities[k])
}

/** Split VTT captions at inline timestamps, interpolating unmarked words. */
export function parseWebVTT(source: string): NarrationWord[] {
  if (typeof source !== "string" || source.length > 4000000) throw Error("Invalid WebVTT input")
  const blocks = source
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .trim()
    .split(/\n(?:[ \t]*\n)+/)
  if (!/^WEBVTT(?:[ \t].*)?(?:\n|$)/.test(blocks[0]) || blocks[0].includes("-->"))
    throw Error("Expected WebVTT header and blank line")
  const out: NarrationWord[] = []
  for (const block of blocks.slice(1)) {
    if (/^(?:NOTE|STYLE|REGION)(?:\s|$)/.test(block)) continue
    const lines = block.split("\n")
    const name = lines[0].includes("-->") ? "" : lines.shift()!
    const timing = /^(\S+)[ \t]+-->[ \t]+(\S+)(?:[ \t].*)?$/.exec(lines.shift()?.trim() ?? "")
    if (!timing) throw Error("Invalid WebVTT timing")
    let from = seconds(timing[1])
    const end = seconds(timing[2])
    if (!(from < end)) throw Error("Empty or reversed WebVTT cue")
    const marker = /^@cue\(([^)]*)\)(?:\s+|$)/
    let cue = name.trim().match(marker)?.[1]
    const body = lines
      .join(" ")
      .trim()
      .replace(marker, (_, key) => {
        cue = key
        return ""
      })
    let offset = 0
    const emit = (raw: string, until: number) => {
      const content = plain(raw).trim()
      if (until < from || until > end || (content && until === from))
        throw Error("Invalid inline timestamp")
      if (content) {
        const parts = content.split(/\s+/)
        const at = (i: number) =>
          i === parts.length ? until : from + ((until - from) * i) / parts.length
        if (parts.length + out.length > 100000) throw RangeError("Transcript is too long")
        for (let i = 0; i < parts.length; i++) {
          out.push({
            text: parts[i],
            start: at(i),
            end: at(i + 1),
            ...(cue !== undefined ? { cue } : {}),
          })
          cue = undefined
        }
      }
      from = until
    }
    for (const m of body.matchAll(/<(\d[^>]*)>/g)) {
      emit(body.slice(offset, m.index), seconds(m[1]))
      offset = m.index! + m[0].length
    }
    emit(body.slice(offset), end)
    if (cue !== undefined) throw Error("Missing text for named cue")
  }
  if (!out.length) throw Error("Empty WebVTT transcript")
  return validateWords(out)
}

/** Piecewise linear alignment between media time and scene time. */
export function narrationTimeline(
  tape: Pick<LyranimTapeV1, "duration" | "timeline">,
  words: NarrationWord[],
  duration = Math.max(tape.duration, words.at(-1)?.end ?? 0),
) {
  validateWords(words)
  if (
    !Number.isFinite(duration) ||
    duration <= 0 ||
    duration < (words.at(-1)?.end ?? 0) ||
    !Number.isFinite(tape.duration) ||
    tape.duration <= 0
  )
    throw RangeError("Invalid narration duration")
  const names = new Map<string, number>()
  for (const c of tape.timeline ?? []) {
    if (
      !id.test(c.id) ||
      names.has(c.id) ||
      !Number.isFinite(c.time) ||
      c.time < 0 ||
      c.time > tape.duration
    )
      throw Error("Invalid timeline cue")
    names.set(c.id, c.time)
  }
  const anchors = [[0, 0]]
  for (const w of words)
    if (w.cue) {
      const time = names.get(w.cue)
      if (time === undefined) throw Error("Unknown cue " + w.cue)
      if (!w.start && !time && anchors.length === 1) continue
      const last = anchors.at(-1)!
      if (w.start <= last[0] || time <= last[1] || time >= tape.duration)
        throw Error("Narration and scene cues must advance together at " + w.cue)
      anchors.push([w.start, time])
    }
  anchors.push([duration, tape.duration])
  function map(t: number, x: number, y: number) {
    if (!Number.isFinite(t)) throw RangeError("Invalid seek")
    if (t <= 0) return 0
    let a = 0,
      b = anchors.length - 1
    if (t >= anchors[b][x]) return anchors[b][y]
    while (b - a > 1) {
      const mid = (a + b) >>> 1
      if (anchors[mid][x] <= t) a = mid
      else b = mid
    }
    const p = anchors[a],
      q = anchors[b]
    return p[y] + ((q[y] - p[y]) * (t - p[x])) / (q[x] - p[x])
  }
  return {
    sceneTime: (mediaSeconds: number) => map(mediaSeconds, 0, 1),
    mediaTime: (sceneSeconds: number) => map(sceneSeconds, 1, 0),
    wordAt(mediaSeconds: number) {
      let a = -1,
        b = words.length
      while (b - a > 1) {
        const mid = (a + b) >>> 1
        if (words[mid].start <= mediaSeconds) a = mid
        else b = mid
      }
      return a >= 0 && mediaSeconds < words[a].end ? a : -1
    },
  }
}

type Clock = {
  read?(): number
  play(): void
  pause(): void
  seek(t: number): void
  rate(rate: number): void
  destroy(): void
}
// A weak link keeps normal playback independent of audio and DOM listeners.
export const clocks = new WeakMap<HTMLElement, Clock>()
export type NarrationOptions = {
  transcript?: HTMLElement
  audio?: HTMLMediaElement
  duration?: number
  onError?: (error: unknown) => void
}

/** Drive a player from optional media and render a seekable transcript. */
export function syncNarration(
  player: Player,
  input: string | NarrationWord[],
  options: NarrationOptions = {},
) {
  const words = typeof input === "string" ? parseWebVTT(input) : structuredClone(input)
  const { transcript, audio } = options
  const align = () =>
    narrationTimeline(
      player.tape,
      words,
      options.duration ?? (audio && Number.isFinite(audio.duration) ? audio.duration : undefined),
    )
  let timeline = align()
  clocks.get(player.root)?.destroy()
  const events = new AbortController()
  let active = -1,
    receiving = false,
    disposed = false
  const buttons: HTMLButtonElement[] = []
  function paint(t: number) {
    const i = timeline.wordAt(t)
    if (i === active) return
    buttons[active]?.removeAttribute("aria-current")
    buttons[i]?.setAttribute("aria-current", "true")
    active = i
  }
  function fromMedia(fn: () => void) {
    if (receiving || disposed) return
    receiving = true
    try {
      fn()
    } finally {
      receiving = false
    }
  }
  function setMedia(t: number) {
    if (!audio || receiving || Math.abs(audio.currentTime - t) < 0.00001) return
    audio.currentTime = t
  }
  function seekWord(index: number) {
    const w = words[index]
    if (!w || disposed) throw RangeError("Unknown word")
    setMedia(w.start)
    player.seek(timeline.sceneTime(w.start), true)
    paint(w.start)
  }
  function seekCue(name: string) {
    const c = player.tape.timeline?.find((c) => c.id === name)
    if (!c || disposed) throw Error("Unknown cue " + name)
    setMedia(timeline.mediaTime(c.time))
    player.seek(c.time, true)
  }
  if (transcript) {
    const fragment = transcript.ownerDocument.createDocumentFragment()
    words.forEach((w, i) => {
      const el = transcript.ownerDocument.createElement("button")
      el.type = "button"
      el.textContent = w.text
      el.className = "ly-word"
      el.dataset.start = String(w.start)
      if (w.cue) el.dataset.cue = w.cue
      el.addEventListener("click", () => seekWord(i), { signal: events.signal })
      buttons.push(el)
      fragment.append(el, " ")
    })
    transcript.replaceChildren(fragment)
  }
  const fail = (error: unknown) => {
    if (disposed) return
    player.pause()
    if (options.onError) options.onError(error)
    else
      player.root.dispatchEvent(
        new CustomEvent("lyranim-audio-error", { detail: error, bubbles: true, composed: true }),
      )
  }
  const clock: Clock = {
    read: audio
      ? () => {
          paint(audio.currentTime)
          return timeline.sceneTime(audio.currentTime)
        }
      : undefined,
    play() {
      if (audio && !receiving && audio.paused) audio.play().catch(fail)
    },
    pause() {
      if (audio && !receiving && !audio.paused) audio.pause()
    },
    rate(rate) {
      if (audio && !receiving && audio.playbackRate !== rate) audio.playbackRate = rate
    },
    seek(t) {
      const mt = timeline.mediaTime(t)
      setMedia(mt)
      paint(mt)
    },
    destroy() {
      if (disposed) return
      disposed = true
      events.abort()
      clock.pause()
      clocks.delete(player.root)
      buttons[active]?.removeAttribute("aria-current")
      if (transcript && buttons[0]?.parentElement === transcript) transcript.replaceChildren()
    },
  }
  if (audio) {
    const on = (name: string, fn: () => void) =>
      audio.addEventListener(name, () => fromMedia(fn), { signal: events.signal })
    const update = () => {
      player.seek(timeline.sceneTime(audio.currentTime))
      paint(audio.currentTime)
    }
    on("play", () => {
      update()
      player.play()
    })
    on("pause", () => {
      player.pause()
      update()
    })
    on("seeking", update)
    on("timeupdate", () => {
      if (audio.paused) update()
    })
    on("ended", () => {
      player.pause()
      update()
    })
    on("ratechange", () => {
      player.playbackRate = audio.playbackRate
    })
    on("error", () => fail(audio.error))
    audio.addEventListener(
      "loadedmetadata",
      () => {
        try {
          timeline = align()
          clock.seek(player.time)
        } catch (e) {
          fail(e)
        }
      },
      { signal: events.signal },
    )
    clock.rate(player.playbackRate)
  }
  clocks.set(player.root, clock)
  clock.seek(player.time)
  if (player.playing) clock.play()
  return {
    seekWord,
    seekCue,
    destroy: clock.destroy,
    get activeWord() {
      return active
    },
    get timeline() {
      return timeline
    },
  }
}
