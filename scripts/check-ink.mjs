// Exercise the *serialized* SVG stroke, pen glow and independently moving dot.
// The reference uses polygon/chord bounds. No integration, speed evaluation,
// LUT knots, SVG getPointAtLength or engine geometry helpers are used by it.
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import * as L from "../dist/index.js"
import { browserSession } from "./browser.mjs"

const norm = ([x, y], [u, v]) => Math.hypot(x - u, y - v)
const mid = ([x, y], [u, v]) => [(x + u) / 2, (y + v) / 2]
function halves([a, b, c, d]) {
  const ab = mid(a, b),
    bc = mid(b, c),
    cd = mid(c, d)
  const l = mid(ab, bc),
    r = mid(bc, cd),
    center = mid(l, r)
  return [
    [a, ab, l, center],
    [center, r, cd, d],
  ]
}
function bounds([a, b, c, d]) {
  const lo = norm(a, d),
    hi = norm(a, b) + norm(b, c) + norm(c, d)
  return { estimate: (hi + lo) * 0.5, gap: Math.max(0, hi - lo) }
}
function reference(cubics) {
  const leaves = []
  let length = 0,
    error = 0
  function refine(c, w, depth) {
    const { estimate, gap } = bounds(c)
    if (gap <= w || depth === 42) {
      leaves.push({ c, start: length })
      length += estimate
      error += gap / 2
      return
    }
    for (const child of halves(c)) refine(child, w / 2, depth + 1)
  }
  for (const c of cubics) refine(c, 0.00001 / cubics.length, 0)
  assert.ok(error < 0.0000051)
  function at(f) {
    let lo = 0,
      hi = leaves.length
    const s = f * length
    while (hi - lo > 1) {
      const k = (lo + hi) >>> 1
      if (leaves[k].start > s) hi = k
      else lo = k
    }
    let { c, start } = leaves[lo]
    for (let i = 0; i < 48; i++) {
      const [l, r] = halves(c)
      const cut = start + bounds(l).estimate
      if (s <= cut) c = l
      else {
        c = r
        start = cut
      }
    }
    return c[0]
  }
  return { at, length, error }
}

// Two clipped Hermite approximations to y = 1/x. The pen has no
// drawing distance between the two disjoint branches at the pole.
async function poleCheck(page) {
  const route = (xs) => {
    const pos = (x, h) => [480 + 110 * (x + h), 270 - 50 / x + (50 * h) / (x * x)]
    return xs.slice(1).map((x1, i) => {
      const x0 = xs[i],
        d = (x1 - x0) / 3
      return [pos(x0, 0), pos(x0, d), pos(x1, -d), pos(x1, 0)]
    })
  }
  const branches = [
    route([-3.5, -2, -1.2, -0.7, -0.42, -0.25]),
    route([0.24, 0.4, 0.67, 1.1, 1.95, 3.2]),
  ]
  const [a, b] = branches.map(reference)
  const split = a.length / (a.length + b.length)
  const [l, r] = branches.map((p) => new L.ArcLengthLUT(p).length)
  const handoff = (5 * l) / (l + r)
  const tape = L.scene("A clipped reciprocal", function* () {
    yield L.Create(L.path(branches[0]), { duration: handoff, ease: "linear" })
    yield L.Create(L.path(branches[1]), { duration: 5 - handoff, ease: "linear" })
  })
  const positions = await page.evaluate(async (tape) => {
    await window.load(tape)
    const frames = []
    for (const d of [1, -1])
      for (let j = 0; j <= 600; j++) {
        const i = d === 1 ? j : 600 - j
        p.seek(i / 120)
        const visible = [...p.root.querySelectorAll(".ly-frame path[stroke-width]")].filter(
          (el) => Number(el.getAttribute("stroke-width")) > 0,
        )
        frames.push(
          visible.map((el) =>
            el
              .getAttribute("d")
              .match(/-?\d+(?:\.\d+)?/g)
              .map(Number)
              .slice(-2),
          ),
        )
      }
    return frames
  }, tape)
  assert.equal(positions.length, 1202)
  let api = 0,
    svg = 0
  for (const [j, row] of positions.entries()) {
    const i = j <= 600 ? j : 1201 - j
    assert.deepEqual(row, positions[i])
    const f = i / 600
    const visible = L.drawBranches(branches, f)
    assert.equal(row.length, i === 0 ? 0 : f < split ? 1 : 2)
    assert.equal(visible.length, row.length)
    const expected = f <= split ? [a.at(f / split)] : [a.at(1), b.at((f - split) / (1 - split))]
    for (const [k, point] of row.entries()) {
      assert.ok(visible[k].every(([x]) => (k ? x > 480 : x < 480)))
      api = Math.max(api, norm(expected[k], visible[k].at(-1)))
      svg = Math.max(svg, norm(expected[k], point))
    }
  }
  assert.ok(api < 0.000022 && svg < 0.00073, JSON.stringify({ api, svg }))
  return { handoff, frames: positions.length, api, svg }
}

