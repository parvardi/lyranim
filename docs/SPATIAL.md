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

These analytic events use double precision. Normalized cuts within 1e-11 are merged. A first derivative test distinguishes inward rays at near-grazing surface points. Tiny separations and multiple roots can be ill-conditioned. Screen-space tessellation follows the split with a 0.1 px midpoint tolerance and a subdivision depth cap of 18. The view does not infer new geometry between vertices of an arbitrary sampled spatial curve.
