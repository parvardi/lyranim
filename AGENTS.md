# Working on Lyranim

Read [SKILL.md](SKILL.md) before authoring a lesson. Follow [CONTRIBUTING.md](CONTRIBUTING.md) for engine changes.

- Keep the ESM package independent of the gallery and adjacent repositories. Run `npm run compile` before using the CLI from source.
- All logical coordinates are CSS pixels. Width is 960. The cinema aperture is 960 × 540. Classroom never changes logical scale. Preserve block-local ink and explicit user detachment.
- Use seconds for v1 timing and radians for arc/camera angles. Convert legacy milliseconds only at adapter boundaries. Keep source links, line anchors, macros, continuity, audio metadata and block IDs.
- Maintain a declarative data boundary. No imported Python execution. No dynamic evaluation of tapes. Use the sandboxed playground only for user-initiated code previews.
- Treat KaTeX trust, DOM selection and copy behaviour as part of the public API. Test duplicate terms, reverse seeking and changed path counts.
- Preserve mathematical provenance. Separate measured data from models, and illustrations from proof verification. Document tolerances and limits. Never pass a gate by dropping a scene, ignoring a collision, editing telemetry or skipping a test.
- Do not modify `../lyran-ai` or its hosting configuration. The optional integration test reads it in place. Do not commit its contents.
- Run `npm test`, `npm run build` and `npm run audit -- --both-themes`. For rendering changes also run `npm run render:gallery` and inspect sheets. Record exactly which checks ran.

