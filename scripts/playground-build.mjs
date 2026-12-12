import { build } from "esbuild"
await build({
  entryPoints: ["gallery/kernel.ts"],
  outfile: "gallery/public/kernel.js",
  platform: "browser",
  bundle: true,
  format: "iife",
  minify: true,
  define: { "process.env.NODE_ENV": '"production"' },
})