const knots = [
  [63, 300],
  [166, 180],
  [354, 410],
  [626, 123],
  [773, 380],
  [887, 260],
]
const routes = {
  corner: [
    [
      [71, 85],
      [71, 85],
      [71, 85],
      [420, 85],
    ],
    [
      [420, 85],
      [420, 200],
      [420, 226],
      [420, 444],
    ],
    [
      [420, 444],
      [872, 444],
      [872, 444],
      [872, 444],
    ],
  ],
  cusp: [
    [
      [420, 250],
      [942, 250],
      [18, 250],
      [420, 250],
    ],
  ],
  loop: [
    [
      [418, 308],
      [922, 3],
      [22, 30],
      [418, 308],
    ],
    [
      [418, 308],
      [650, 490],
      [720, 83],
      [750, 310],
    ],
  ],
  tight: [
    [
      [60, 442],
      [802, 440],
      [21, 377],
      [446, 339],
    ],
    [
      [446, 339],
      [598, 320],
      [889, 120],
      [522, 159],
    ],
  ],
  hobby: L.hobbySpline(knots, { tension: 1.15 }),
  centripetal: L.catmullRom(knots),
}
const checks = []
const browser = await browserSession(true)
try {
  for (const [name, cubics] of Object.entries(routes)) {
    const ref = reference(cubics)
    const measured = new L.ArcLengthLUT(cubics)
    const lengthError = Math.abs(ref.length - measured.length)
    assert.ok(lengthError <= ref.error + 1e-8)
    for (const [effect, ease] of [
      ["Create", "linear"],
      ["Write", "smooth"],
    ]) {
      const item = L.path(cubics, { color: "cyan", width: 3 })
      const dot = L.dotAt(cubics[0][0], { color: "amber", radius: 4 })
      const clock = { duration: 5, ease }
      const tape = L.scene(name, function* () {
        yield L.play(L[effect](item, clock), L.MoveAlongPath(dot, item, clock))
      })
      const rows = await browser.page.evaluate(async (tape) => {
        await window.load(tape, { theme: "obsidian-cinema" })
        const result = []
        const numbers = (el) =>
          el
            .getAttribute("d")
            .match(/-?\d+(?:\.\d+)?/g)
            .map(Number)
        const center = (el) => {
          const v = numbers(el)
          if (v.length !== 50) throw Error("Expected a 24-sided dot")
          return [(v[0] + v[24]) / 2, (v[1] + v[25]) / 2]
        }
        for (const dir of [1, -1]) {
          for (let j = 0; j <= 600; j++) {
            const i = dir === 1 ? j : 600 - j
            p.seek(i / 120)
            const nodes = p.root.querySelectorAll(".ly-frame path[stroke-width]")
            if (nodes.length !== (i === 0 ? 1 : i === 600 ? 2 : 3))
              throw Error("Unexpected paths " + nodes.length + " at " + i)
            const active = i > 0 && i < 600
            if (active && !nodes[1].getAttribute("filter").startsWith("url("))
              throw Error("Missing glow")
            result.push({
              i,
              stroke: i ? numbers(nodes[0]).slice(-2) : null,
              glow: active ? center(nodes[1]) : null,
              dot: center(nodes[nodes.length - 1]),
            })
          }
        }
        return result
      }, tape)
      assert.equal(rows.length, 1202)
      const errors = { engine: 0, stroke: 0, glow: 0, dot: 0 }
      const counts = { engine: 0, stroke: 0, glow: 0, dot: 0 }
      for (const [j, row] of rows.entries()) {
        if (j > 600) assert.deepEqual(row, rows[row.i])
        const t = row.i / 600
        const f = ease === "linear" ? t : 6 * t ** 5 - 15 * t ** 4 + 10 * t ** 3
        const q = ref.at(f)
        for (const [field, point] of Object.entries({
          engine: measured.pointAt(f),
          stroke: row.stroke,
          glow: row.glow,
          dot: row.dot,
        })) {
          if (point === null) continue
          errors[field] = Math.max(errors[field], norm(point, q))
          counts[field]++
        }
      }
      assert.deepEqual(counts, { engine: 1202, stroke: 1200, glow: 1198, dot: 1202 })
      assert.ok(errors.engine < 0.000011, JSON.stringify(errors))
      for (const key of ["stroke", "glow", "dot"])
        assert.ok(errors[key] < 0.00072, JSON.stringify(errors))
      checks.push({
        name,
        effect,
        ease,
        length: ref.length,
        halfGap: ref.error,
        lengthError,
        counts,
        errors,
      })
    }
  }
  const pole = await poleCheck(browser.page)
  assert.deepEqual(browser.errors, [])
  const sha256 = createHash("sha256").update(readFileSync("dist/index.js")).digest("hex")
  console.log(JSON.stringify({ sha256, fps: 120, seconds: 5, pole, checks }, null, 2))
} finally {
  await browser.close()
}
