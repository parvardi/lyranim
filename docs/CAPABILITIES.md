# Capability manifest

`lyranim/capabilities` describes what this engine build can do. Hosts such as Lyran.AI read it to decide which primitives, widgets, TikZ features and tools to offer, without importing the runtime.

```ts
import { LYRANIM_CAPABILITIES, capabilityExports } from "lyranim/capabilities"

const caps = LYRANIM_CAPABILITIES
if (caps.schemaVersion !== 1) throw Error("Unsupported Lyranim manifest")
const tikz = caps.tikzSupport.libraries.includes("calc")
const tools = caps.mcpToolSchemas.map((tool) => tool.name)
const geometry: string[] = capabilityExports()["lyranim/geometry"] ?? []
console.log(caps.engineVersion, tikz, tools, geometry.length)
```

The same object is available as plain JSON at `lyranim/capabilities.json` (`dist/capabilities.json`). The module has no imports and no runtime dependency.

## Fields

| Field | Meaning |
| --- | --- |
| `schemaVersion` | `1`. A breaking change to the manifest shape increments it. |
| `engineVersion` | The package version that produced the manifest. |
| `permalinkCodecVersion`, `permalinkCodec` | `#scene=` fragments are deflate-compressed UTF-8 JSON in base64url, at most 8 MiB inflated. |
| `primitives` | Tape item kinds, effects, authoring, player, element, TeX, layout, graphing, complex and discrete entries. |
| `proofWidgets`, `scienceWidgets`, `geometryModes` | Entries for the proof boards, science models and geometry families, including olympiad constructions. |
| `tikzSupport` | Import entries plus the commands, path operations, libraries, macros, directives and manuscript environments accepted by `fromTikz` and `upgrade-tex`. |
| `narrationFeatures` | `cue`, `% @cue(id)` and the narration helpers. |
| `utilities` | Vector math, easing and this manifest. |
| `linterRules` | The gates applied by `lyranim audit` and `upgrade-tex`. |
| `studioTemplates` | The Studio starter and the 36 showcase studies. |
| `mcpToolSchemas` | JSON Schema input fragments for tools that wrap `fromTikz`, `toTikzTex`, `extractFigures`, `encodeScene`, `decodeScene` and `parseTape`. |

Each entry has an `id`, its import `module`, the runtime `exports` that implement it, a `summary` and, where relevant, a `tape` link to an item kind, effect kind or model type.

## Completeness

`tests/capabilities.test.mjs` imports every public subpath and fails when:

- an export has no entry, or an entry names an export that does not exist,
- a tape item kind, effect kind or model type in the source has no linked entry,
- a constructor appears only under `utilities`,
- a linter rule, Studio template or permalink field disagrees with the audit, showcase or codec,
- a claimed TikZ command, operation, library or environment does not compile.

Add the entry in `src/capabilities/index.ts` in the same change as the export.
