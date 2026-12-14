import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import {
  scene,
  wait,
  AnimationGroup,
  Succession,
  LaggedStart,
  cue,
  block,
  focus,
  Write,
  tex,
  parseTape,
  fromTikz,
  parseWebVTT,
  wordOffsets,
  narrationTimeline,
  legacyWords,
  type LegacyCue,
} from "lyranim"

const tape = scene("Narrated", function* () {
  yield cue("start")
  yield wait(1.5)
  yield block("proof")
  yield cue("proof")
  yield wait(3)
  yield cue("close")
  yield wait(1.5)
})
test("Named cues • do not change block boundaries or duration", () => {
  assert.equal(tape.duration, 6)
  assert.deepEqual(
    tape.blocks.map((b) => b.start),
    [0, 1.5],
  )
  assert.deepEqual(tape.timeline, [
    { id: "start", time: 0 },
    { id: "proof", time: 1.5 },
    { id: "close", time: 4.5 },
  ])
})
test("Named cues • zero-cost on tapes without anchors", () => {
  const s = scene("Silent", function* () {
    yield Write(tex("x", [120, 340]))
  })
  assert.equal(Object.hasOwn(s, "timeline"), false)
})
test("Named cues • nested lagged actions retain local offsets and sort chronologically", () => {
  const s = scene("Nested", function* () {
    yield focus([480, 260], 1.25, 0.5)
    yield AnimationGroup(
      Succession(wait(3), cue("last")),
      LaggedStart([wait(2), cue("lagged"), wait(0.2)], 0.25),
      cue("first"),
    )
  })
  assert.equal(s.duration, 3.5)
  assert.deepEqual(s.timeline, [
    { id: "first", time: 0.5 },
    { id: "lagged", time: 1 },
    { id: "last", time: 3.5 },
  ])
})
test("Named cues • TikZ implicit statement times, explicit seconds and end marker", () => {
  const src = [
    "\\begin{tikzpicture}",
    "% @cue(open)",
    "\\draw (1,1)--(2,2);",
    "% @cue(at) 1.25",
    "% @cue(next)",
    "\\draw (1,0)--(2,1);",
    "% @cue(end)",
    "\\end{tikzpicture}",
  ].join("\r\n")
  const t = fromTikz(src)
  assert.deepEqual(t.timeline, [
    { id: "open", time: 0 },
    { id: "at", time: 1.25 },
    { id: "next", time: 3.01 },
    { id: "end", time: 5 },
  ])
})
for (const [name, value] of Object.entries({
  "non-array": {},
  "empty name": [{ id: "", time: 0 }],
  "JS expression": [{ id: "run()", time: 0 }],
  "missing timestamp": [{ id: "first" }],
  negative: [{ id: "one", time: -0.01 }],
  "after scene": [{ id: "end", time: 7 }],
  duplicate: [
    { id: "a", time: 0 },
    { id: "a", time: 3 },
  ],
  decreasing: [
    { id: "x", time: 1 },
    { id: "y", time: 0 },
  ],
  NaN: [{ id: "q", time: NaN }],
  "unbounded name": [{ id: "q".repeat(81), time: 0 }],
}))
  test("Timeline validation • " + name, () =>
    assert.throws(() => parseTape({ ...tape, timeline: value }), /timeline/),
  )

const vtt = (s: string) => "WEBVTT\n\n" + s
const caption = (body: string) => vtt("00:00.000 --> 00:04.000 line:50%\n" + body)
test("WebVTT • names, wrapping, inline timestamps and voice tags", () => {
  const input = caption("@cue(start) <v Speaker>Take the</v>\n<00:01.200><i>square</i> root")
  assert.deepEqual(parseWebVTT(input), [
    { text: "Take", start: 0, end: 0.6, cue: "start" },
    { text: "the", start: 0.6, end: 1.2 },
    { text: "square", start: 1.2, end: 2.5999999999999996 },
    { text: "root", start: 2.5999999999999996, end: 4 },
  ])
})
test("WebVTT • BOM, CRLF, hours, cue identifiers, comments and settings", () => {
  const raw =
    "\uFEFFWEBVTT notes\r\n\r\nNOTE not spoken\r\nx\r\n\r\nSTYLE\r\nx\r\n\r\nREGION\r\nx\r\n\r\n@cue(proof)\r\n01:05:10.125 --> 01:05:11.500 align:start\r\nfactor"
  assert.deepEqual(parseWebVTT(raw), [
    { text: "factor", start: 3910.125, end: 3911.5, cue: "proof" },
  ])
})
test("WebVTT • entity decoding occurs after removing markup", () => {
  assert.deepEqual(
    parseWebVTT(caption("<b>x</b>&nbsp;&lt;script&gt; &amp; y")).map((w) => w.text),
    ["x", "<script>", "&", "y"],
  )
})
test("WebVTT • site example aligns every named note", () => {
  const notes = parseWebVTT(readFileSync("site/public/octave.vtt", "utf8"))
  assert.deepEqual(
    notes.map((x) => [x.start, x.cue]),
    [
      [0, "root"],
      [1.5, "third"],
      [3, "fifth"],
      [4.5, "octave"],
    ],
  )
  assert.equal(notes.at(-1)?.end, 6)
})
for (const [name, raw] of Object.entries({
  empty: "WEBVTT\n\n",
  "bad header": "WEBVTTxyz\n\n00:00.000 --> 00:01.000\nx",
  "header without gap": "WEBVTT\n00:00.000 --> 00:01.000\nx",
  "missing timing": vtt("id"),
  "missing delimiter": vtt("00:00.000 -> 00:01.000\nx"),
  "bad milliseconds": vtt("00:00.0 --> 00:01.000\nx"),
  "bad minutes": vtt("60:01.000 --> 61:02.000\nx"),
  backwards: vtt("00:02.000 --> 00:01.000\nx"),
  "inline past end": caption("A <00:05.000>B"),
  "unordered inline": caption("A <00:02.000>B<00:01.000>C"),
  "zero duration word": caption("A<00:00.000>B"),
  "missing body": caption("@cue(test)"),
  "bad cue": caption("@cue(1!) go"),
  overlap: caption("A") + "\n\n00:03.000 --> 00:05.000\nB",
}))
  test("WebVTT validation • " + name, () => assert.throws(() => parseWebVTT(raw)))

