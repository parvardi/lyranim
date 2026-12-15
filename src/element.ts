import { Locus } from "./locus.js"
import { installMeasurements, fontStyle } from "./player/styles.js"
import { type Player, player } from "./player/index.js"
import { type LyranimTapeV1, type Theme, themes } from "./tape.js"
import { type LyranVectorTapeV6 } from "./adapters/lyran-ai-v6.js"
import { fromTikz } from "./tikz/index.js"
import { adaptTape } from "./adapters/lyran-ai-v6.js"
import { checked, restoreState } from "./web/share.js"

export type PlayerSource = LyranimTapeV1 | LyranVectorTapeV6 | string
export interface LyranimElement extends HTMLElement {
  tape: PlayerSource | undefined
  src: string
  mode: "scroll" | "cinema" | "classroom"
  theme: Theme | undefined
  readonly player?: Player
  readonly ready: Promise<Player>
  currentTime: number
  playbackRate: number
  play(): Promise<void>
  pause(): void
  seek(t: number): void
}
declare global {
  interface HTMLElementTagNameMap {
    "lyranim-player": LyranimElement
  }
}

const tag = "lyranim-player"
export type PlayerStyles = { css: string; fonts: string }
/** No browser globals are dereferenced at module evaluation. A bundled player
 * installs scoped styles and registers font faces once per owning document. */
