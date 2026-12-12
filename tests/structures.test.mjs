import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import * as L from "lyranim"
import { browserSession } from "../scripts/browser.mjs"
const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, a + " ≠ " + b)
const xyz = (a, b) => a.forEach((x, i) => near(x, b[i]))
const crystalCIF = readFileSync("examples/perovskite.cif", "utf8")
const pdb = readFileSync("examples/water.pdb", "utf8")
const cif = L.parseCIF(crystalCIF, { bonds: "none" })
const water = L.parsePDB(pdb)
const cube = cif.basis
const basis = L.latticeBasis([4, 5, 6], [60, 70, 80])
const molecule = L.cubicPerovskite()
const parts = pdb.split("\n")
const alternate = (serial, alt, occ) =>
  parts[1].slice(0, 10) +
  serial +
  parts[1].slice(11, 16) +
  alt +
  parts[1].slice(17, 54) +
  occ.toFixed(2).padStart(6) +
  parts[1].slice(60)
const camera = { theta: 0, phi: 0 }
const tape = (options = {}) => ({
  version: 1,
  title: "Crystal",
  duration: 4,
  blocks: [
    {
      start: 0,
      id: "cell",
      height: 540,
      items: [
        L.model({
          type: "crystal",
          structure: molecule,
          plane: [1, 1, 0],
          camera,
          center: [480, 270],
          scale: 50,
          timing: { start: 0, duration: 4 },
          ...options,
        }),
      ],
    },
  ],
})
const cases = {
  "triclinic cell lengths and angles": () => {
    const [a, b, c] = basis
    xyz(
      basis.map((p) => Math.hypot(...p)),
      [4, 5, 6],
    )
    for (const [x, y, theta] of [
      [b, c, 60],
      [a, c, 70],
      [a, b, 80],
    ])
      near(L.dot3(L.unit3(x), L.unit3(y)), Math.cos((theta * Math.PI) / 180))
  },
  "dual basis": () =>
    L.reciprocalBasis(basis).forEach((q, i) =>
      basis.forEach((v, j) => near(L.dot3(q, v), +(i === j))),
    ),
  "fractional round trip": () => {
    const p = [-0.125, 0.632, 0.78]
    xyz(L.cartesianToFractional(basis, L.fractionalToCartesian(basis, p)), p)
  },
  "illegal lattice angles": () => {
    assert.throws(() => L.latticeBasis([1, 1, 1], [10, 10, 120]))
    assert.throws(() => L.reciprocalBasis([basis[0], basis[0], basis[1]]))
  },
  "twelve distinct edges": () => {
    const edges = L.cellEdges(basis)
    assert.equal(new Set(edges.map((p) => p.join())).size, 12)
  },
  "cubic (110)": () => {
    const { spacing, vertices, normal, center } = L.millerPlane(cube, [1, 1, 0])
    near(spacing, Math.sqrt(8))
    xyz(center, [2, 2, 2])
    xyz(normal, [Math.SQRT1_2, Math.SQRT1_2, 0])
    assert.equal(vertices.length, 4)
    vertices.forEach(([x, y]) => near(x + y, 4))
  },
  "negative Miller index": () => {
    const p = L.millerPlane(cube, [-1, 0, 0])
    near(p.level, -1)
    p.vertices.forEach((v) => near(v[0], 4))
  },
  "hexagonal section": () => assert.equal(L.millerPlane(cube, [1, 1, 1], 1.5).vertices.length, 6),
  "oblique section": () => {
    const d = L.millerPlane(basis, [3, 2, -1])
    for (const v of d.vertices) near(L.dot3(d.normal, v), d.spacing * d.level)
  },
  "missed and invalid planes": () => {
    for (const args of [[[0, 0, 0]], [[1, 0.1, 1]], [[1, 1, 1], 5]])
      assert.throws(() => L.millerPlane(cube, ...args))
  },
  "boundary multiplicities": () => {
    const unit = L.crystalUnitCell(cif, { cutoff: 2.02 })
    assert.equal(unit.atoms.length, 15)
    assert.equal(unit.atoms.filter((a) => a.element === "Ca").length, 8)
    assert.equal(unit.atoms.filter((a) => a.element === "O").length, 6)
    assert.equal(unit.bonds.length, 6)
    assert.equal(unit.bondSource, "estimated")
    assert.equal(L.crystalUnitCell(unit, { boundary: false }).atoms.length, 5)
  },
  "CIF quoted labels, case, comments, uncertainty": () => {
    const s = L.parseCIF(
      crystalCIF
        .replace("Ca1", "'Ca 01'")
        .replace("_cell_length_a 4.0", "_cell_length_A 4.000(7) # estimate"),
    )
    assert.equal(s.atoms[0].label, "Ca 01")
    near(s.basis[0][0], 4)
  },
  "CIF multiline text and data block selection": () => {
    const prefix = "data_first\n_title\n;\n_text\n;\n"
    assert.equal(L.parseCIF(prefix + crystalCIF, { block: "perovskite" }).atoms.length, 5)
  },
  "fractional symmetry fixes special positions": () => {
    const ops = "loop_\n_space_group_symop_operation_xyz\n'x,y,z'\n'-x,-y,-z'\n"
    const a = L.parseCIF(
      crystalCIF.replace("loop_", ops + "loop_").replace("Ca 0 0 0", "Ca .1 .3 .4"),
    )
    assert.equal(a.atoms.length, 6)
    xyz(a.atoms[1].fractional, [0.9, 0.7, 0.6])
  },
  "screw operation with fractions": () => {
    const a = L.parseCIF(
      crystalCIF.replace("loop_", "_symmetry_equiv_pos_as_xyz '-y + 1/2, x, z+1/3'\nloop_"),
    )
    xyz(a.atoms[0].fractional, [0.5, 0, 1 / 3])
  },
  "mmCIF Cartesian columns": () => {
    const s = L.parseCIF(
      "data_a\nloop_\n_atom_site.type_symbol\n_atom_site.Cartn_x\n_atom_site.Cartn_y\n_atom_site.Cartn_z\nTi 0.5 0.2 4.6\n",
    )
    xyz(s.atoms[0].position, [0.5, 0.2, 4.6])
  },
  "CIF explicit bond priority": () => {
    const s = L.parseCIF(
      crystalCIF +
        "loop_\n_geom_bond_atom_site_label_1\n_geom_bond_atom_site_label_2\nTi1 O2\nO2 Ti1\n",
    )
    assert.equal(s.bondSource, "explicit")
    assert.deepEqual(s.bonds, [[1, 3]])
  },
  "reject invalid arithmetic, missing coordinates and ragged loops": () => {
    for (const s of [
      crystalCIF + "X\n",
      crystalCIF.replace("4.0", "?"),
      crystalCIF.replace("loop_", "_space_group_symop_operation_xyz 'alert(),y,z'\nloop_"),
      crystalCIF.replace("loop_", "_space_group_symop_operation_xyz 'x,y,z+1/0'\nloop_"),
    ])
      assert.throws(() => L.parseCIF(s))
  },
  "PDB connectivity is undirected and de-duplicated": () => {
    assert.deepEqual(water.bonds, [
      [0, 1],
      [0, 2],
    ])
    assert.equal(water.bondSource, "explicit")
    assert.equal(water.atoms.length, 3)
    xyz(water.atoms[2].position, [-0.758, 0, 0.586])
  },
  "PDB model selection": () => {
    const data =
      "MODEL        1\n" + parts[1] + "\nENDMDL\nMODEL        2\n" + parts[2] + "\nENDMDL"
    assert.equal(L.parsePDB(data).atoms[0].element, "O")
    assert.equal(L.parsePDB(data, { model: 2 }).atoms[0].element, "H")
    assert.throws(() => L.parsePDB(data, { model: 3 }))
  },
  "PDB alternate occupancy": () => {
    const data = alternate(1, "A", 0.4) + "\n" + alternate(2, "B", 0.6)
    assert.equal(L.parsePDB(data).atoms.length, 1)
    near(L.parsePDB(data).atoms[0].occupancy, 0.6)
    near(L.parsePDB(data, { alternate: "A" }).atoms[0].occupancy, 0.4)
  },
  "PDB fixed cell and missing element": () => {
    const s = L.parsePDB(
      "CRYST1    4.000    5.000    6.000  90.00  90.00  90.00 P 1           1\n" +
        parts[2].slice(0, 76),
    )
    assert.equal(s.atoms[0].element, "H")
    xyz(
      s.basis.map((p) => Math.hypot(...p)),
      [4, 5, 6],
    )
  },
  "distinct estimated connectivity": () => {
    const a = L.parsePDB(parts.slice(0, 4).join("\n"))
    assert.equal(a.bondSource, "estimated")
    assert.deepEqual(a.bonds, water.bonds)
    assert.deepEqual(L.parsePDB(pdb, { bonds: "none" }).bonds, [])
  },
  "unresolvable search scale": () =>
    assert.throws(() => L.estimateBonds(water.atoms, Number.MIN_VALUE)),
  "orthographic atom occlusion clips a separate bond": () => {
    const s = {
      atoms: [
        [-2, 0, 0],
        [2, 0, 0],
        [0, 1, 0],
      ].map((position) => ({ position, element: "C" })),
      bonds: [[0, 1]],
    }
    const r = L.molecularProjection(s, { camera, radii: { C: 0.5 }, scale: 100 })
    assert.equal(r.bonds.length, 2)
    r.bonds.forEach((line) => near(L.dist(...line.points), 100))
    assert.equal(r.balls.at(-1).index, 2)
  },
  "off-axis perspective ellipses satisfy the tangent cone": () => {
    const c = { ...camera, focal: 8, projection: "perspective" }
    const s = { atoms: [{ element: "C", position: [2, 1, 1] }], bonds: [] }
    const a = L.molecularProjection(s, {
      camera: c,
      radii: { C: 0.5 },
      center: [0, 0],
      origin: [0, 0, 0],
      scale: 1,
    })
    const ball = a.balls[0]
    assert.ok(ball.major > L.norm(ball.vertical))
    for (const [x, y] of a.items[0].points) {
      const ray = [x, -8, -y],
        v = [2, -7, 1]
      near(Math.hypot(...L.cross3(v, L.unit3(ray))), 0.5)
    }
  },
  "back-to-front depth sorting": () => {
    const r = L.molecularProjection(molecule, { cell: true, plane: [1, 1, 0] })
    for (const xs of [r.balls, r.bonds])
      for (let j = 1; j < xs.length; j++) assert.ok(xs[j].depth >= xs[j - 1].depth)
  },
  "invalid molecular tape": () => {
    for (const m of [
      { structure: water },
      { structure: { ...molecule, bonds: [[2, 100]] } },
      { radii: { Ti: -1 } },
      { colors: { O: "invalid" } },
      { plane: [0, 0, 0] },
    ])
      assert.throws(() => L.parseTape(tape(m)))
  },
  "editable TikZ ball colors round trip": () => {
    const t = L.toTikzTex(tape(), 2100)
    assert.equal(t.match(/ball color=/g).length, 15)
    assert.equal(L.compileTikz(t).items.filter((p) => p.ball).length, 15)
    assert.equal(L.compileTikz("\\shade[ball color=blue] (0,0) circle (1);").items[0].ball, true)
  },
}
for (const [name, fn] of Object.entries(cases)) test("Crystals • " + name, fn)
test("Crystals • reusable shading, measured TeX, reverse orbit", async () => {
  const b = await browserSession()
  try {
    const result = await b.page.evaluate(async (t) => {
      await load(t)
      await at(0.31)
      const frame = () =>
        Array.from(document.querySelectorAll(".ly-frame [data-ball]"), (p) => p.getAttribute("d"))
      const a = frame()
      await at(0.9)
      const different = JSON.stringify(frame()) !== JSON.stringify(a)
      const r = await at(0.31)
      const source = await L.toTikzTexMeasured(t, 1240)
      return {
        count: a.length,
        shades: document.querySelectorAll(".ly-frame radialGradient").length,
        different,
        same: JSON.stringify(frame()) === JSON.stringify(a),
        n: source.match(/ball color=/g)?.length,
        problems: [...r.overlaps, ...r.clipped, ...r.broken],
      }
    }, tape())
    assert.deepEqual(result, {
      count: 15,
      shades: 3,
      different: true,
      same: true,
      n: 15,
      problems: [],
    })
    assert.deepEqual(b.errors, [])
  } finally {
    await b.close()
  }
})
