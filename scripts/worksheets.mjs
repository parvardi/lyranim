import { mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { browserSession } from "./browser.mjs"
import { showcase, classroomShowcase } from "../dist/showcase/index.js"
import meta from "../package.json" with { type: "json" }

const dir = process.argv[2] || "output/pdf"
await mkdir(dir, { recursive: true })
const session = await browserSession()
try {
  const { page } = session
  await page.addStyleTag({
    content:
      "@media print { .ly-paper {zoom:1.04} .ly-paper .ly-frame + .ly-frame {break-before:page} }",
  })
  await page.exposeFunction("printCollection", async () => {
    await page.pdf({
      path: join(dir, "lyranim-worksheets-" + meta.version + ".pdf"),
      format: "A4",
      landscape: true,
      printBackground: true,
      margin: { top: "28mm", bottom: "26mm", left: "12mm", right: "12mm" },
    })
  })
  await page.evaluate(async (tape) => {
    document.title = "Lyranim · " + tape.blocks.length + " mathematical studies"
    await window.load(tape)
    window.print = window.printCollection
    await p.exportPage("pdf")
  }, classroomShowcase())
  for (const [i, tape] of showcase.entries()) {
    const id = String(i + 1).padStart(2, "0")
    const [tex, svg] = await page.evaluate(async (tape) => {
      await window.load(tape)
      return [await p.exportPage("tex"), await p.exportPage("svg")]
    }, tape)
    await writeFile(join(dir, id + ".tex"), tex)
    await writeFile(join(dir, id + ".svg"), svg)
  }
  if (session.errors.length) throw Error(session.errors.join("\n"))
  console.log("Wrote the PDF collection and", showcase.length, "SVG / TeX pairs to", dir)
} finally {
  await session.close()
}
