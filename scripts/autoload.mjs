// The one-file notebook renderer runs in an opaque, fixed-height srcdoc.
// Reserve room for the actual toolbar (including wrapped rows and sliders)
// and give the 16:9 aperture the remaining space. The logical board stays
// 960 × 540. Ordinary articles can contain multiple players and scroll.
const loader = document.currentScript
function start() {
  Lyranim.autoload()
  if (location.href !== "about:srcdoc" || !loader || loader.parentElement !== document.body) return
  const output = loader.previousElementSibling
  if (
    document.body.childElementCount !== 2 ||
    !output?.matches("lyranim-player[mode][time]") ||
    !output.querySelector(':scope > script[type="application/json"]:only-child') ||
    !output.shadowRoot
  )
    return
  const style = document.createElement("style")
  style.textContent = `
    .ly-player {
      display: grid;
      height: 100vh;
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: minmax(48px, 1fr);
    }
    .ly-player .ly-viewport { height: 100%; min-width: 0; min-height: 0; }
    .ly-cinema .ly-viewport {
      width: auto;
      max-width: 100%;
      max-height: 56.25vw;
      place-self: center;
    }`
  output.shadowRoot.append(style)
}
if (document.readyState === "loading")
  document.addEventListener("DOMContentLoaded", start, { once: true })
else start()
