// The sandbox imports the compiled engine as api. The strip-only transform
// keeps columns, including type annotations. Track construction, not playback.
// Depth counting skips strings, template literals and comments.
function callSpan(code, name, mapColumn) {
  const at = new Error().stack?.match(/lesson\.ts:(\d+):(\d+)/)
  if (!at) return
  const line = +at[1] - 4
  const base = line ? code.split("\n").slice(0, line).join("\n").length + 1 : 0
  const generated = Number(at[2]) - 1
  const col = base + (mapColumn?.(line, generated) ?? generated)
  let start = col
  while (start > base && /[\w$.]/.test(code[start - 1])) start--
  const first = code.indexOf("(", col)
  if (first < 0) return
  let depth = 0
  const lex =
    /\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\x60(?:\\.|[^\x60\\])*\x60|[()]/g
  lex.lastIndex = first
  let m
  while ((m = lex.exec(code))) {
    if (m[0] === "(") depth++
    if (m[0] === ")" && !--depth) return { start, end: lex.lastIndex }
  }
  return { start, end: col + name.length }
}
function tracked(api, code, mapColumn) {
  const L = { ...api }
  for (const [name, fn] of Object.entries(api)) {
    if (typeof fn !== "function") continue
    L[name] = new Proxy(fn, {
      apply(f, that, args) {
        const value = Reflect.apply(f, that, args)
        const items = Array.isArray(value) ? value : [value]
        const add = items.filter((x) => x?.kind && !x.sourceSpan)
        if (value?.actions && name === "TransformMatchingTex") {
          for (const { effect } of value.actions) if (effect?.kind === "match") add.push(effect)
        }
        if (add.length) {
          const span = callSpan(code, name, mapColumn)
          if (span) for (const item of add) item.sourceSpan = span
        }
        return value
      },
    })
  }
  return L
}
self.onmessage = async ({ data: { code, id } }) => {
  try {
    const api = await engine
    const program = typeof prepareSource === "function" ? prepareSource(code) : { code }
    const build = Function("L", '"use strict";\n' + program.code + "\n//# sourceURL=lesson.ts")
    const tape = api.adaptTape(build(tracked(api, code, program.mapColumn)))
    self.postMessage({ id, tape: JSON.stringify(tape) })
  } catch (error) {
    self.postMessage({ id, error: String(error) })
  }
}
