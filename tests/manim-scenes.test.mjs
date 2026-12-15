import test from "node:test"
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"
import * as L from "lyranim"
import * as M from "lyranim/manim"
import { LYRANIM_CAPABILITIES } from "lyranim/capabilities"
import measurements from "../examples/manim-measurements.mjs"
import { browserSession } from "../scripts/browser.mjs"
import { auditTapes } from "../scripts/audit.mjs"

const box = (x, y, w = 2, h = w) => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h],
]
const area = (paths) => paths.reduce((s, p) => s + L.signedArea(p.points), 0)
const json = (x) => JSON.parse(JSON.stringify(x))
function python(program, input) {
  const p = spawnSync(
    process.env.PYTHON ?? "python3",
    ["-c", "from lyranim import *\nimport sys,json\n" + program],
    {
      encoding: "utf8",
      env: { ...process.env, PYTHONPATH: "python" },
      input: JSON.stringify(input),
    },
  )
  assert.equal(p.status, 0, p.stderr)
  return JSON.parse(p.stdout)
}

test("Manim • Boolean areas for crossings, shared edges, vertices, holes and disconnected contours", () => {
  const a = box(0, 0)
  for (const [b, overlap] of [
    [box(0, 0), 4],
    [box(1, 0), 2],
    [box(1, 1).reverse(), 1],
    [box(2, 0), 0],
    [box(2, 2), 0],
    [box(3, 0), 0],
    [box(0.5, 0.5, 1), 1],
  ]) {
    const s = L.signedArea(b)
    assert.equal(area(M.Intersection(a, b)), overlap)
    assert.equal(area(M.Union(a, b)), 4 + Math.abs(s) - overlap)
    assert.equal(area(M.Difference(a, b)), 4 - overlap)
    assert.equal(area(M.Exclusion(a, b)), 4 + Math.abs(s) - 2 * overlap)
  }
  const outer = M.Difference(a, box(0.5, 0.5, 1), { fill: "cyan" })
  assert.equal(outer[0].width, 0)
  assert.deepEqual(
    outer.map((p) => L.signedArea(p.points)),
    [3, 4, -1],
  )
  assert.equal(area(M.Intersection(outer, box(0.75, 0.75, 0.5))), 0)
  assert.throws(() => M.Union([[0, 0]], a))
  assert.throws(() =>
    M.Intersection(
      [
        [0, 0],
        [1, 1],
        [0, Infinity],
      ],
      a,
    ),
  )
  assert.throws(() => M.Intersection(a, L.arc([0, 0], 1, 0, 6, 2049)))
  const l = L.ring([300, 210], 108),
    r = L.ring([419, 210], 108)
  const u = area(M.Union(l, r)),
    i = area(M.Intersection(l, r)),
    sum = 2 * area([l])
  assert.ok(i > 0 && Math.abs(u + i - sum) < 1e-7)
  assert.ok(Math.abs(area(M.Exclusion(l, r)) - (u - i)) < 1e-7)
})

