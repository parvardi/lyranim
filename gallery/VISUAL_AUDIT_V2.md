# Lyranim 2 visual review

## Method

I rendered all 36 studies in headless Chromium at 1920 × 1080, with 960 × 540 logical pixels. Each pass covers both Obsidian Cinema and Warm Monograph. Six columns show 10%, 30%, 50%, 70%, 90% and 100% of the ten-second timeline. Each pair of rows shows the same study on dark and light paper. The renderer also keeps the earlier 15%, 45% and 75% checkpoints in both themes. This gives 648 full-resolution captures per pass.

Run `LYRANIM_PASS=review npm run render:gallery`. Look in `gallery/renders/reviews/review` for the twelve paired PNG sheets and the original four-column series. Open `gallery/renders/NN/motion.png` for one pair and the theme folders beneath it for masters. Each report includes per-frame checks and hashes. The masters and working passes remain local so the package and repository stay small.

The frame audit tests distinct label boxes against each other, the viewport and stroke envelopes. It also checks broken KaTeX and text contrast against the resolved background. It does not know whether an angle is labelled correctly, how a moving symbol crosses another inside one equation or whether a glow is distracting. Those require separate checks. Curves that intersect by construction, a dot marking a point on a line and the progressive reveal of ink are deliberate.

## Pass 1 · Geometry and visual hierarchy

I reviewed the twelve paired strips, from 01–03 through 34–36. The original 01–03 panel made the intensity of the gold bell curve particularly clear. The numerical gate reported no collisions, clipping, broken math or low-contrast text. Inspection still found the following issues.

- Studies 01–12 and 25–32 often showed an incomplete right-hand expression at 10%. In 03 and 04 this left a misleading partial denominator or polynomial. The bell in 02 had a much brighter halo than the rectangles beneath it. The labels in 05 increased clockwise even though the rose was plotted with a mathematical vertical axis. Several clipped grid lines in 08 and 09 ended with no visible plot boundary.
- In 13 the centre labels changed sides as the nine points appeared. In 14 the mark for the original circle moved relative to its anchor. The circles, arcs and right angles in 15–17 were easy to follow. In 18–20 I wanted a closer check on arrows, pulses and the highlighted triangle. In 21–23 the saddle and lattice read clearly but the winding line on the torus receded into the mesh.
- In 24 the second copy of x crowded the bracket on its way out. In 25 the point described as white was black on paper and ended close to the limb. In 26 the finite patch left an empty sector on the far side of the disk. The drawn π was recognizable in 27 but the smallest arms gathered very close to the nib.
- In 28 the denominator crossed b around 30% and the moving b passed close to d at 70%. In 29–30 the connecting map and projected ray needed a larger inspection. The Lorenz trace in 31 made a dense knot on the left. Study 32 needed a key for the atom colors. The attention routes in 33 were clear, though their end points needed examination. In 34 the inequality and summary were small. In 35 the two fields needed an explicit distinction between positive and negative values. In 36 a straight closing edge appeared on the partially filled contour.

During the parallel classroom comparison a previously revealed caption in 34 came before an earlier proof step in DOM order. I changed the player to insert each newly mounted label in its source position. A regression checks forward and reverse order and preservation of the other text nodes.

I measured the motion of the individual labels at 60 Hz. The worst single-frame change in 13 was 81 logical pixels. In 14 it was 35 and in 29 it was 11. Reserving complete stroke and pen envelopes and the midpoints' travel eliminated the switches in 13 and 29. I spread H, N and O along a nearly horizontal Euler line by adjusting B and C. In 14 I moved the cyan label closer to the circle and marked the image C′. A moving ray still produced four jumps near this new location. Planning on the sampled redraw parameter let C move smoothly before the ray arrived. The test checks all 601 instants per scene, reverse seeking and the matching angle-slider state. I also brought the formula and three caption lines forward and reduced the intensity of the bell.
