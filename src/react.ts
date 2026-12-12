import type * as React from "react"
import type { Player } from "./player/index.js"
import type { Theme } from "./tape.js"
import { type LyranimElement, type PlayerSource, defineLyranim } from "./element.js"

export type LyranimProps = {
  src?: string
  tape?: PlayerSource
  mode?: "cinema" | "scroll" | "classroom"
  theme?: Theme
  controls?: boolean
  autoplay?: boolean
  time?: number
  rate?: number
  captions?: boolean
  loop?: boolean
  className?: string
  style?: React.CSSProperties
  onReady?: (p: Player) => void
  onError?: (error: unknown) => void
  onTimeUpdate?: (t: number) => void
}

/** Bind once, outside the render loop. The host owns its React version. */
export function createLyranimPlayer(react: typeof React) {
  defineLyranim()
  return react.forwardRef<LyranimElement, LyranimProps>(function LyranimPlayer(
    {
      src,
      tape,
      mode,
      theme,
      controls,
      autoplay,
      time,
      rate,
      captions,
      loop,
      className,
      style,
      onReady,
      onError,
      onTimeUpdate,
    },
    forwarded,
  ) {
    const el = react.useRef<LyranimElement>(null)
    react.useImperativeHandle(forwarded, () => el.current!, [])
    const handlers = react.useRef({ onReady, onError, onTimeUpdate })
    react.useEffect(() => {
      handlers.current = { onReady, onError, onTimeUpdate }
    })
    react.useEffect(() => {
      const host = el.current!
      const controller = new AbortController()
      const bind = <T>(type: string, fn: (v: T) => void) =>
        host.addEventListener("lyranim-" + type, (e) => fn((e as CustomEvent<T>).detail), {
          signal: controller.signal,
        })
      bind<Player>("ready", (p) => handlers.current.onReady?.(p))
      bind("error", (error) => handlers.current.onError?.(error))
      bind<number>("timeupdate", (t) => handlers.current.onTimeUpdate?.(t))
      return () => controller.abort()
    }, [])
    react.useEffect(() => {
      const host = el.current!
      if (tape !== undefined) host.tape = tape
      else {
        host.tape = undefined
        host.src = src ?? ""
      }
    }, [src, tape])
    return react.createElement("lyranim-player", {
      ref: el,
      mode,
      theme,
      controls: controls === false ? "false" : undefined,
      autoplay: autoplay ? "" : undefined,
      loop: loop ? "" : undefined,
      captions: captions ? "" : undefined,
      time,
      rate,
      className,
      style,
    })
  })
}
export default createLyranimPlayer