test("Manim • detached scenes, camera save and restore, matrix correspondence", () => {
  const p = L.path([
      [480, 270],
      [550, 180],
    ]),
    d = L.dotAt([550, 180])
  const sc = new M.MovingCameraScene("Camera")
    .add(p)
    .saveState()
    .focus([330, 150], 2)
    .restore(0.75)
    .play(L.Indicate(p))
  assert.deepEqual(
    sc.toTape().blocks[0].focus.map((e) => e.center),
    [
      [330, 150],
      [480, 270],
    ],
  )
  assert.equal(sc.time, 2.75)
  assert.throws(() => new M.MovingCameraScene("empty").restore())
  const a = new M.LinearTransformationScene("Map").add(p, d).applyMatrix(
    [
      [-1, 0],
      [0, 1],
    ],
    2,
  )
  const before = a.toTape()
  const tape = a
    .applyMatrix([
      [1, 1],
      [0, 1],
    ])
    .toTape()
  const [line, pin] = tape.blocks[0].items
  for (const [t, x] of [
    [0, 550],
    [1, 480],
    [2, 410],
    [2.5, 455],
    [3, 500],
    [1, 480],
    [0, 550],
  ]) {
    assert.deepEqual(L.pathsAt(line, t)[0].points[1], [x, 180])
    assert.deepEqual(L.add(pin.at, L.atTime(pin, t).offset), [x, 180])
  }
  // A preceding optical morph can change the contour length. The matrix
  // must start from that new triangle, including its closing edge.
  const shape = L.path(
    [
      [450, 300],
      [500, 300],
    ],
    {
      effects: [
        {
          kind: "morph",
          start: 0,
          duration: 1,
          to: [
            {
              closed: true,
              points: [
                [450, 300],
                [500, 300],
                [480, 240],
              ],
            },
          ],
        },
      ],
    },
  )
  const changed = new M.LinearTransformationScene("Change")
    .add(shape)
    .applyMatrix([
      [-1, 0],
      [0, 1],
    ])
    .toTape().blocks[0].items[0]
  assert.equal(L.pathsAt(changed, 1.5)[0].closed, true)
  assert.deepEqual(L.pathsAt(changed, 1.5)[0].points, [
    [480, 300],
    [480, 300],
    [480, 240],
  ])
  assert.equal(before.blocks[0].items[0].effects.length, 1)
  assert.equal(p.effects, undefined)
  assert.match(L.toTikzTex(tape, 1000), /\(480,180\)/)
  assert.match(L.renderPosterSvg(tape, { time: 1 }), /480 180/)
  line.effects[0].to[0].points.pop()
  assert.throws(() => L.parseTape(tape))
})

test("Manim • tracker bindings produce inert frames and roll back on sampling errors", () => {
  const t = new M.ValueTracker(-1)
  const base = L.dotAt([200, 250])
  const scene = new M.MovingCameraScene("Clock").wait(0.5).play(
    M.add_updater(
      base,
      t,
      1,
      (p, x) => {
        p.at[0] += x
      },
      { steps: 2, ease: "linear" },
    ),
  )
  const tape = json(scene.toTape())
  const [p] = tape.blocks[0].items
  assert.deepEqual(
    p.frames.map(([v]) => v.at[0]),
    [199, 200, 201],
  )
  assert.deepEqual(base.at, [200, 250])
  assert.equal(t.incrementValue(1).getValue(), 2)
  assert.deepEqual(p.timing, { start: 0.5, duration: 2, ease: "linear" })
  assert.equal(L.redrawFrame(p, 1, {})[0].at[0], 199.5)
  assert.throws(
    () =>
      scene.play(
        M.always_redraw(t, 4, (x) => {
          if (x > 3) throw Error("sample")
          return M.DecimalNumber(x)
        }),
      ),
    /sample/,
  )
  assert.equal(t.getValue(), 2)
  assert.deepEqual(json(scene.toTape()), tape)
  assert.throws(() => new M.ValueTracker(NaN))
  assert.throws(() => t.incrementValue(Infinity))
  assert.throws(() => M.alwaysRedraw(t, 2, M.DecimalNumber, { duration: -1 }))
  assert.throws(() => M.DecimalNumber(NaN))
  assert.throws(() => M.DecimalNumber(1, { places: 21 }))
  assert.throws(() => M.Code("pass", { focus: [{ line: 2, start: 1, duration: 1 }] }))
  assert.throws(() => M.BarChart([1, 2], { range: [-1, 1] }))
})

