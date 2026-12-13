// node examples/uniform.mjs > uniform.json
// npx lyranim export uniform.json -o uniform.mp4 --fps 120
import { Create, MoveAlongPath, dotAt, parseTape, path, play, scene, tex, text } from "lyranim"

// The first and last cubics have zero parameter speed at one end.
// The arch runs through u = 2t − 1 for Bézier parameter t in [0,1].
const a = [84, 356],
  b = [336, 356],
  c = [624, 356],
  d = [876, 356]
const route = [
  [a, a, a, b],
  [b, [336, 68], [624, 68], c],
  [c, d, d, d],
]
const tape = scene(
  "One speed, two corners",
  function* () {
    const stroke = path(route, { color: "cyan", width: 3 })
    const marker = dotAt(a, { color: "coral", radius: 7 })
    const clock = { duration: 4, ease: "linear" }
    yield play(Create(stroke, clock), MoveAlongPath(marker, stroke, clock))
  },
  { theme: "obsidian-cinema" },
)

// Mark physical distance analytically, independently of the animation.
// The arch has ds/du = 216(1 + u²). At its summit s = 540.
function tick(s) {
  let x,
    y = 356,
    nx = 0,
    ny = 1
  if (s <= 252) x = 84 + s
  else if (s >= 828) x = 876 + s - 1080
  else {
    const u = 2 * Math.sinh(Math.asinh((s - 540) / 144) / 3)
    x = 480 + 216 * (u - u ** 3 / 3)
    y = 140 + 216 * u * u
    nx = (-2 * u) / (1 + u * u)
    ny = (1 - u * u) / (1 + u * u)
  }
  const h = s % 270 === 0 ? 10 : 6
  return path(
    [
      [x - h * nx, y - h * ny],
      [x + h * nx, y + h * ny],
    ],
    { color: "muted", width: 1.5 },
  )
}
const rule = (y) =>
  path(
    [
      [52, y],
      [908, y],
    ],
    { color: "major", width: 1 },
  )
const small = { family: "mono", tracking: 2, size: 14, color: "muted" }
const label = { color: "muted", size: 20 }
tape.blocks[0].items.unshift(
  text(tape.title, [52, 51], { align: "left", family: "serif", size: 36 }),
  tex(String.raw`\frac{ds}{dt}=270\,\mathrm{px/s}`, [908, 49], {
    align: "right",
    size: 24,
    color: "cyan",
  }),
  rule(92),
  path(route, { color: "muted", opacity: 0.78, width: 1.6, dash: "4 6" }),
  ...Array.from({ length: 13 }, (_, i) => tick(90 * i)),
  tex("u=-1", [336, 390], label),
  tex("u=0", [480, 183], label),
  tex("u=1", [624, 390], label),
  rule(420),
  text("ON THE ARCH", [52, 451], { ...small, align: "left" }),
  tex("ds=216(1+u^2)\\,du", [52, 492], { size: 25, align: "left" }),
  text("BETWEEN TICKS", [908, 451], { ...small, align: "right" }),
  tex("\\Delta s=90\\,\\mathrm{px},\\quad \\Delta t=\\tfrac13\\,\\mathrm{s}", [908, 492], {
    size: 25,
    align: "right",
  }),
)
process.stdout.write(JSON.stringify(parseTape(tape)) + "\n")
