# Lean 4 goal cards and calc chains

## Anchors

`lean_anchor(source, start, end=None)` returns the `reason` (with the Lean text) and the `sourceSpan` for one-based inclusive line numbers. Offsets count UTF-16 code units with an exclusive end, which is how the browser indexes strings, so `ℝ`, `𝔸` and CRLF line endings land on the same characters in both:

```python
from lyranim import lean_anchor

lean = """example (a b : ℝ) : (a + b) ^ 2 ≥ 4 * a * b := by
  calc (a + b) ^ 2 = a ^ 2 + 2 * a * b + b ^ 2 := by ring
    _ = (a - b) ^ 2 + 4 * a * b := by ring
    _ ≥ 4 * a * b := by nlinarith [sq_nonneg (a - b)]"""
anchor = lean_anchor(lean, 2)
print(anchor["reason"]["lines"], anchor["sourceSpan"])
```

## Calc chains

```python
from lyranim import Scene, CalcChainBoard

steps = [
    dict(at=1.0, relation="=", tex=r"a^2+2ab+b^2", by="ring", **lean_anchor(lean, 2)),
    dict(at=2.2, relation="=", tex=r"(a-b)^2+4ab", by="ring", **lean_anchor(lean, 3)),
    dict(at=3.4, relation="≥", tex=r"4ab", by="nlinarith", bound=True, **lean_anchor(lean, 4)),
]
calc = Scene("Calc").calc_chain(r"(a+b)^2", steps, at=(80, 120), width=800, size=30)
calc.validate()
```

The relations `≤`, `≥` and `≡` are converted to `\le`, `\ge` and `\equiv`. A step with `bound=True` is drawn with emerald rules. The `at` times are absolute and must increase, and `calc_chain` moves the clock to the end of the chain.

## Goal cards

```python
states = [
    dict(at=0.0, tactic="intro", hypotheses=[r"a\;b : \mathbb{R}"], goal=r"2ab \le a^2+b^2"),
    dict(at=2.0, tactic="have h := sq_nonneg (a - b)",
         hypotheses=[r"a\;b : \mathbb{R}", dict(name="h", tex=r"0 \le (a-b)^2")], goal=r"2ab \le a^2+b^2"),
    dict(at=4.0, tactic="nlinarith [h]", goal=None, summary=r"\checkmark"),
]
card = Scene("Goal card").proof_goal_card(states, at=(160, 70), width=640, size=24)
card.validate()
```

A state's `remaining` defaults to 1, or to 0 when `goal=None`, and the builder checks that the two agree. Hypotheses that a tactic adds are drawn in emerald.

## Parity with TypeScript, and the one difference

`ProofGoalCard`, `CalcChainBoard`, `CaseSplitTree` and `lean_anchor` are line-by-line ports of `src/proof/index.ts`, and `python/tests/test_parity.py` compares their output with frozen TypeScript output. There is one difference. When a goal is rewritten, TypeScript tokenizes both goals with KaTeX to find the changed terms and stores their ids in the match effect's `highlight`. Python has no KaTeX, so it omits `highlight` unless you pass `highlight_ids`. The rewrite still animates, but the changed terms are not emphasized.

## Provenance

These builders present a proof; they do not check one. When you write tactic states by hand, say so in the text, as notebook 08 does. If you have Lean output, copy the states from it, and keep the `.lean` file next to the notebook so the anchors stay valid.
