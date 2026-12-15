"""Exercise the repository's own starter in Jupyter with the local release.

Optional test tool, run by check-starter.mjs. Requires nbclient, nbformat and
a Python kernel. Never run a notebook supplied by a tool or a CLI caller.
"""

import json
import os
import sys
from pathlib import Path
from xml.etree.ElementTree import fromstring
from zipfile import ZipFile

import nbformat
from nbclient import NotebookClient

version = json.loads(Path("package.json").read_bytes())["version"]
base = Path("output") / ("v" + version.rsplit(".", 1)[0])
folder = Path(sys.argv[1]).resolve()
wheel = f"lyranim-{version}-py3-none-any.whl"
player = "lyranim-autoload.global.js"
trusted = {
    "lyranim.ipynb": Path("site/public/lyranim.ipynb"),
    wheel: base / "dist-py" / wheel,
    player: Path("dist") / player,
}
# Never extract arbitrary members. Compare all three with the local build
# before running any cells. Only the checked-in notebook is executed.
with ZipFile(base / "release" / f"lyranim-examples-{version}.zip") as archive:
    for name, path in trusted.items():
        data = path.read_bytes()
        if archive.read(name) != data:
            raise ValueError(f"Unexpected content in {name}")
        with (folder / name).open("xb") as f:
            f.write(data)

nb = nbformat.read(trusted["lyranim.ipynb"], as_version=4)
nbformat.validate(nb)
nb.cells.append(
    nbformat.v4.new_code_cell(
        "assert str(wheel.resolve()) in lyranim.__file__\n"
        "assert script.is_file() and proof.to_dict()['duration'] == 10"
    )
)
env = {**os.environ, "PIP_NO_INDEX": "1", "PYTHONNOUSERSITE": "1"}
client = NotebookClient(
    nb, timeout=90, kernel_name="python3", resources={"metadata": {"path": str(folder)}}
)
client.execute(env=env)
outputs = set()
for cell in nb.cells:
    for item in cell.get("outputs", []):
        if item.output_type == "stream":
            assert item.name == "stdout", item.text
        data = item.get("data", {})
        if "text/html" in data:
            assert cell.id in {"factor", "manim", "theorem"}
            frame = data["text/html"]
            assert 'sandbox="allow-scripts allow-downloads"' in frame
            (folder / f"{cell.id}.html").write_text(
                "<!doctype html><style>body{margin:0}</style>" + frame, encoding="utf-8"
            )
            outputs.add(cell.id)
        if "image/svg+xml" in data:
            svg = data["image/svg+xml"]
            card = fromstring(svg)
            assert (
                card.get("data-issues") == "0"
                and float(card.attrib["data-time"]) >= 8.65
            )
            (folder / "poster.svg").write_text(svg, encoding="utf-8")
            outputs.add("poster")
assert outputs == {"factor", "manim", "theorem", "poster"}
print("Local wheel, three Jupyter players and one native SVG verified")
