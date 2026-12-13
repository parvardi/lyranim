# Visibility in three dimensions

Use right-handed world coordinates, camera angles in radians and screen coordinates in CSS pixels. The camera looks toward the origin. Depth increases toward the viewer. A perspective eye is at `focal * viewDirection(stage)`. Points at or behind the eye are outside this projection.

```ts
import { ThreeDStage, torusFlux, visibilityPaths, type XYZ } from "lyranim"

const s = new ThreeDStage({ projection: "perspective", focal: 4 })
const a: XYZ = [1, 0, 0]
const b: XYZ = [0, 1, 1]
const circle = visibilityPaths(s.greatCircle(a, b, true))
const strand = visibilityPaths(torusFlux(s, 1, 0.4, 2, 5), { color: "amber" })
```

Each span carries projected points, a `back` flag and endpoints `from` and `to` in [0,1]. On a polyline the parameter is the edge index plus local fraction, divided by the number of edges. On an arc or winding it is the fraction of the angular interval. Neighbouring spans share the same screen point. `visibilityPaths` paints dashed hidden spans first, then solid ones. Pass two style objects to customize both layers.

## Choosing a calculation

- `greatCircleVisibility(stage, a, b, {center, radius, full})` takes two directions. It solves the spherical limb equation on their oriented great circle. For a unit sphere facing a perspective eye at distance *f*, the tangent circle is at depth 1/*f*. Two hidden endpoints can enclose a visible cap. An antipodal pair needs a third direction to choose its plane. `spherePath` joins successive directions by minor arcs.
- `hiddenLine(stage, points, occluders)` accepts spheres, ring tori, infinite planes and convex polygon faces. `occlusion(stage, occluders)` prepares one pose for multiple `.split(points)` and `.back(point)` calls. Rebuild after an orbit. Each triangular face clips a segment against its three projected edge planes and its depth half-space. Coplanar edges stay visible. Pass concave polygons as triangles.
- `splitAtPlane` returns convex fragments on each side plus coplanar faces. `orderedFaces` and `stage.occludedMesh` partition intersecting planar facets before painting. Triangulate nonplanar quads first. The optional partition budget defaults to 50,000 face visits.
- `new DepthBuffer(stage, faces, {scale: 2})` rasterizes the triangulated mesh at two samples per logical pixel along each axis. Use `.split` for lines behind a dense height field. It visits each crossed sample cell and interpolates reciprocal eye distance in perspective. Coverage at a silhouette depends on sample spacing and triangulation. Bias is in world depth units and defaults to 1e-7. The buffer holds at most 16,777,216 samples.
- `torusFlux(stage, R, r, p, q, phase)` follows the surface with angles *pθ* and *qθ + phase*. Use positive radii with *R > r*, and integer windings with 1 ≤ |p| + |q| ≤ 64. Keep the eye outside the bounding sphere. For an arbitrary linear edge use `{kind: "torus", major: R, minor: r, axis, center}` as its occluder.

## Numerical contract

The [ring torus equation](https://mathworld.wolfram.com/Torus.html) restricted to a ray is quartic. The solver finds the silhouette through the [quartic discriminant](https://johncremona.github.io/theses/womack.pdf#page=114) and checks ray minima to reject extraneous roots. For a flux line, one root is already known. The remaining cubic changes visibility at zero crossings or multiple roots. Local tangent half-angle coordinates turn those conditions into polynomials. A derivative partition and bracketed bisection isolate real roots.

For a surface point, deflate the known root at ray distance *h* = 0. In local polynomial coordinates the remaining cubic is `C²h³ + 2BCh² + ch + d`, where `C` is the squared length of the ray direction times the positive half-angle denominator. The external-eye condition guarantees `C > 0`. Set `s = Ch` and multiply the equation by `C` to obtain a monic cubic. Writing `g = c − B²`, its discriminant is

```
−4 g c² + Cd (4 B (c + 8g) − 27 Cd).
```

This removes a strictly positive factor `C²` from the original discriminant. The solver builds `g` directly from the torus coefficients to avoid subtracting nearly equal numbers. It still tests `d = 0` separately for local tangencies. Tests compare both sides of each cut with the independent quartic ray calculation, including a camera just outside the bounding sphere and a winding of order 64.

These analytic events use double precision. Normalized cuts within 1e-11 are merged. A first derivative test distinguishes inward rays at near-grazing surface points. Tiny separations and multiple roots can be ill-conditioned. Screen-space tessellation follows the split with a 0.1 px midpoint tolerance and a subdivision depth cap of 18. The view does not infer new geometry between vertices of an arbitrary sampled spatial curve.

## Spherical constructions

`sphericalTriangle([a,b,c])` normalizes three directions and returns the shorter arcs, sides, angles, unit-sphere excess, polar vertices, medians and three lunes. On a sphere of radius R multiply areas by R². `sphericalMedians` uses the normalized sum of the three unit vertices. This lies in every plane spanned by a vertex and its opposite midpoint. The polar vertices are inward normals. Pass them to `sphericalPatch(stage, triangle.polar)` to shade the visible triangle. Pass `lune.normals` to shade one angle's lune. The clipping routine intersects the hemisphere boundaries with one another and with the apparent limb.

`stereographicProjection` projects from the north pole to z = 0. It rejects the pole itself. `inverseStereographic` maps a finite point of the complex plane back to the unit sphere. `stereographicHomotopy(p,t)` follows that same ray from the sphere at t = 0 to the plane at t = 1. `tusiCouple` and `tusiCouple3D` give the center, contact point, spin and marked point of a rolling circle or sphere. The smaller radius is half the outer radius, so the mark traverses a diameter.

## Hyperbolic constructions

Distances have curvature −1. `geodesicPoint(a,b,t)` interpolates by hyperbolic arc length. `hypercycle(a,b,h)` samples the curve at signed normal distance h. Both accept a final model name, `"disk"` or `"half-plane"`, before an optional subdivision count for the hypercycle. `horocycle` takes a boundary direction in the disk, or a real ideal point in the half-plane. The point at infinity gives a horizontal line. `diskToHalfPlane` and `halfPlaneToDisk` use the Cayley transform.

```ts
import { hyperbolicTessellation, mobiusWalk, model } from "lyranim"

const disk = hyperbolicTessellation(7, 3, 3)
const halfPlane = mobiusWalk(disk, [0.4, 0.12], 0.5, 0, "half-plane")
const movingDisk = model({
  type: "honeycomb", p: 7, q: 3, layers: 3, target: [0.4, 0.12],
  center: [480, 270], scale: 205, timing: { start: 0, duration: 6 },
})
```

For an arc of radius *r*, `diskGeodesic(a,b,tolerance)` chooses an angular step *h* with 2*r* sin²(*h*/4) ≤ `tolerance` in unit disk coordinates. Omit the tolerance for v1 sampling. The live honeycomb sets it to `0.08 / scale` so the maximum chord deviation stays below a tenth of a logical pixel on screen.

