import { type XYZ, finite } from "../math.js"
import { dot3, cross3 } from "../geometry/index.js"
import {
  type Atom,
  type Bond,
  type BondOptions,
  type LatticeBasis,
  structure,
  latticeBasis,
  fractionalToCartesian,
  unitFraction,
} from "./crystals.js"

function numeric(value: string | undefined) {
  const raw = value?.trim().replace(/\(\d+\)(?=([eE][+-]?\d+)?$)/, "")
  if (!raw || !/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(raw))
    throw RangeError("Missing or invalid structural number")
  const x = Number(raw)
  finite(x)
  return x
}
function element(value: string) {
  const symbol = value.trim().match(/^[A-Za-z]{1,2}/)?.[0]
  if (!symbol) throw RangeError("Invalid atom symbol")
  return symbol[0].toUpperCase() + symbol.slice(1).toLowerCase()
}
function occupancy(value?: string) {
  const x = !value || value === "." || value === "?" ? 1 : numeric(value)
  if (x < 0 || x > 1) throw RangeError("Invalid fractional occupancy")
  return x
}
function link(bonds: Bond[], seen: Set<string>, a?: number, b?: number) {
  if (a === undefined || b === undefined || a === b) return
  const pair: Bond = a < b ? [a, b] : [b, a]
  const key = pair.join()
  if (!seen.has(key)) {
    seen.add(key)
    bonds.push(pair)
  }
}
function lines(data: string) {
  if (data.length > 20000000) throw RangeError("Structure input too large")
  return data.replace(/^\uFEFF/, "").split(/\r\n?|\n/)
}
export function parsePDB(
  data: string,
  options: BondOptions & { model?: number; alternate?: string } = {},
) {
  let current = 1,
    chosen = options.model,
    inModel = false,
    basis: LatticeBasis | undefined
  const sites = new Map<string, { serial: number; atom: Atom; alternate: string }>()
  const links: string[] = []
  let name = ""
  for (const line of lines(data)) {
    const record = line.slice(0, 6).trim()
    const at = (i: number, n: number) => line.slice(i, i + n).trim()
    if (record === "MODEL") {
      current = numeric(at(10, 4))
      inModel = true
    } else if (record === "ENDMDL") inModel = false
    else if (record === "TITLE") name += (name ? " " : "") + at(10, 70)
    else if (record === "CRYST1")
      basis = latticeBasis(
        [numeric(at(6, 9)), numeric(at(15, 9)), numeric(at(24, 9))],
        [numeric(at(33, 7)), numeric(at(40, 7)), numeric(at(47, 7))],
      )
    else if (record === "CONECT" && (!inModel || chosen === current)) links.push(line)
    else if (record === "ATOM" || record === "HETATM") {
      chosen ??= current
      if (current !== chosen) continue
      const alt = at(16, 1)
      if (alt && options.alternate && alt !== options.alternate) continue
      const label = at(12, 4),
        serial = numeric(at(6, 5))
      const symbol =
        at(76, 2) || (line[12] === " " || /\d/.test(line[12]) ? label.replace(/^\d/, "")[0] : label)
      const atom: Atom = {
        element: element(symbol),
        label,
        occupancy: occupancy(at(54, 6)),
        position: [numeric(at(30, 8)), numeric(at(38, 8)), numeric(at(46, 8))],
      }
      const key = alt ? line.slice(12, 16) + line.slice(17, 27) : "#" + serial
      const old = sites.get(key)
      if (
        !old ||
        atom.occupancy! > old.atom.occupancy! ||
        (atom.occupancy === old.atom.occupancy && alt < old.alternate)
      )
        sites.set(key, { atom, serial, alternate: alt })
    }
  }
  const index = new Map<number, number>(),
    atoms: Atom[] = [],
    bonds: Bond[] = [],
    seen = new Set<string>()
  for (const { atom, serial } of sites.values()) {
    if (index.has(serial)) throw RangeError("Duplicate selected atom serial")
    index.set(serial, atoms.length)
    atoms.push(atom)
  }
  for (const l of links) {
    const i = index.get(numeric(l.slice(6, 11)))
    for (let p = 11; p < 31; p += 5)
      if (l.slice(p, p + 5).trim()) link(bonds, seen, i, index.get(numeric(l.slice(p, p + 5))))
  }
  return structure(atoms, basis, bonds, options, name || undefined)
}

