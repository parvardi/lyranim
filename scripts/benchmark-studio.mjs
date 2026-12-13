import { chromium } from "playwright"
import { studio } from "./studio.mjs"
import { measureEdits } from "./measure-edits.mjs"

const server = await studio({ port: 0 })
const browser = await chromium.launch()
try {
  const results = await measureEdits(browser, "http://127.0.0.1:" + server.address().port + "/")
  if (results.some((result) => result.p95 >= 25)) process.exitCode = 1
} finally {
  await browser.close()
  server.close()
}
