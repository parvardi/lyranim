// Optional notebook gate. Use a separately installed Pyodide runtime and
// the built wheel. Nothing in the npm library or Python package imports it.
import assert from "node:assert/strict"
import { globSync, readFileSync } from "node:fs"
import { posix, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import pkg from "../package.json" with { type: "json" }

const base = "output/v" + pkg.version.split(".").slice(0, 2).join(".")
const runtime = resolve(base, "wasm/node_modules/pyodide")
const { loadPyodide } = await import(pathToFileURL(resolve(runtime, "pyodide.mjs")).href)
const py = await loadPyodide({ indexURL: runtime + "/" })
const { FS } = py
// Only trusted tests, notebook cells and their fixtures enter the virtual
// filesystem. In particular, there is no checkout of the Python package here.
for (const file of globSync([
  "package.json",
  "python/tests/*.py",
  "python/tests/fixtures/*.json",
  "docs/cookbook/*.{md,qmd,py}",
  "examples/distribute.py",
  "examples/manim-lens.py",
  "examples/manim-measurements.mjs",
  "examples/notebooks/**/*.py",
  "examples/notebooks/*.ipynb",
])) {
  const path = "/checkout/" + file.replaceAll("\\", "/")
  FS.mkdirTree(posix.dirname(path))
  FS.writeFile(path, readFileSync(file))
}
FS.writeFile(
  "/candidate.whl",
  readFileSync(base + "/dist-py/lyranim-" + pkg.version + "-py3-none-any.whl"),
)
// Exercise the browser-facing SDK. The full host suite, including the
// process-spawning Python CLI tests, is run separately on native Python.
const passed = py.runPython(`
import os, sys, sysconfig, unittest, zipfile
with zipfile.ZipFile("/candidate.whl") as archive:
    archive.extractall(sysconfig.get_path("purelib"))
os.chdir("/checkout/python")
sys.path.insert(0, os.getcwd())
import lyranim
assert "/site-packages/" in lyranim.__file__
print(sys.platform, sys.version.split()[0], lyranim.__version__, flush=True)
modules = "sdk algorithms stagecraft manim_scenes dialects parity notebooks scene security validate cookbook".split()
suite = unittest.defaultTestLoader.loadTestsFromNames(["tests.test_" + name for name in modules])
result = unittest.TextTestRunner().run(suite)
result.wasSuccessful() and not result.skipped and result.testsRun >= 257
`)
assert.equal(passed, true)