const words = [
  ...wordOffsets("Start  here", [0, 0.6], 1, "start"),
  ...wordOffsets("Proof is short", [2, 3, 4], 5, "proof"),
  ...wordOffsets("Done", [6], 8, "close"),
]
const timeline = narrationTimeline(tape, words, 8)
test("Alignment • word offsets are absolute seconds with gaps", () => {
  assert.deepEqual(
    [0, 0.599, 0.6, 1, 1.9, 2, 4, 5, 6, 8].map(timeline.wordAt),
    [0, 0, 1, -1, -1, 2, 4, -1, 5, -1],
  )
})
test("Alignment • piecewise linear interpolation through named anchors", () => {
  assert.deepEqual(
    [-1, 0, 1, 2, 3, 6, 7, 8, 42].map(timeline.sceneTime),
    [0, 0, 0.75, 1.5, 2.25, 4.5, 5.25, 6, 6],
  )
  const varied = narrationTimeline(tape, wordOffsets("Proof", [1], 3, "proof"), 10)
  assert.equal(varied.sceneTime(1), 1.5)
  assert.equal(varied.sceneTime(3), 2.5)
  assert.equal(varied.mediaTime(4.5), 7)
})
test("Alignment • reverse seeks invert fractional media offsets", () => {
  const t = narrationTimeline(tape, wordOffsets("Proof", [2.37], 7, "proof"), 9.51)
  for (let i = 951; i >= 0; i--) {
    const sec = i / 100
    assert.ok(Math.abs(t.mediaTime(t.sceneTime(sec)) - sec) < 1e-12)
  }
})
test("Alignment • captions of an old tape without named anchors", () => {
  const t = narrationTimeline({ duration: 4 }, wordOffsets("A B", [0, 2], 8))
  assert.equal(t.sceneTime(2), 1)
  assert.equal(t.mediaTime(4), 8)
})
for (const [name, fn] of Object.entries({
  empty: () => wordOffsets("", [], 2),
  "missing offset": () => wordOffsets("x y", [0], 2),
  "duplicate offset": () => wordOffsets("x y", [0, 0], 2),
  "negative offset": () => wordOffsets("x", [-0.1], 2),
  "end before start": () => wordOffsets("x", [3], 2),
  "unknown cue": () => narrationTimeline(tape, wordOffsets("x", [1], 2, "skip")),
  "insufficient duration": () => narrationTimeline(tape, words, 6),
  "named cue at wrong origin": () => narrationTimeline(tape, wordOffsets("x", [0], 2, "proof")),
  "non-monotone anchors": () =>
    narrationTimeline(tape, [
      ...wordOffsets("x", [2], 3, "close"),
      ...wordOffsets("y", [3], 4, "proof"),
    ]),
  "infinite seek": () => timeline.sceneTime(Infinity),
  "NaN seek": () => timeline.mediaTime(NaN),
}))
  test("Alignment rejects " + name, () => assert.throws(fn))

const v6: LegacyCue = {
  blockId: "a",
  action: "say",
  tStartMs: 4041,
  tEndMs: 6123,
  wordOffsetsMs: [40, 1132],
  narrationText: "  a   b  ",
  audioR2Key: "recording.wav",
}
test("V6 audio • cue-local millisecond offsets convert exactly once", () => {
  assert.deepEqual(legacyWords(v6), [
    { text: "a", start: 4.081, end: 5.173 },
    { text: "b", start: 5.173, end: 6.123 },
  ])
  assert.equal(v6.audioR2Key, "recording.wav")
  assert.deepEqual(v6.wordOffsetsMs, [40, 1132])
})
for (const [key, fields] of Object.entries({
  "before zero": { tStartMs: -1 },
  "fractional ms": { wordOffsetsMs: [0, 0.4] },
  "past end": { wordOffsetsMs: [10, 2082] },
  reverse: { wordOffsetsMs: [1000, 1] },
  "missing text": { narrationText: undefined },
  "missing offsets": { wordOffsetsMs: undefined },
}))
  test("V6 audio validation • " + key, () => assert.throws(() => legacyWords({ ...v6, ...fields })))
