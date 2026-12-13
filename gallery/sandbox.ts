// No author program runs in the gallery's browsing context. The opaque iframe
// owns a throwaway Blob worker and can terminate even a non-yielding loop.
declare const OFFLINE_WORKER: string | undefined
let bundle: Promise<string> | undefined =
  typeof OFFLINE_WORKER === "string" ? Promise.resolve(OFFLINE_WORKER) : undefined
export async function evaluate(code: string, tape: unknown) {
  const kernel = await (bundle ??= fetch(new URL("./kernel.js", document.baseURI)).then((r) => {
    if (!r.ok) {
      bundle = undefined
      throw Error("Could not load the playground. Serve the gallery over HTTP.")
    }
    return r.text()
  }))
  return new Promise<string>((resolve, reject) => {
    const frame = document.createElement("iframe")
    frame.sandbox.add("allow-scripts")
    frame.hidden = true
    const stop = () => {
      clearTimeout(timer)
      frame.remove()
      window.removeEventListener("message", receive)
    }
    const timer = setTimeout(() => {
      stop()
      reject(Error("Execution exceeded 3 seconds"))
    }, 3200)
    function receive(e: MessageEvent) {
      if (e.source !== frame.contentWindow) return
      stop()
      if (e.data.error) reject(Error(e.data.error))
      else resolve(e.data.tape)
    }
    window.addEventListener("message", receive)
    frame.srcdoc = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; worker-src blob:; script-src 'unsafe-inline' 'unsafe-eval'">
   <script>
   onmessage=({data})=>{
    const w=new Worker(URL.createObjectURL(new Blob([data.kernel],{type:'text/javascript'})))
    const done=data=>{w.terminate();parent.postMessage(data,'*')}
    w.onmessage=e=>done(e.data)
    w.onerror=e=>done({error:e.message})
    setTimeout(()=>done({error:'Execution exceeded 3 seconds'}),3000)
    w.postMessage({code:data.code,tape:data.tape})
   }
   </script>`
    frame.onload = () => frame.contentWindow!.postMessage({ kernel, code, tape }, "*")
    document.body.append(frame)
  })
}
