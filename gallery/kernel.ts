import { transform } from "sucrase"
import * as api from "../src/index.js"
self.onmessage = (e) => {
  try {
    const code = transform(e.data.code, { transforms: ["typescript"] }).code
    const build = Function("L", "tape", '"use strict";\n' + code)
    const tape = api.parseTape(build(api, e.data.tape))
    self.postMessage({ tape: JSON.stringify(tape) })
  } catch (error) {
    self.postMessage({ error: String(error) })
  }
}
