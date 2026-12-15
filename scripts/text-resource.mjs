// A lossless codec for two build assets, never for user input or tapes.
// The browser and Worker bundles have no dependency on this module.
// Layout: 24-bit big-endian decoded length, 32-bit arithmetic range
// stream, and SHA-256 of the original bytes.
import { createHash } from "node:crypto"
const digest = (bytes) => createHash("sha256").update(bytes).digest()
// Range coding with a small, adaptive text model. A shared predictor makes
// encoding and decoding use the exact same integer probability sequence.
function model(bytes, bit) {
  const hash = (x, y) => Math.imul(x, 263) ^ y
  // Byte suffixes, words, punctuation, character classes and indentation
  // predict text in the bundled Python source, CLI and Studio resources.
  const order = [0, 1, 2, 3, 4, 6, 10, 16]
  const history = new Int32Array(17),
    labels = new Int32Array(40),
    counts = new Uint16Array(16 << 21),
    hints = new Int32Array(40)
  // Quantize the log odds before mixing. All state transitions after
  // table construction are integer operations, including the gradient.
  const ln = Int16Array.from({ length: 256 }, (_, i) => Math.round(Math.log(i + 0.1) * 256))
  const squash = Int32Array.from({ length: 6145 }, (_, i) =>
    Math.round(65536 / (1 + Math.exp(12 - i / 256))),
  )
  // One pair of features per context (odds, uncontested odds). Mix
  // global weights with those selected by the last byte and two class
  // suffixes. Include the last two bytes and two prefix-dependent rows.
  const x = new Int32Array(80),
    w = new Int32Array((4865 + 8192) * 80)
  let word = 0,
    prev = 0,
    p2 = 0,
    shape = 0,
    col = 0,
    b1 = 0,
    b2 = 0,
    quote = 0,
    indent = 0,
    first = 0,
    sigil = 0
  for (let i = 0; i < bytes.length; i++) {
    let n = 0
    for (const j of order) labels[n++] = history[j]
    for (const k of [
      word,
      prev ^ word,
      b1 ^ prev,
      shape,
      hash(shape & 4095, b1),
      b2,
      hash(hash(p2, prev), word),
      hash(sigil, word),
      hash(first, word),
      hash(history[3], shape & 65535),
      hash(history[2], shape & 1048575),
      hash(b1, quote),
      hash(history[3], indent),
      hash(history[2], col),
      hash(first, history[2]),
      hash(history[2], sigil),
      sigil,
      hash(sigil, b1),
      hash(sigil, shape & 4095),
      hash(first, indent) ^ b1,
      shape & 255,
      shape & 4095,
      shape & 65535,
      shape & 1048575,
      shape & 16777215,
      prev,
      p2,
      p2 ^ word,
      prev ^ sigil,
      hash(quote, history[2]),
      hash(quote, history[3]),
      hash(quote, word),
    ])
      labels[n++] = k
    for (let j = 0; j < n; j++) labels[j] = Math.imul(hash(j + 1, labels[j]), 263)
    const t = (1 + b1) * 80,
      u = (257 + (shape & 255)) * 80,
      v = (513 + (shape & 4095)) * 80,
      pair = (8961 + (history[2] & 4095)) * 80
    let b = 1,
      offset = 1
    for (let mask = 128; mask; mask >>= 1) {
      // A bucket stores a 16-bit tag and a tree of 15 pairs of 8-bit
      // counts for the next four bits. Two choices per key limit eviction.
      if (mask === 128 || mask === 8) {
        offset = 1
        const prefix = b
        for (let j = 0; j < n; j++) {
          const code = Math.imul(labels[j] ^ prefix, 0x9e3779b9)
          let idx = (code >>> (32 - 21)) << 4
          for (let slot = 0; slot < 2; slot++) {
            const at = idx ^ (slot * 16)
            if (counts[at] === (code & 65535)) {
              idx = at
              break
            }
            const f = counts[at + 1],
              g = counts[idx + 1]
            if ((f & 255) + (f >>> 8) < (g & 255) + (g >>> 8)) idx = at
          }
          if (counts[idx] !== (code & 65535)) {
            counts[idx] = code
            for (let a = 1; a < 16; a++) counts[idx + a] = 0
          }
          hints[j] = idx
        }
      }
      // The byte prefix and its combination with the preceding character
      // class select two more sets of weights. Each set owns 80 entries.
      const r = (4609 + b) * 80,
        q = (4865 + ((shape & 15) << 8) + b) * 80
      let score = 0
      for (let j = 0; j < n; j++) {
        const entry = counts[hints[j] + offset]
        const a = entry & 255,
          c = entry >>> 8
        let h = j * 2
        const z = ln[c] - ln[a]
        x[h] = z
        score += z * (w[h] + w[h + t] + w[h + u] + w[h + v] + w[h + r] + w[h + q] + w[h + pair])
        h++
        x[h] = a && c ? 0 : z
        score += x[h] * (w[h] + w[h + t] + w[h + u] + w[h + v] + w[h + r] + w[h + q] + w[h + pair])
      }
      // Squash to a nondegenerate binary probability in units of 1/65536.
      const p = Math.max(
        1,
        Math.min(
          65535,
          squash[3072 + Math.max(-3072, Math.min(3072, Math.round(score / 1048576)))],
        ),
      )
      const yes = bit(p, i, mask)
      const err = (yes * 65536 - p) * 2
      b = 2 * b + yes
      for (let j = 0; j < n; j++) {
        const idx = hints[j] + offset
        const entry = counts[idx]
        const off = 8 * yes,
          other = 8 - off
        let a = (entry >>> off) & 255,
          c = (entry >>> other) & 255
        if (a < 240) a++
        if (c > 2) c = 2 + ((c - 2) >>> 2)
        counts[idx] = (a << off) | (c << other)
      }
      offset = 2 * offset + yes
      for (let h = 0; h < 2 * n; h++) {
        const add = (err * x[h] + 32768) >> 16
        w[h] += add
        w[h + t] += add
        w[h + u] += add
        w[h + v] += add
        w[h + r] += add
        w[h + q] += add
        w[h + pair] += add
      }
    }
    const c = (bytes[i] = b - 256)
    for (let j = 16; j > 0; j--) history[j] = hash(history[j - 1], c)
    if ((c >= 65 && c <= 122) || (c > 47 && c <= 57)) word = hash(word, c)
    else {
      if (word) {
        p2 = prev
        prev = word
        if (!first) first = word
        word = 0
      }
      if (c > 32) sigil = (sigil << 8) | c
    }
    if (c === 34 || c === 39) quote = quote === c ? 0 : quote || c
    shape =
      (shape << 4) |
      (c <= 32
        ? +(c !== 10)
        : c >= 97 && c < 123
          ? 2
          : c >= 65 && c < 91
            ? 3
            : c >= 48 && c < 58
              ? 4
              : 5 + (c % 11))
    if (col === indent && c === 32) indent++
    if (c === 10) indent = first = quote = 0
    col = c === 10 ? 0 : col + 1
    b2 = b1
    b1 = c
  }
  return bytes
}
export function encode(src) {
  if (src.length > 262144) throw RangeError("Oversized text resource")
  const out = [src.length >>> 16, (src.length >>> 8) & 255, src.length & 255]
  let lo = 0,
    hi = 0xffffffff
  model(Buffer.alloc(src.length), (p, i, mask) => {
    const mid = lo + Math.floor(((hi - lo) * p) / 65536)
    const yes = +!!(src[i] & mask)
    if (yes) hi = mid
    else lo = mid + 1
    while (hi >>> 24 === lo >>> 24) {
      out.push(lo >>> 24)
      hi = ((hi << 8) | 255) >>> 0
      lo = (lo << 8) >>> 0
    }
    return yes
  })
  out.push(lo >>> 24, (lo >>> 16) & 255, (lo >>> 8) & 255, lo & 255)
  return Buffer.concat([Buffer.from(out), digest(src)])
}
export function decode(src) {
  const size = src.readUIntBE(0, 3)
  if (size > 262144) throw Error("Invalid text resource")
  let lo = 0,
    hi = 0xffffffff,
    pos = 7,
    code = src.readUInt32BE(3)
  const plain = model(Buffer.alloc(size), (p) => {
    const mid = lo + Math.floor(((hi - lo) * p) / 65536)
    const yes = +(code <= mid)
    if (yes) hi = mid
    else lo = mid + 1
    while (hi >>> 24 === lo >>> 24) {
      code = ((code << 8) | src[pos++]) >>> 0
      hi = ((hi << 8) | 255) >>> 0
      lo = (lo << 8) >>> 0
    }
    return yes
  })
  if (code !== lo || pos !== src.length - 32 || !digest(plain).equals(src.subarray(pos)))
    throw Error("Invalid text resource")
  return plain
}
