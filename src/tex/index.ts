import { clamp } from "../math.js"
import { type TextItem, progress } from "../tape.js"
import { typeset } from "./typeset.js"
import { animateTex, paintTerms } from "./morph-v2.js"
export { instrument, copyTex, markup, typeset, logicalBox, terms, matches } from "./typeset.js"
export { texTree, diffTex } from "./morph-v2.js"
export function formula(
  el: HTMLElement,
  item: TextItem,
  t: number,
  macros?: Record<string, string>,
) {
  let value = item.value,
    highlight: string[] | undefined
  const effects = item.effects ?? []
  for (const e of effects) {
    if (e.kind !== "match" || t < e.start) continue
    if (t >= e.start + e.duration) {
      value = e.tex
      highlight = e.highlight
      continue
    }
    return animateTex(el, item, value, e, progress(t, e), macros)
  }
  const active = highlight?.join(" ") ?? ""
  if (
    el.dataset.transition ||
    el.dataset.formula !== value ||
    (el.dataset.highlight ?? "") !== active
  ) {
    if (active) {
      paintTerms(el, value, macros ?? {}, highlight)
      el.dataset.highlight = active
    } else {
      delete el.dataset.highlight
      typeset(el, value, macros)
    }
    delete el.dataset.transition
    el.dataset.formula = value
  }
  for (const token of el.querySelectorAll<HTMLElement>(".ly-cancel")) {
    token.classList.remove("ly-cancel")
    token.style.opacity = ""
  }
  for (const e of effects)
    if (e.kind === "cancel" && t >= e.start) {
      const k = progress(t, e)
      for (const token of el.querySelectorAll<HTMLElement>("[data-term]"))
        if (e.ids.includes(token.dataset.term!)) {
          token.classList.add("ly-cancel")
          token.style.setProperty("--strike", String(Math.min(1, k * 2)))
          token.style.opacity = String(1 - 0.36 * clamp(2 * k - 1))
        }
    }
}
export const underbrace = (tex: string, caption: string) =>
  "\\underbrace{" + tex + "}_{" + caption + "}"
export { glyphContours, texContours } from "./outline.js"