type Token = { v: string; control?: string }
function tokenize(data: string) {
  const src = lines(data),
    out: Token[] = []
  for (let j = 0; j < src.length; j++) {
    const s = src[j]
    if (s.startsWith(";")) {
      const text = [s.slice(1)]
      while (++j < src.length && !src[j].startsWith(";")) text.push(src[j])
      if (j === src.length) throw RangeError("Unclosed CIF text")
      out.push({ v: text.join("\n") })
      continue
    }
    for (let i = 0; i < s.length;) {
      if (/\s/.test(s[i])) {
        i++
        continue
      }
      if (s[i] === "#") break
      if (out.length >= 2000000) throw RangeError("Too many CIF tokens")
      const q = s[i]
      if (q === "'" || q === '"') {
        const start = ++i
        while (i < s.length && (s[i] !== q || !/\s/.test(s[i + 1] ?? " "))) i++
        if (i === s.length) throw RangeError("Unclosed CIF quote")
        out.push({ v: s.slice(start, i++) })
        continue
      }
      const start = i++
      while (i < s.length && !/\s/.test(s[i])) i++
      const v = s.slice(start, i)
      out.push({
        v,
        control: /^(?:_|data_|loop_$|stop_$|save_|global_$)/i.test(v)
          ? v.toLowerCase().replaceAll(".", "_")
          : undefined,
      })
    }
  }
  return out
}
function columns(data: string, block?: string) {
  const tokens = tokenize(data)
  const cols = new Map<string, string[]>()
  let current: string | undefined
  for (let i = 0; i < tokens.length;) {
    const { control, v } = tokens[i++]
    if (control?.startsWith("data_")) {
      if (current !== undefined) break
      if (!block || v.slice(5).toLowerCase() === block.toLowerCase()) current = v.slice(5)
      continue
    }
    if (block && current === undefined) continue
    if (control === "loop_") {
      const tags: string[] = []
      while (tokens[i]?.control?.startsWith("_")) tags.push(tokens[i++].control!)
      if (!tags.length || new Set(tags).size !== tags.length) throw RangeError("Invalid CIF loop")
      const lists = tags.map((tag) => {
        const list: string[] = []
        cols.set(tag, list)
        return list
      })
      let n = 0
      while (i < tokens.length && !tokens[i].control) lists[n++ % tags.length].push(tokens[i++].v)
      if (!n || n % tags.length) throw RangeError("Ragged CIF loop")
    } else if (control?.startsWith("_")) {
      if (!tokens[i] || tokens[i].control) throw RangeError("Missing CIF value")
      cols.set(control, [tokens[i++].v])
    } else if (control !== "stop_") throw RangeError("Unexpected CIF token")
  }
  return { cols, name: current }
}
/** Parse affine fractional symmetry operations as signed terms. No code execution. */
function symmetry(op: string) {
  if (op.length > 192) throw RangeError("Long symmetry operation")
  const rows = op
    .toLowerCase()
    .replace(/\s/g, "")
    .split(",")
    .map((part) => {
      const v: XYZ = [0, 0, 0]
      let offset = 0
      const terms = /([+-])(?:(\d*)\*?([xyz])|(\d+(?:\.\d*)?|\.\d+)(?:\/(\d+))?)/y
      const s = /^[+-]/.test(part) ? part : "+" + part
      while (terms.lastIndex < s.length) {
        const m = terms.exec(s)
        if (!m) throw RangeError("Unsupported CIF symmetry operation")
        const sign = m[1] === "-" ? -1 : 1
        if (m[3]) v["xyz".indexOf(m[3])] += sign * Number(m[2] || 1)
        else offset += (sign * Number(m[4])) / Number(m[5] ?? 1)
      }
      finite(...v, offset)
      return { v, offset }
    })
  if (rows.length !== 3 || Math.abs(dot3(rows[0].v, cross3(rows[1].v, rows[2].v))) !== 1)
    throw RangeError("Invalid symmetry matrix")
  return (p: XYZ) => unitFraction(rows.map(({ v, offset }) => dot3(v, p) + offset) as XYZ)
}
export function parseCIF(
  data: string,
  options: BondOptions & { block?: string; symmetry?: boolean } = {},
) {
  const { cols, name } = columns(data, options.block)
  const get = (key: string) => cols.get("_" + key)
  const value = (key: string) => get(key)?.[0]
  const lengths = ["a", "b", "c"].map((x) => value("cell_length_" + x)),
    angles = ["alpha", "beta", "gamma"].map((x) => value("cell_angle_" + x))
  const basis = lengths.some(Boolean)
    ? latticeBasis(
        lengths.map(numeric) as XYZ,
        angles.some(Boolean) ? (angles.map(numeric) as XYZ) : undefined,
      )
    : undefined
  const prefix = get("atom_site_fract_x") ? "fract" : "cartn"
  const coords = ["x", "y", "z"].map((axis) => get("atom_site_" + prefix + "_" + axis))
  const n = coords[0]?.length
  if (!n || coords.some((row) => row?.length !== n) || (prefix === "fract" && !basis))
    throw RangeError("Missing coordinates or unit cell")
  const ops =
    options.symmetry === false || prefix === "cartn"
      ? undefined
      : (get("space_group_symop_operation_xyz") ?? get("symmetry_equiv_pos_as_xyz"))
  if ((ops?.length ?? 1) * n > 250000) throw RangeError("Excessive symmetry expansion")
  const transforms = ops?.map(symmetry) ?? [(p: XYZ) => p]
  const label = get("atom_site_label") ?? get("atom_site_label_atom_id") ?? get("atom_site_id")
  const types = get("atom_site_type_symbol")
  const atoms: Atom[] = [],
    bonds: Bond[] = [],
    seen = new Set<string>()
  const labels = new Map<string, number[]>()
  for (let i = 0; i < n; i++) {
    const p = coords.map((row) => numeric(row![i])) as XYZ
    const common = {
      element: element(types?.[i] ?? label?.[i] ?? ""),
      label: label?.[i],
      occupancy: occupancy(get("atom_site_occupancy")?.[i]),
    }
    const bySite = new Map<string, number>()
    const indices = transforms.map((transform) => {
      const f = transform(p),
        key = f.map((v) => Math.round(v * 1e8)).join()
      let j = bySite.get(key)
      if (j === undefined) {
        j = atoms.length
        bySite.set(key, j)
        atoms.push(
          prefix === "fract"
            ? { ...common, fractional: f, position: fractionalToCartesian(basis!, f) }
            : { ...common, position: p },
        )
      }
      return j
    })
    if (label) labels.set(label[i], indices)
  }
  get("geom_bond_atom_site_label_1")?.forEach((a, i) => {
    const b = get("geom_bond_atom_site_label_2")?.[i]
    const u = labels.get(a),
      v = b && labels.get(b)
    const codes = [1, 2].map((k) => get("geom_bond_site_symmetry_" + k)?.[i])
    if (u && v && codes.every((code) => !code || code === "." || code === "1_555"))
      u.forEach((j, r) => link(bonds, seen, j, v[r]))
  })
  return structure(atoms, basis, bonds, options, name)
}
