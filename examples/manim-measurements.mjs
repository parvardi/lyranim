// Pass the Lyranim namespace as L. Times are in seconds.
export default function measurements(L) {
  const scene = new L.MovingCameraScene("A signed mean")
  const chart = L.BarChart([-2, 1, 4], {
    at: [235, 245],
    width: 315,
    height: 230,
    names: ["A", "B", "C"],
  })
  const brace = L.BraceBetweenPoints([77, 410], [393, 410], { color: "amber" })
  const code = L.Code("samples = [-2, 1, 4]\ns = sum(samples)\nmean = s / len(samples)", {
    at: [501, 185],
    size: 24,
    focus: [1, 2, 3].map((line) => ({ line, start: 1.3 * (line - 1), duration: 1.2 })),
  })
  return scene
    .add(chart, brace, code, L.tex("n=3", [235, 469], { size: 24, color: "amber" }))
    .play(L.Write(L.tex("\\overline{x}=\\frac{-2+1+4}{3}=1", [678, 387], { color: "emerald" })))
    .wait(1)
    .toTape()
}
