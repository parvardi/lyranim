type Request = { id: number; resolve: (r: string) => void; reject: (e: unknown) => void }
let frame: HTMLIFrameElement | undefined
let ready: Promise<void> | undefined
let kernel: Promise<string> | undefined
let request: Request | undefined
let sequence = 0

// Cache the bundled compiler when the tab opens. Fetching this asset never
// starts the sandbox or passes it a draft. Only Run can do that.
function loadCompiler() {
  return (kernel ??= fetch("./kernel.js")
    .then((r) => {
      if (!r.ok) throw Error("Unable to load the TypeScript worker")
      return r.text()
    })
    .catch((error) => {
      kernel = undefined
      throw error
    }))
}
export function preloadCompiler() {
  void loadCompiler().catch(() => {
    /* Run retries and reports the error in the editor. */
  })
}

export function stopWorker() {
  ++sequence
  request?.reject(Error("Canceled"))
  request = undefined
  frame?.remove()
  frame = ready = undefined
}
window.addEventListener("message", ({ source, data }) => {
  if (!frame || source !== frame.contentWindow || !request || data?.id !== request.id) return
  if (data.error) request.reject(Error(String(data.error)))
  else if (typeof data.tape === "string") request.resolve(data.tape)
  else request.reject(Error("The worker returned invalid data"))
  request = undefined
  if (data.fatal) stopWorker()
})
export async function runTypeScript(code: string): Promise<string> {
  const id = ++sequence
  if (!frame) {
    frame = document.createElement("iframe")
    frame.sandbox.add("allow-scripts")
    frame.hidden = true
    frame.title = "Isolated code preview"
    ready = new Promise((resolve) => (frame!.onload = () => resolve()))
    frame.src = "./sandbox.html"
    document.body.append(frame)
  }
  const [body] = await Promise.all([loadCompiler(), ready])
  if (id !== sequence || !frame) throw Error("Canceled")
  const init = !frame.dataset.active
  frame.dataset.active = "1"
  request?.reject(Error("Superseded"))
  return new Promise((resolve, reject) => {
    request = { id, resolve, reject }
    frame!.contentWindow!.postMessage({ id, code, kernel: init ? body : undefined }, "*")
  })
}
