"""Regenerate ``python/tests/fixtures/ts_parity.json`` from the TypeScript sources.

    python3 python/tools/ts_parity.py

Needs Node 22+ and esbuild (``npm ci`` at the repository root). The script
bundles the relevant ``src/`` modules into a temporary directory, asks them
for proof layouts, Lean anchors, a WebVTT parse, a Lorenz RK45 solve and
``parseTape`` verdicts on a corpus of valid and mutated tapes, and stores the
answers. The test suite compares Python against this frozen file, so CI needs
no Node. Regenerate it when the TypeScript builders change.
"""

from __future__ import annotations

import copy
import json
import random
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "python"))

from lyranim import ProofGoalCard, Scene, lean_anchor, models  # noqa: E402

ENTRY = """
export { parseTape } from "{src}/tape.ts"
export { parseWebVTT } from "{src}/player/narration.ts"
export { ProofGoalCard, CalcChainBoard, CaseSplitTree, leanAnchor } from "{src}/proof/index.ts"
export { rk45Trajectory, lorenz } from "{src}/science/ode.ts"
"""
RUNNER = """
import * as o from "./oracle.mjs"
import { readFileSync } from "node:fs"
const out = []
for (const line of readFileSync(0, "utf8").split("\\n").filter(Boolean)) {
  const q = JSON.parse(line)
  try {
    if (q.op === "parse") { o.parseTape(q.tape); out.push({ ok: true }) }
    else if (q.op === "vtt") out.push({ ok: true, value: o.parseWebVTT(q.source) })
    else if (q.op === "goal") out.push({ ok: true, value: o.ProofGoalCard(q.states, q.options) })
    else if (q.op === "calc") out.push({ ok: true, value: o.CalcChainBoard(q.initial, q.steps, q.options) })
    else if (q.op === "cases") out.push({ ok: true, value: o.CaseSplitTree(q.root, q.options) })
    else if (q.op === "lean") out.push({ ok: true, value: o.leanAnchor(q.source, q.start, q.end) })
    else if (q.op === "lorenz") {
      const r = o.rk45Trajectory(o.lorenz, q.initial, q.span)
      out.push({ ok: true, value: { accepted: r.accepted, rejected: r.rejected, last: r.states.at(-1), mid: r.at(q.span / 2) } })
    }
  } catch (e) { out.push({ ok: false, error: String(e.message) }) }
}
console.log(JSON.stringify(out))
"""


def oracle(workdir: Path, queries):
    lines = "\n".join(json.dumps(q, ensure_ascii=False) for q in queries)
    done = subprocess.run(["node", str(workdir / "run.mjs")], input=lines, capture_output=True, text=True, check=True, cwd=workdir)
    return json.loads(done.stdout)


def mutate(base, rng):
    t = copy.deepcopy(base)
    items = t["blocks"][0]["items"]
    it = items[rng.randrange(len(items))]
    effect = {"kind": "create", "start": 0, "duration": 1}
    choice = rng.randrange(12)
    if choice == 0:
        it["color"] = "magenta"
    elif choice == 1:
        it.setdefault("effects", [dict(effect)])[0]["duration"] = -1
    elif choice == 2:
        it.setdefault("effects", [dict(effect)])[0]["kind"] = "spin"
    elif choice == 3:
        it["opacity"] = 1.5
    elif choice == 4 and it["kind"] == "model":
        it["model"]["scale"] = 0
    elif choice == 5 and it["kind"] == "path":
        it["points"] = [[0, 0], [1]]
    elif choice == 6 and it["kind"] in ("tex", "text"):
        it["align"] = "middle"
    elif choice == 7:
        t["timeline"] = [{"id": "a", "time": 1}, {"id": "a", "time": 2}]
    elif choice == 8:
        t["sliders"][0]["value"] = 99
    elif choice == 9 and it["kind"] == "model" and it["model"]["type"] == "honeycomb":
        it["model"]["p"] = it["model"]["q"] = 4
    elif choice == 10:
        it.setdefault("effects", [dict(effect)])[0]["ease"] = "boing"
    elif choice == 11:
        it["effects"] = [{"kind": "move", "start": 0, "duration": 1, "to": [0, 0], "pathArc": 7}]
    return t


