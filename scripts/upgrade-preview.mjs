import { autoloadScript } from "./standalone.mjs"
const html = (text) =>
  String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
const json = (data) => JSON.stringify(data).replaceAll("<", "\\u003c")
const style = `
*{box-sizing:border-box}body{margin:0;background:#f4f3ee;color:#172631;font:16px/1.5 system-ui,sans-serif}
main,header{width:min(1420px,94%);margin:auto}
header,nav,.links,.top,.files{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.files{gap:22px;margin-top:14px}
header{padding:22px 0;border-bottom:1px solid #bbc6c4;justify-content:space-between}
strong{font:600 21px/1.2 system-ui;letter-spacing:-.7px}strong i{color:#00675d;font:italic 28px Georgia}
nav{font-size:14px}a,summary,button{color:#005f58;cursor:pointer;font:600 14px/1.35 system-ui;text-underline-offset:4px}
button{border:1px solid #bacbc5;border-radius:6px;padding:9px 14px;background:#fff}
h1{font:normal clamp(32px,4.5vw,64px)/1.12 Georgia,serif;letter-spacing:-.03em;margin:34px 0 12px;overflow-wrap:anywhere}
h2{font:600 19px/1.32 system-ui;letter-spacing:-.025em;margin:6px 0 0;overflow-wrap:anywhere}
section{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:22px;margin:30px 0 55px;align-items:start}
article{min-width:0;background:white;border:1px solid #cdd5d1;border-radius:13px;box-shadow:0 4px 10px #162e3406}
article>div,details{padding:18px 22px}.top{justify-content:space-between}
small,span{font:12px/1.4 ui-monospace,monospace;letter-spacing:.02em;color:#40545f}
span{color:#006451}.fail{color:#92261a}.links{gap:20px;margin-left:auto}
lyranim-player{display:block;border-block:1px solid #d6ded9}details{border-top:1px solid #dee5e5}pre{font:13px/1.7 ui-monospace,monospace;white-space:pre-wrap;overflow-wrap:anywhere}
p{margin:7px 0;color:#40545f;overflow-wrap:anywhere}a:focus-visible,button:focus-visible,summary:focus-visible{outline:3px solid #0b6d88;outline-offset:4px}
@media(max-width:1000px){section{grid-template-columns:100%}main,header{max-width:750px}}
@media(max-width:520px){header{padding:14px 0}article>div,details{padding:14px}h1{margin-top:22px}.links{margin:0}.top{gap:7px}nav{width:100%;justify-content:space-between}}
`
const messages = (issues) =>
  issues.map((d) => '<p class="fail">Line ' + d.line + " · " + html(d.message) + "</p>").join("")
function figure({ entry: e, tape, tex, original }, i) {
  const { id, kind, title, lines, diagnostics } = e
  const good = e.status === "passed"
  return (
    '<article id="' +
    id +
    '"><div><div class="top"><small>' +
    String(i + 1).padStart(2, 0) +
    " / " +
    html(kind) +
    " · L" +
    lines.start +
    "–" +
    lines.end +
    "</small>" +
    (good
      ? "<span>✓ " + e.audit.checks + " checks</span>"
      : '<span class="fail">Review required</span>') +
    "</div><h2>" +
    html(title) +
    "</h2>" +
    messages(diagnostics) +
    "</div>" +
    (tape
      ? '<lyranim-player theme="warm-monograph" time="' +
        tape.duration +
        '"><script type="application/json">' +
        json(tape) +
        "</script></lyranim-player>"
      : "") +
    "<details><summary>Original source</summary><pre>" +
    html(original) +
    "</pre></details>" +
    (tape
      ? '<div class="links"><a download="' +
        id +
        '.json" href="data:application/json;charset=utf-8,' +
        encodeURIComponent(JSON.stringify(tape, null, 2)) +
        '">↓ JSON tape</a>' +
        (tex
          ? '<a download="' +
            id +
            '.tex" href="data:text/plain;charset=utf-8,' +
            encodeURIComponent(tex) +
            '">↓ TikZ figure</a>'
          : "") +
        "</div>"
      : "") +
    "</article>"
  )
}
export function manuscriptPreview({ file, diagnostics, summary }, rows, book, report) {
  return (
    '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    "<title>" +
    html(file) +
    " · Lyranim</title><style>" +
    style +
    '</style><body><header><strong><i>ℒ</i> Lyranim</strong><nav>Manuscript preview <button type="button" id="theme">Dark figures</button></nav></header>' +
    "<main><h1>" +
    html(file) +
    "</h1><p>" +
    summary.passed +
    " of " +
    summary.figures +
    " figures passed · " +
    summary.checks +
    " sampled frames across two themes</p>" +
    '<div class="files">' +
    (summary.passed
      ? '<a download="manifest.tex" href="data:text/plain;charset=utf-8,' +
        encodeURIComponent(book) +
        '">↓ All figures (.tex)</a>'
      : "") +
    '<a download="manifest.json" href="data:application/json;charset=utf-8,' +
    encodeURIComponent(report) +
    '">↓ Audit report (.json)</a></div>' +
    messages(diagnostics) +
    "<section>" +
    rows.map(figure).join("") +
    "</section></main><script>" +
    autoloadScript().replace(/<\/script/gi, "<\\/script") +
    '\nlet dark=false;document.getElementById("theme").onclick=function(){dark=!dark;for(const el of document.querySelectorAll("lyranim-player"))el.setAttribute("theme",dark?"obsidian-cinema":"warm-monograph");this.textContent=dark?"Light figures":"Dark figures"}</script></body></html>'
  )
}