test("Manim • Python and TypeScript produce matching numeric tracks, widgets, regions and camera data", () => {
  const cases = [-0, -2.5, 2.5, 0.125, 1.005, -0.1, 0.25, 1e20, 1.1e-18]
  const a = box(0, 0, 4),
    b = box(2, 2, 4)
  const result = python(
    String.raw`
values,a,b = json.load(sys.stdin)
c = ZoomedScene("Lens").activate_zooming().zoom_to([520,270],5).play(always_redraw(ValueTracker(0),3,DecimalNumber,steps=4))
l = LinearTransformationScene("Matrix").add(BraceBetweenPoints([200,260],[610,260])).apply_matrix([[1,2],[0,1]])
print(json.dumps([
 [DecimalNumber(x,places=k) for x in values for k in [0,2,20]],BarChart([-1,0,3],names=["a","b","c"]),
 Code("for x in values:\n    print(x)",focus=[dict(line=2,start=0,duration=1)]),
 c.to_dict(),l.to_dict(),[f(a,b,fill="cyan") for f in [Union,Difference,Intersection,Exclusion]]
]))
`,
    [cases, a, b],
  )
  const c = new M.ZoomedScene("Lens")
    .activateZooming()
    .zoomTo([520, 270], 5)
    .play(M.alwaysRedraw(new M.ValueTracker(0), 3, M.DecimalNumber, { steps: 4 }))
  const l = new M.LinearTransformationScene("Matrix")
    .add(M.BraceBetweenPoints([200, 260], [610, 260]))
    .applyMatrix([
      [1, 2],
      [0, 1],
    ])
  const opts = { theme: "obsidian-cinema" }
  assert.deepEqual(
    json([
      cases.flatMap((v) => [0, 2, 20].map((places) => M.DecimalNumber(v, { places }))),
      M.BarChart([-1, 0, 3], { names: ["a", "b", "c"] }),
      M.Code("for x in values:\n    print(x)", { focus: [{ line: 2, start: 0, duration: 1 }] }),
      c.toTape(opts),
      l.toTape(opts),
      [M.Union, M.Difference, M.Intersection, M.Exclusion].map((f) => f(a, b, { fill: "cyan" })),
    ]),
    result,
  )
})

test("Manim • packaged CLI and Python SDK share strict AST lowering and refuse ambient writes", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "lyranim-scene-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, "example.py")
  const source = String.raw`from manim import *
class Demo(ZoomedScene):
    def construct(self):
        t=ValueTracker(0)
        shape=Difference(Square(side_length=4),Circle(),fill_color=BLUE,fill_opacity=.4)
        d=DecimalNumber().add_updater(lambda m:m.set_value(t.get_value()).move_to(3*LEFT))
        a=Code(code_string="n = 3\nprint(n)").shift(2*DOWN)
        self.add(shape,d,a)
        self.activate_zooming()
        self.play(self.zoomed_camera.frame.animate.shift(RIGHT),t.animate.set_value(3),Indicate(a.code_lines[1]))
`
  const run = (src) => {
    writeFileSync(file, src)
    return spawnSync(process.execPath, ["scripts/cli.mjs", "from-manim", file], {
      encoding: "utf8",
    })
  }
  const r = run(source)
  assert.equal(r.status, 0, r.stderr)
  const result = L.parseTape(r.stdout)
  assert.deepEqual(result, python("print(from_manim(json.load(sys.stdin)).to_json())", source))
  assert.equal(
    result.blocks[0].items.find((p) => p.kind === "redraw").frames.at(-1)[0].value,
    "3.00",
  )
  assert.ok(result.blocks[0].loupe.track.length)
  assert.match(
    run(source.replace("m.set_value(t.get_value())", "m.set_value(t.set_value(1))")).stderr,
    /E-updater/,
  )
})

