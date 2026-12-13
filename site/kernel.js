// This module is bundled with the CLI's instrumented worker. The parent
// editor only passes source after an explicit Run in a sandboxed iframe.
import * as api from "../src/index.js"
import { transform } from "sucrase"
import { decode } from "@jridgewell/sourcemap-codec"
const engine = Promise.resolve(api)
function prepareSource(source) {
  const input = source.replace(/^([ \t]*)export[ \t]+default\b/m, (s) =>
    "return".padStart(s.length),
  )
  const { code, sourceMap } = transform(input, {
    transforms: ["typescript"],
    disableESTransforms: true,
    filePath: "lesson.ts",
    sourceMapOptions: { compiledFilename: "lesson.js" },
  })
  const rows = decode(sourceMap.mappings)
  return {
    code,
    mapColumn: (line, col) => {
      const seg = rows[line]?.findLast((x) => x[0] <= col && x.length >= 4)
      return seg && seg[2] === line ? seg[3] + col - seg[0] : col
    },
  }
}
