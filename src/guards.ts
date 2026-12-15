import type { XY } from "./math.js"

// Tape validation and the authoring helpers use identical point and ID rules.
export function validPoint(p: unknown): p is XY {
  return Array.isArray(p) && p.length === 2 && Number.isFinite(p[0]) && Number.isFinite(p[1])
}

export function validId(id: unknown) {
  return typeof id === "string" && /^[a-zA-Z][\w-]{0,79}$/.test(id)
}