export function defineLyranim(styles?: PlayerStyles) {
  if (typeof customElements === "undefined") return
  if (styles) installMeasurements(styles)
  const registered = customElements.get(tag)
  if (registered) return registered
  class LyranimPlayerElement extends HTMLElement implements LyranimElement {
    static observedAttributes = [
      "src",
      "mode",
      "theme",
      "controls",
      "autoplay",
      "time",
      "rate",
      "loop",
      "captions",
    ]
    #connected = false
    #paused = false
    #host?: HTMLDivElement
    #instance?: Player
    #input?: PlayerSource
    #task?: AbortController
    #inline?: MutationObserver
    #pending?: Promise<Player>
    #resume?: number
    #mount() {
      if (this.#host) return this.#host
      const root = styles ? this.attachShadow({ mode: "open" }) : this
      if (styles) {
        const doc = this.ownerDocument
        fontStyle(doc)
        const sheet = doc.createElement("style")
        sheet.textContent = ":host{display:block}" + styles.css
        root.append(sheet)
      }
      const host = this.ownerDocument.createElement("div")
      host.setAttribute("part", "player")
      root.append(host)
      return (this.#host = host)
    }
    get player() {
      return this.#instance
    }
    get ready() {
      return (
        this.#pending ??
        new Promise<Player>((resolve, reject) => {
          const controller = new AbortController()
          this.addEventListener(
            "lyranim-ready",
            () => {
              controller.abort()
              resolve(this.#instance!)
            },
            { signal: controller.signal },
          )
          this.addEventListener(
            "lyranim-error",
            (e) => {
              controller.abort()
              reject((e as CustomEvent).detail)
            },
            { signal: controller.signal },
          )
        })
      )
    }
    get src() {
      return this.getAttribute("src") ?? ""
    }
    set src(value: string) {
      if (value && value === this.src && this.#input !== undefined) {
        this.tape = undefined
        return
      }
      if (value) this.setAttribute("src", value)
      else this.removeAttribute("src")
    }
    get tape() {
      return this.#input ?? this.#instance?.tape
    }
    set tape(value: PlayerSource | undefined) {
      if (value === this.#input) return
      this.#input = value
      this.#resume = undefined
      this.#load()
    }
    get currentTime() {
      return this.#instance?.time ?? Number(this.getAttribute("time") ?? 0)
    }
    set currentTime(t: number) {
      this.seek(t)
    }
    get playbackRate() {
      return this.#instance?.playbackRate ?? Number(this.getAttribute("rate") ?? 1)
    }
    set playbackRate(rate: number) {
      if (!(rate > 0 && Number.isFinite(rate))) throw RangeError("Invalid rate")
      this.setAttribute("rate", String(rate))
    }
    async play() {
      this.#paused = false
      const p = this.#instance ?? (await this.ready)
      if (!this.#paused) p.play()
    }
    pause() {
      this.#paused = true
      this.#instance?.pause()
    }
    seek(t: number) {
      if (!Number.isFinite(t)) throw RangeError("Invalid time")
      if (this.#instance) this.#instance.seek(t)
      else this.setAttribute("time", String(t))
    }
    connectedCallback() {
      // Recover properties assigned to an unupgraded element by a framework.
      for (const key of ["tape", "src", "currentTime", "playbackRate", "theme", "mode"] as const) {
        if (!Object.hasOwn(this, key)) continue
        const value = this[key]
        Reflect.deleteProperty(this, key)
        Reflect.set(this, key, value)
      }
      this.#connected = true
      this.#load()
    }
    disconnectedCallback() {
      this.#connected = false
      this.#resume = this.#instance?.time
      this.#cleanup()
    }
    set mode(v: "scroll" | "cinema" | "classroom") {
      if (v) this.setAttribute("mode", v)
      else this.removeAttribute("mode")
    }
    get mode() {
      return this.#readMode() === "classroom" ? ("scroll" as const) : ("cinema" as const)
    }
    #readMode() {
      return this.getAttribute("mode") === "scroll" || this.getAttribute("mode") === "classroom"
        ? "classroom"
        : "cinema"
    }
    set theme(v: Theme | undefined) {
      if (v) this.setAttribute("theme", v)
      else this.removeAttribute("theme")
    }
    get theme() {
      const theme = this.getAttribute("theme")
      return theme && Object.hasOwn(themes, theme) ? (theme as Theme) : undefined
    }
    attributeChangedCallback(name: string, old: string | null, value: string | null) {
      if (old === value) return
      if (name === "src") {
        this.#input = undefined
        this.#resume = undefined
      }
      if (!this.#connected) return
      if (name === "autoplay") this.#paused = value === null
      const p = this.#instance
      if (p && name === "mode") p.setMode(this.#readMode())
      else if (p && name === "theme") p.setTheme(this.theme ?? p.tape.theme ?? "obsidian-cinema")
      else if (p && name === "time" && Number.isFinite(Number(value))) p.seek(Number(value))
      else if (
        p &&
        name === "rate" &&
        Number(value ?? 1) > 0 &&
        Number.isFinite(Number(value ?? 1))
      )
        p.playbackRate = Number(value ?? 1)
      else if (p && name === "autoplay") value === null ? p.pause() : p.play()
      else if (name === "controls" || name === "captions")
        p?.setControls(this.getAttribute("controls") !== "false", this.hasAttribute("captions"))
      else if (name === "src" || (p && name !== "loop")) this.#load()
    }
    #cleanup() {
      this.#inline?.disconnect()
      this.#task?.abort()
      this.#instance?.destroy()
      this.#instance = undefined
      this.#pending = undefined
    }
    #report(type: string, detail: unknown) {
      this.dispatchEvent(
        new CustomEvent("lyranim-" + type, { detail, bubbles: true, composed: true }),
      )
    }
    #load() {
      if (!this.#connected) return
      this.#cleanup()
      this.#paused = false
      const host = this.#mount()
      host.replaceChildren()
      const trace = this.querySelector<HTMLElement>(":scope > locus")
      if (trace) trace.hidden = true
      const script = this.querySelector(
        'script[type="application/json"]:not([data-lyranim-view])',
      )?.textContent?.trim()
      const inline = script || trace?.textContent?.trim()
      if (this.#input == null && !this.src && !inline) {
        this.#inline = new MutationObserver(() => this.#load())
        this.#inline.observe(this, { childList: true, subtree: true, characterData: true })
        return
      }
      const task = (this.#task = new AbortController())
      const initialize = async () => {
        let data = this.#input
        if (data == null && this.src) {
          const url = new URL(this.src, this.baseURI)
          if (!["https:", "http:", "blob:", "data:"].includes(url.protocol))
            throw Error("Unsupported scene URL")
          const response = await fetch(url, { signal: task.signal, credentials: "same-origin" })
          if (!response.ok) throw Error("Scene request failed (" + response.status + ")")
          const body = await response.text()
          task.signal.throwIfAborted()
          data = /\.(tex|tikz)$/i.test(url.pathname) ? fromTikz(body) : body
        }
        if (data == null && !script && trace && inline) data = Locus(JSON.parse(inline))
        const time = this.#resume ?? Number(this.getAttribute("time") ?? 0)
        const rate = Number(this.getAttribute("rate") ?? 1)
        this.#resume = undefined
        if (!Number.isFinite(time) || !Number.isFinite(rate) || rate <= 0)
          throw RangeError("Invalid time or rate")
        const saved = this.querySelector(
          'script[type="application/json"][data-lyranim-view]',
        )?.textContent
        const view = saved
          ? checked({ ...JSON.parse(saved), tape: adaptTape(data ?? inline) })
          : undefined
        const p = (this.#instance = player(host, data ?? inline, {
          notes: view?.notes,
          theme: this.theme,
          mode: this.#readMode(),
          controls: this.getAttribute("controls") !== "false",
          time,
          playbackRate: rate,
          captions: this.hasAttribute("captions"),
          autoplay: this.hasAttribute("autoplay") && !this.#paused,
          onTimeUpdate: (t) => this.#report("timeupdate", t),
          onEnd: () => {
            this.#report("ended", p)
            if (this.hasAttribute("loop")) p.play()
          },
        }))
        if (view?.state) restoreState(p.state, view.state)
        await p.ready
        task.signal.throwIfAborted()
        host.getBoundingClientRect()
        await this.ownerDocument.fonts.ready
        task.signal.throwIfAborted()
        p.seek(p.time)
        this.#report("ready", p)
        return p
      }
      this.#pending = initialize()
      this.#pending.catch((e) => {
        if (task.signal.aborted) return
        this.#instance?.destroy()
        this.#instance = undefined
        host.textContent = "Unable to display scene. " + String(e)
        this.#report("error", e)
      })
    }
  }
  customElements.define(tag, LyranimPlayerElement)
  return LyranimPlayerElement
}
