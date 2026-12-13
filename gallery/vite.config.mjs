import { defineConfig } from "vite"

// The gallery is distributed as a ZIP. Keep the assets relative to index.html,
// and keep the renderer cacheable across changes to the studies.
export default defineConfig({
  base: "./",
  define: { OFFLINE_WORKER: "undefined" },
  build: {
    rollupOptions: {
      output: { manualChunks: { katex: ["katex"] } },
    },
  },
})
