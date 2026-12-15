import { test } from "node:test"
import assert from "node:assert/strict"
import { ProblemStatement, TheoremStage, type Statement } from "lyranim/proof"
import { renderPosterSvg, type PosterOptions } from "lyranim/player"
import { type Constructive } from "lyranim/models"
import { type LyranimTapeV1, model } from "lyranim/tape"
test("Stagecraft • typed subpath authoring", () => {
  const claim: Statement = {
    badge: "LEMMA",
    title: "Order",
    givens: ["x\\ge0"],
    goal: { tex: "x+1\\ge1" },
    qedSeal: { at: 5 },
  }
  const live: Constructive = {
    type: "inequality",
    samples: [
      [0, 0, 1],
      [1, 1, 2],
    ],
  }
  const tape: LyranimTapeV1 = {
    title: "Order",
    duration: 6,
    version: 1,
    blocks: [
      {
        id: "b",
        height: 540,
        start: 0,
        items: [
          ...TheoremStage(claim),
          model(
            { ...live, center: [320, 400], scale: 130, timing: { start: 3.5, duration: 2 } },
            { effects: [{ kind: "create", start: 3.5, duration: 0.4 }] },
          ),
        ],
      },
    ],
  }
  const options: PosterOptions = { samples: 16, theme: "obsidian-cinema" }
  const poster: string = renderPosterSvg(tape, options)
  assert.match(poster, /data-issues="0"/)
  assert.deepEqual(ProblemStatement(claim), TheoremStage(claim))
})