def diff(a, b, path=""):
    if type(a) is not type(b) or not isinstance(a, (dict, list)) or (isinstance(a, list) and len(a) != len(b)):
        return [] if a == b else [[path, b]]
    keys = set(a) | set(b) if isinstance(a, dict) else range(len(a))
    out = []
    for k in sorted(keys, key=str):
        if isinstance(a, dict) and (k not in a or k not in b):
            out.append([f"{path}/{k}", b.get(k, "__delete__")])
        else:
            out += diff(a[k], b[k], f"{path}/{k}")
    return out


def main():
    esbuild = shutil.which("esbuild") or str(ROOT / "node_modules" / ".bin" / "esbuild")
    lean = "theorem t (n : ℕ) : n + 0 = n := by\r\n  intro\r\n  simp\n"
    states = [
        dict(at=0, tactic="intro n", hypotheses=["n : \\mathbb N"], goal="n+0=n", **lean_anchor(lean, 2)),
        dict(at=1.5, tactic="rw [add_zero]", hypotheses=["n : \\mathbb N", {"name": "h", "tex": "n=n"}], goal="n=n"),
        dict(at=2, tactic="rfl", goal=None, summary="\\checkmark"),
    ]
    steps = [
        dict(at=1, relation="=", tex="a^2+2ab+b^2", by="ring"),
        dict(at=2, relation="≥", tex="4ab", bound=True, reason={"title": "AM-GM"}),
        dict(at=3, relation="\\le", tex="5ab"),
    ]
    root = dict(tex="n\\in\\mathbb Z", children=[dict(tex="n=2k", closed=True), dict(tex="n=2k+1", children=[dict(tex="k=0"), dict(tex="k>0", closed=True, at=5)])])
    vtt = "WEBVTT\n\n@cue(start)\n00:00.000 --> 00:01.500\nFind <00:00.450>the <00:00.800>factor\n\nNOTE skipped\n\nx\n00:01.800 --> 00:03.500\n@cue(expand) Expand both &lt;products&gt;\n"
    queries = [
        dict(op="goal", states=states, options={}),
        dict(op="goal", states=states, options={"at": [300, 60], "size": 18, "solvedText": "QED"}),
        dict(op="calc", initial="(a+b)^2", steps=steps, options={}),
        dict(op="cases", root=root, options={}),
        dict(op="lean", source=lean, start=1, end=2),
        dict(op="lean", source="α𝔸\nβ\nγ", start=2, end=3),
        dict(op="vtt", source=vtt),
        dict(op="lorenz", initial=[1, 1, 1], span=10),
    ]
    base = (
        Scene("Corpus", theme="warm-monograph").tex("x^2", name="a").match("a", "y^2", unmatched="scale")
        .slider("k", 0, 2, value=1).model(models.ode("vanDerPol", [1, 0], 10, handle="z"), slider="k", range=(0, 2))
        .model(models.honeycomb(7, 3, layers=1)).model(models.sphere([[1, 0, 0], [0, 1, 0], [0, 0, 1]], "polar"))
        .model(models.linear([[1, 1], [0, 1]])).dot((10, 10), name="p", draggable=True).circle((100, 100), 20, steps=8)
        .add(ProofGoalCard(states[:2]))
    ).to_dict()
    rng = random.Random(11)
    corpus = [base] + [mutate(base, rng) for _ in range(160)]
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp)
        (work / "entry.ts").write_text(ENTRY.replace("{src}", (ROOT / "src").as_posix()))
        (work / "run.mjs").write_text(RUNNER)
        subprocess.run([esbuild, str(work / "entry.ts"), "--bundle", "--platform=node", "--format=esm", f"--outfile={work / 'oracle.mjs'}", "--log-level=warning"], check=True)
        answers = oracle(work, queries)
        verdicts = oracle(work, [dict(op="parse", tape=c) for c in corpus])
    out = ROOT / "python" / "tests" / "fixtures" / "ts_parity.json"
    payload = {
        "queries": queries,
        "answers": answers,
        "base": base,
        "corpus": [{"patch": diff(base, c), "valid": v["ok"]} for c, v in zip(corpus, verdicts)],
    }
    out.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{out.relative_to(ROOT)}: {len(corpus)} tapes ({sum(v['ok'] for v in verdicts)} valid), {len(answers)} answers")


if __name__ == "__main__":
    main()
