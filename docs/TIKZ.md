# TikZ to motion

```sh
npm run compile
node scripts/lyranim.mjs from-tikz examples/projection.tex -o /tmp/projection.json
node scripts/lyranim.mjs audit /tmp/projection.json --both-themes
```

`fromTikz(source, { duration: 5 })` returns a seekable tape. By default numeric base coordinates get draggable handles and dependent geometry recomputes in the original view. Set `draggable: false` (`--static`) to bake geometry without handles. Set `animate: false` (`--still`) to suppress the staggered ink sequence. A line like `% @slider x 0 3 0.1 1` supplies a live scalar. The portable v6 parser remains a separate API with its own pixel and time conventions.

`compileTikz(source)` returns the primitive items, origin, scale and named coordinates. Coordinates in a picture are in mathematical units, y up. The origin and item geometry are screen pixels, y down. Override `origin` and `scale` to fix the mapping. A unitless distance means a centimetre in the input coordinate system. The fitted illustration uses semantic colours and screen weights. Source ranges are zero-based UTF-16 offsets with an exclusive end.

The bounded reader covers these constructs.

- [TikZ coordinates and calc](https://tikz.dev/tikz-coordinates) including polar, relative `+` and `++`, orthogonal elbows, vector sums, distance, rotation and perpendicular projection. Angles in TikZ are degrees. PGF expressions support parentheses, arithmetic, powers, trigonometry, radicals, logarithms and exponentials. A postfix `r` converts radians to degrees.
- Picture and scope transformations, local named styles, multi-variable `\foreach` lists and numeric ranges, names and intersections, polygonal paths, cubic controls, bends, circles, ellipses, rectangles, arcs and TeX nodes. Line segments and circles intersect analytically. Curved paths use their tessellated segments. Brace, zigzag, snake and coil decorations follow arc length.
- [Commutative diagrams](https://tikz.dev/tikz-cd/getting-started) in [chase.tex](../examples/chase.tex) use direction strings or explicit cell indices, quoted labels, dashed, bent or S-shaped connecting arrows. `snake` is a shortcut for the connecting map. The player measures node boxes to dock the arrows. Standard stealth, latex, mapsto, hook and two-head tips are supported.
- A single scientific axis in [bell.tex](../examples/bell.tex) accepts `\addplot` expressions and coordinate lists with marks. Specify axis limits for poles and extrema. Expression curves use adaptive subdivision in screen coordinates. When omitted, limits are estimated from data and a coarse scan.

This is a data compiler for one picture, grid or axis per input. Arbitrary TeX commands, external tables, general macro expansion and library loading are outside the grammar. It rejects unknown drawing commands. Some options such as legend layout and low-level TeX hooks have no screen equivalent. Review the imported result when porting package-specific styles. Use the [projection example](../examples/projection.tex) to test a live construction.