test("Manim • a moving lens clips ink and filled Boolean holes survive both SVG themes", async (t) => {
  const session = await browserSession()
  t.after(session.close)
  const hole = M.Difference(box(200, 150, 275), box(265, 215, 145), { color: "cyan", fill: "cyan" })
  const s = new M.ZoomedScene("Loupe")
    .add(hole, L.dotAt([507, 270], { color: "coral", radius: 8 }))
    .activateZooming({ at: [740, 240], radius: 90 })
    .zoomTo([315, 270], 3, 2)
  const tape = s.toTape()
  const invalid = json(tape)
  invalid.blocks[0].loupe.radius = "90"
  assert.throws(() => L.parseTape(invalid))
  const report = await auditTapes(session, [tape], { both: true, fps: 12 })
  assert.equal(report.failed + report.browserErrors, 0, JSON.stringify(report.findings.slice(0, 2)))
  const tex = L.toTikzTex(tape)
  assert.match(tex, /\\path\[fill=/)
  const { page } = session
  for (const theme of Object.keys(L.themes)) {
    const data = await page.evaluate(
      async ([tape, theme]) => {
        await load({ ...tape, theme })
        const order = []
        for (const t of [0, 1, 2, 1, 0]) {
          p.seek(t)
          order.push(
            [...p.root.querySelectorAll(".ly-frame > svg > path")]
              .filter((n) => n.getAttribute("display") !== "none")
              .map((n) => n.getAttribute("d")),
          )
        }
        const pixels = []
        for (const t of [0, 2]) {
          const src = L.renderPosterSvg(tape, { time: t, theme })
          const img = new Image()
          img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(src)
          await img.decode()
          const c = document.createElement("canvas")
          c.width = 960
          c.height = 540
          const ctx = c.getContext("2d")
          ctx.drawImage(img, 0, 0, 960, 540)
          const rgb = (x, y) =>
            "#" +
            [...ctx.getImageData(x, y, 1, 1).data]
              .slice(0, 3)
              .map((n) => n.toString(16).padStart(2, "0"))
              .join("")
              .toUpperCase()
          pixels.push(
            [
              [240, 250],
              [330, 230],
              [820, 240],
              [850, 240],
              [740, 240],
            ].map(([x, y]) => rgb(x, y)),
          )
        }
        return { order, pixels }
      },
      [tape, theme],
    )
    assert.deepEqual(data.order[0], data.order.at(-1))
    assert.deepEqual(data.order[1], data.order[3])
    assert.notDeepEqual(data.order[0], data.order[1])
    const { cyan, paper, coral } = L.themes[theme]
    assert.deepEqual(data.pixels[0], [cyan, paper, coral, paper, paper])
    assert.equal(data.pixels[1][4], paper)
  }
})

test("Manim • both Studio templates and SDK examples stay legible across the entire sequence", async (t) => {
  const session = await browserSession()
  t.after(session.close)
  const demo = measurements(L)
  const lens = python(
    "from lyranim.manim import translate\nresult = translate(json.load(sys.stdin), strict=True)\nassert not result.diagnostics, result.report()\nprint(result.scene.to_json())",
    readFileSync("examples/manim-lens.py", "utf8"),
  )
  const studios = LYRANIM_CAPABILITIES.studioTemplates
    .filter((x) => ["inset", "shear"].includes(x.id))
    .map((x) => L.parseTape(x.source))
  assert.equal(studios.length, 2)
  const report = await auditTapes(session, [...studios, demo, L.parseTape(lens)], {
    both: true,
    fps: 12,
    allSliders: true,
  })
  assert.equal(report.failed + report.browserErrors, 0, JSON.stringify(report.findings.slice(0, 2)))
  for (const [theme, { amber, ink }] of Object.entries(L.themes)) {
    for (const i of [0, 1, 2, 1, 0]) {
      const svg = L.renderPosterSvg(demo, { theme, time: 0.6 + 1.3 * i })
      const colors = [...svg.matchAll(/font-family="monospace"[^>]*fill="(#[a-f\d]{6})"/gi)].map(
        (m) => m[1].toLowerCase(),
      )
      assert.deepEqual(
        colors,
        [0, 1, 2].map((n) => (i === n ? amber : ink).toLowerCase()),
      )
    }
  }
})

test("Manim • concave Boolean contours preserve vertex order and area in both SDKs", () => {
  let seed = 3789
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  // Radial order produces simple polygons with deep notches.
  const polygon = (x, y) => {
    const n = 3 + Math.floor(random() * 14)
    return L.seq(n, (i) => L.add([x, y], L.cis((i / n) * 2 * Math.PI, 12 + random() * 40)))
  }
  const pairs = L.seq(48, () => [
    polygon(200, 200),
    polygon(165 + random() * 75, 185 + random() * 55),
  ])
  const reference = python(
    `print(json.dumps([[[p["points"] for p in op(a,b)] for op in [Union, Intersection, Difference, Exclusion]] for a,b in json.load(sys.stdin)]))`,
    pairs,
  )
  for (const [i, [a, b]] of pairs.entries()) {
    const [union, common, minus, xor] = [M.Union, M.Intersection, M.Difference, M.Exclusion].map(
      (f, j) => {
        const rings = f(a, b)
        assert.deepEqual(
          rings.map((p) => p.points),
          reference[i][j],
        )
        return area(rings)
      },
    )
    assert.ok(Math.abs(union + common - L.signedArea(a) - L.signedArea(b)) < 1e-8)
    assert.ok(Math.abs(xor - union + common) < 1e-8)
    assert.ok(Math.abs(minus + common - L.signedArea(a)) < 1e-8)
  }
})
