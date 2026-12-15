# From a proof trace to a tape

Proof primitives return arrays of v1 primitives. Spread them into a block. Times are seconds in the tape clock, and positions are CSS pixels. Supply the sequence of states yourself or extract them in your proof assistant. Lyranim displays the supplied mathematics. It does not run Lean or certify any inference.

```ts
import { CalcChainBoard, ProofGoalCard, leanAnchor, type LyranimTapeV1 } from "lyranim"

const source = [
  "example (a b : ℝ) : 2 * a * b ≤ a ^ 2 + b ^ 2 := by",
  "  have h := sq_nonneg (a - b)",
  "  nlinarith",
].join("\n")
const variables = "a,b : \\mathbb{R}"
const goal = "2ab \\le a^2+b^2"
const items = [
  ...ProofGoalCard([
    { at: 0, goal, hypotheses: [variables], tactic: "intro", ...leanAnchor(source,1) },
    { at: 1, goal, hypotheses: [variables, "h : 0 \\le (a-b)^2"], tactic: "have h", ...leanAnchor(source,2) },
    { at: 3, goal: null, summary: "a=b \\iff (a-b)^2=0", tactic: "nlinarith", ...leanAnchor(source,3) },
  ], { at:[530,122], width:375 }),
  ...CalcChainBoard("a^2+b^2", [
    { at: 0.5, relation:"=", tex:"(a-b)^2+2ab", by:"Expand", reason:{title:"Identity", tex:"(a-b)^2=a^2-2ab+b^2"} },
    { at: 1.5, relation:"≥", tex:"2ab", by:"Square", bound:true, ...leanAnchor(source,2) },
  ], { at:[40,150], width:410, lineHeight:72 }),
]
const lesson: LyranimTapeV1 = {
  version: 1, title: "A nonnegative square", duration: 4,
  blocks: [{id:"square",height:540,start:0,items,lines:{start:1,end:3}}],
  metadata: {lean:{source}},
}
```

The example illustrates a handwritten trace. Supply a statement with `goal: null` after discharge and an optional final formula in `summary`. For multiple open subgoals set `remaining` and supply the currently focused goal. The card reserves the tallest context. Green marks identify newly introduced hypotheses. Goal transitions match mathematical tokens and highlight inserted or duplicated terms. Set `highlight` to a list of destination token keys for a specific rewrite. The copy action retains the formula without the highlight markup.

Calculation steps use fixed relation and expression columns with optional bounding bars. Attach a `reason` to a text or math primitive to make it focusable. A click, Enter or Space pauses playback and opens the explanation. Escape closes it. `reason` accepts a title, plain body, selectable KaTeX in `tex`, Lean text, and an inclusive line range. The range can also address `metadata.lean.source`. `leanAnchor` produces a reason and a source span in UTF-16 offsets with exclusive end. Its line numbers start at one, and it preserves the offsets of CRLF source. Inline Lean and source metadata travel with the tape, so distribute only material you intend to share.

## Branching and scope

```ts
import { InductionTree, QuantifierScope } from "lyranim"

const branches = InductionTree({
  theorem:{tex:"\\forall n, P(n)"},
  base:{tex:"P(0)",closed:true},
  step:{tex:"P(n)\\Rightarrow P(n+1)"},
  hypothesis:{tex:"P(n)"},
}, {at:[38,84],width:837,size:26,lineHeight:111})
const scope = QuantifierScope([
  {kind:"forall",variable:"x",domain:"X"},
  {kind:"exists",variable:"y",domain:"Y"},
  {kind:"unique",variable:"z"},
], "f(x,y)=z", {at:[65,400],width:834,size:25})
```

`CaseSplitTree({tex, children}, options)` allocates width by leaf count and docks connectors to measured label boxes. Give each tree an independent id when placing more than one at the same origin. An induction tree specializes this layout for the two obligations. The author controls the order of reveals and the closed status. Quantifier bars nest from left to right. Reserve room with `bodyWidth` for wide conclusions. Set line heights to fit the tallest fraction or matrix, then audit the whole lesson in both themes.

## Put the statement first

`TheoremStage` and `ProblemStatement` are two names for one builder. Use a single block so that the goal keeps its selection, Lean reason and source range as it travels. The [gallery example](../examples/theorem-stage.mjs) and [notebook 09](../examples/notebooks/09-lean-calc-chain.ipynb) show the same argument.

```ts
import { TheoremStage, CalcChainBoard } from "lyranim/proof"
import { renderPosterSvg, type LyranimTapeV1 } from "lyranim"

const items = TheoremStage({
  badge: "INEQUALITY  /  01", title: "A square gives the bound",
  givens: ["a,b\\in\\mathbb{R}"], goal: "(a+b)^2\\ge 4ab",
  pinAt: 2.25, duration: 1, qedSeal: { at: 7.4 },
})
items.push(...CalcChainBoard("(a+b)^2", [
  { at: 4.5, relation: "=", tex: "(a-b)^2+4ab", by: "Expand both squares" },
  { at: 6, relation: "≥", tex: "4ab", by: "A real square is nonnegative", bound: true },
], { start: 3.4, at: [90, 165], width: 780, size: 32, lineHeight: 100 }))
const tape: LyranimTapeV1 = { version: 1, title: "A square gives the bound", duration: 9,
  blocks: [{ id: "square", start: 0, height: 540, items }] }
const poster = renderPosterSvg(tape, { theme: "warm-monograph" })
```

1. **Statement.** A line is a TeX string or `{ tex }`. Use `{ text }` for prose. Provide at least one given. Givens, optional definitions and an optional hypothesis share four rows. Keep each expression on one line and audit its measured width. Badge and title allow 24 and 36 characters. Prose allows 50 characters, or 35 in the goal.
2. **Transition.** Defaults above are in absolute seconds. The setup fades over 30% of the flight. The badge, title, rule and goal translate and scale over the remaining 70% with smooth easing. Their first and last positions determine the transform at every seek. A `move` effect can supply a positive `scale` on text and TeX.
3. **Argument.** Start geometry or calculations after `pinAt + duration` and reserve the first 96 logical pixels. The header follows the cinema aperture through camera focus within the block. Classroom keeps the original page coordinates and scroll behaviour. `fixedInFrame` applies to labels and straight rules.
4. **Conclusion.** The optional `qedSeal` has an absolute `at` time and a label of up to seven characters. Allow half a second for the entrance. A seal records an authored conclusion. Lean verification is separate.
