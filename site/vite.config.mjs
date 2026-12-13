import { defineConfig } from "vite"
import { resolve } from "node:path"

export default defineConfig({
  base: "./",
  build: {
    target: "es2022",
    rollupOptions: {
      input: { index: resolve("site/index.html"), embed: resolve("site/embed.html") },
      output: { manualChunks: { katex: ["katex"] } },
    },
  },
})
