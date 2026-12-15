#!/usr/bin/env node
import mod from "node:module"
import { load } from "../dist/cli.js"

const hooks = mod.registerHooks?.({ load })
if (!hooks) mod.register("../dist/cli.js", import.meta.url)
try {
  await import("../dist/commands.bin")
} finally {
  hooks?.deregister()
}
