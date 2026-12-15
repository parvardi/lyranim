"""Compare the local wheel with an offline install of the verified npm archive.

Run with python3 -I -S scripts/check-sdk-pair.py. The only inputs from the
checkout are the version and three example files. Neither SDK uses dist/.
"""

import hashlib
import json
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
from xml.etree.ElementTree import fromstring

ROOT = Path(__file__).resolve().parents[1]
VERSION = json.loads((ROOT / "package.json").read_bytes())["version"]
BASE = ROOT / "output" / ("v" + VERSION.rsplit(".", 1)[0])
ARCHIVE = BASE / "release" / f"lyranim-{VERSION}.tgz"
WHEEL = BASE / "dist-py" / f"lyranim-{VERSION}-py3-none-any.whl"
EXAMPLES = ROOT / "examples"

# Only the trusted JavaScript examples are modules. The Manim source goes
# through the isolated AST reader and the resulting JSON is treated as data.
PROBE = r"""
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import * as L from "lyranim"
import { LYRANIM_CAPABILITIES as caps } from "lyranim/capabilities"
import square from "./theorem-stage.mjs"
import mean from "./manim-measurements.mjs"
const cases = []
function add(id, data, tikz) {
  const tape = L.parseTape(data)
  const posters = {}
  for (const theme of Object.keys(L.themes)) {
    const svg = L.renderPosterSvg(tape, { theme })
    posters[theme] = createHash("sha256").update(svg).digest("hex")
  }
  cases.push({ id, tape, tikz, posters })
}
for (const { id, lang, source } of caps.studioTemplates) {
  if (!source) continue
  if (lang === "tikz") add(id, L.fromTikz(source), source)
  else add(id, source)
}
add("square", square(L))
add("mean", mean(L))
add("lens", readFileSync("lens.json", "utf8"))
console.log(JSON.stringify({ version: caps.engineVersion, cases }))
"""


def main():
    assert sys.flags.isolated and sys.flags.no_site, "Run with python3 -I -S"
    sys.path.insert(0, str(WHEEL))
    import lyranim as sdk

    assert sdk.__version__ == VERSION and Path(sdk.__file__).is_relative_to(WHEEL)
    with TemporaryDirectory(prefix="lyranim-sdks-") as folder:
        cwd = Path(folder)
        (cwd / "package.json").write_text('{"type":"module","private":true}')
        subprocess.run(
            [
                "npm",
                "install",
                "--offline",
                "--ignore-scripts",
                "--no-audit",
                "--no-fund",
                ARCHIVE,
            ],
            cwd=cwd,
            check=True,
            timeout=120,
        )
        for name in ("theorem-stage.mjs", "manim-measurements.mjs"):
            (cwd / name).write_bytes((EXAMPLES / name).read_bytes())
        cli = ["node", str(cwd / "node_modules/lyranim/scripts/cli.mjs")]
        lens = EXAMPLES / "manim-lens.py"
        data = subprocess.check_output([*cli, "from-manim", lens], cwd=cwd, timeout=60)
        assert sdk.from_manim(lens).to_dict() == json.loads(data)
        (cwd / "lens.json").write_bytes(data)
        probe = subprocess.check_output(
            ["node", "--input-type=module"],
            input=PROBE.encode(),
            cwd=cwd,
            timeout=120,
        )
        result = json.loads(probe)
        cases = result["cases"]
        assert result["version"] == VERSION and len(cases) >= 27
        imports = posters = 0
        for row in cases:
            tape = row["tape"]
            assert sdk.validate_tape(tape) == tape, row["id"]
            assert sdk.Scene.from_tape(tape).to_dict() == tape, row["id"]
            if "tikz" in row:
                assert sdk.from_tikz(row["tikz"], cli=cli).to_dict() == tape, row["id"]
                imports += 1
            assert set(row["posters"]) == {"warm-monograph", "obsidian-cinema"}
            for theme, digest in row["posters"].items():
                svg = sdk.render_poster_svg(tape, theme=theme, cli=cli)
                assert hashlib.sha256(svg.encode()).hexdigest() == digest, (
                    row["id"],
                    theme,
                )
                card = fromstring(svg)
                assert (
                    card.get("data-issues") == "0"
                    and float(card.attrib["data-time"]) > 0
                )
                posters += 1
        assert imports >= 9 and posters == 2 * len(cases)
        print(
            VERSION,
            len(cases),
            "tapes,",
            imports,
            "TikZ imports,",
            posters,
            "identical SVGs",
        )


if __name__ == "__main__":
    main()