For a [regular tiling](https://link.springer.com/content/pdf/10.1007/JHEP06%282016%29145.pdf#page=14) the initial p-gon has angle 2π/q. Reflecting in each side constructs adjacent tiles. Every edge is stored once. A neighbour index of −1 marks the finite patch boundary. Stop before 8,192 tiles, 65,536 vertices or a distance of 1e−9 from the ideal boundary. `Mobius.disk` maps its center to zero before rotation. `Mobius.halfPlane` accepts a real matrix of positive determinant.

The live models `sphere` (with `construction` set to `medians`, `polar`, `triangle` or `lunes`), `stereographic`, `tusi` and `honeycomb` accept the usual timing, center, scale and optional slider. Set `spatial: true` for a rolling sphere. Drag empty space to orbit a spatial model. The timing function controls playback and the slider supplies a model value directly.

### Mesh rendering

For a closed, opaque solid with outward-oriented planar facets, `stage.mesh(faces, true)` discards back-facing polygons by their projected orientation. The default keeps both sides. This shortcut is useful on the torus. Keep both sides on open sheets and split intersecting surfaces or use the depth buffer. The live honeycomb precomputes trails of adjacent edges of the same weight. When the disk moves the geometry of every arc is recomputed, including edges very near the rim.

A fixed mesh can reuse its lighting as the camera moves. Pass a fresh `WeakMap<Face, string>` as the optional third argument to `stage.mesh(faces, cull, shades)`. Keep the same face objects during the orbit. Replace the map whenever vertices, pigments or light change. The camera still reprojects, tests orientation and sorts depth on every frame. The player uses this for the fixed saddle and torus. User meshes are shaded afresh unless the caller supplies a map.
