"""Python output against frozen results of the TypeScript sources (src/).

``fixtures/ts_parity.json`` was produced by running ``src/`` through Node; see
``tools/ts_parity.py``. These tests need no Node: they pin the agreement.
"""

import json
from unittest import TestCase

from lyranim import CalcChainBoard, CaseSplitTree, ProofGoalCard, lean_anchor, parse_webvtt
from lyranim import science
from lyranim.validate import first_error, is_valid_tape

from .helpers import FIXTURES, apply_patch, assert_close, drop_none

DATA = json.loads((FIXTURES / "ts_parity.json").read_text(encoding="utf-8"))
ANSWERS = {i: (q, a) for i, (q, a) in enumerate(zip(DATA["queries"], DATA["answers"]))}


def answer(op, nth=0):
    hits = [(q, a) for q, a in ANSWERS.values() if q["op"] == op]
    q, a = hits[nth]
    assert a["ok"], a
    return q, a["value"]


class ProofParity(TestCase):
    def test_goal_card_default(self):
        q, ts = answer("goal")
        assert_close(self, drop_none(ProofGoalCard(q["states"])), drop_none(ts))

    def test_goal_card_options(self):
        q, ts = answer("goal", 1)
        o = q["options"]
        py = ProofGoalCard(q["states"], at=o["at"], size=o["size"], solved_text=o["solvedText"])
        assert_close(self, drop_none(py), drop_none(ts))

    def test_calc_chain(self):
        q, ts = answer("calc")
        assert_close(self, drop_none(CalcChainBoard(q["initial"], q["steps"])), drop_none(ts))

    def test_case_tree_cubic_edges(self):
        q, ts = answer("cases")
        py = CaseSplitTree(q["root"])
        assert_close(self, drop_none(py), drop_none(ts))
        self.assertTrue(any("cubics" in p for p in py))

    def test_lean_anchor_crlf(self):
        q, ts = answer("lean")
        self.assertEqual(lean_anchor(q["source"], q["start"], q["end"]), ts)

    def test_lean_anchor_utf16_offsets(self):
        q, ts = answer("lean", 1)
        self.assertEqual(lean_anchor(q["source"], q["start"], q["end"]), ts)


class NumericParity(TestCase):
    def test_lorenz_rk45_steps_and_states(self):
        q, ts = answer("lorenz")
        r = science.rk45(science.lorenz, q["initial"], q["span"])
        self.assertEqual((r.accepted, r.rejected), (ts["accepted"], ts["rejected"]))
        assert_close(self, r.states[-1], ts["last"], rel=1e-9, abs_tol=1e-9)
        assert_close(self, r.at(q["span"] / 2), ts["mid"], rel=1e-9, abs_tol=1e-9)

    def test_webvtt_reader(self):
        q, ts = answer("vtt")
        assert_close(self, parse_webvtt(q["source"]), ts)


class ValidatorParity(TestCase):
    def test_base_tape_valid(self):
        self.assertIsNone(first_error(DATA["base"]))

    def test_corpus_has_both_verdicts(self):
        verdicts = {c["valid"] for c in DATA["corpus"]}
        self.assertEqual(verdicts, {True, False})

    def test_every_verdict_matches_typescript(self):
        mismatches = []
        for i, case in enumerate(DATA["corpus"]):
            tape = apply_patch(DATA["base"], case["patch"])
            if is_valid_tape(tape) != case["valid"]:
                mismatches.append((i, case["patch"], first_error(tape)))
        self.assertEqual(mismatches, [])
