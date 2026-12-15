// Pass the Lyranim namespace as L. In the gallery, run this in the sandbox.
export default function theoremLesson(L) {
  const { TheoremStage, CalcChainBoard, leanAnchor } = L
  const source = `example (a b : ℝ) : (a + b) ^ 2 ≥ 4 * a * b := by
  calc (a + b) ^ 2 = a ^ 2 + 2 * a * b + b ^ 2 := by ring
    _ = (a - b) ^ 2 + 4 * a * b := by ring
    _ ≥ 4 * a * b := by nlinarith [sq_nonneg (a - b)]`
  const claim = TheoremStage({
    badge: "INEQUALITY  /  01",
    title: "A square gives the bound",
    givens: ["a,b\\in\\mathbb{R}"],
    goal: "(a+b)^2\\ge 4ab",
    qedSeal: { at: 8.65 },
    ...leanAnchor(source, 1),
  })
  const proof = CalcChainBoard(
    "(a+b)^2",
    [
      { at: 4.6, relation: "=", tex: "a^2+2ab+b^2", by: "ring", ...leanAnchor(source, 2) },
      { at: 6.1, relation: "=", tex: "(a-b)^2+4ab", by: "ring", ...leanAnchor(source, 3) },
      {
        at: 7.6,
        relation: "≥",
        tex: "4ab",
        by: "nlinarith [sq_nonneg (a - b)]",
        bound: true,
        ...leanAnchor(source, 4),
      },
    ],
    { start: 3.4, at: [100, 159], width: 760, size: 30, lineHeight: 88 },
  )
  return {
    version: 1,
    title: "A square gives the bound",
    source,
    duration: 10,
    metadata: {
      provenance: "Illustration of the supplied calculation. Lean verification is separate.",
    },
    blocks: [{ id: "main", start: 0, height: 540, items: [...claim, ...proof] }],
  }
}
