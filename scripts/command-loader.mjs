// Only the build's fixed CLI module uses this encoding. No command-line
// argument, scene or project path participates in module resolution.
import { readFileSync } from "node:fs"
import { decode } from "./text-resource.mjs"
export { decode }

const commands = new URL("./commands.bin", import.meta.url)
export function load(url, context, next) {
  if (url !== commands.href) return next(url, context)
  return { format: "module", source: decode(readFileSync(commands)), shortCircuit: true }
}
