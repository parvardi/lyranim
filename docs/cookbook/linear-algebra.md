# Linear algebra and 3D

## Matrices acting on the plane

`models.linear(matrix)` animates the grid from the identity to `matrix`, which is given in row-major order. Overlays drawn with the same `center` and `scale` line up with the grid:

```python
from lyranim import Scene, models, science

S = [[2, 1], [1, 2]]
print(science.eigen2(S))                  # eigenvalues, larger real part first
unit, center = 55, (480, 280)
px = lambda x, y: (center[0] + unit * x, center[1] - unit * y)
scene = (Scene("Eigenvectors")
         .line(px(-4, -4), px(4, 4), color="emerald")
         .line(px(-4, 4), px(4, -4), color="coral")
         .model(models.linear(S, domain=[-2, 2, -2, 2]), center=center, scale=unit, duration=3))
scene.validate()
```

## Parameterized matrices on a slider

```python
import math
def frame(deg):
    t = math.radians(deg)
    return [{"kind": "path", "points": [list(px(0, 0)), list(px(math.cos(t), math.sin(t)))], "color": "coral", "width": 3, "arrow": True}]
rot = Scene("Rotation").slider("theta", 0, 360, value=30, step=1).animate_value(frame, 0, 360, frames=72, slider="theta", range=(0, 360))
rot.validate()
```

## 3D occlusion

The browser depth-sorts 3D models and orbits the camera when readers drag:

| Model | What it shows |
| --- | --- |
| `models.sphere(vertices, "medians" \| "polar" \| "lunes" \| "triangle")` | spherical triangles; arcs behind the sphere are hidden |
| `models.mesh("torus" \| "saddle" \| "wave" \| "crystal")` or `models.mesh(faces)` | depth-sorted surfaces |
| `models.surface(fn, u_range, v_range, resolution)` | samples z = fn(x, y) into coloured quads for `mesh` |
| `models.honeycomb(p, q)` | hyperbolic {p, q} tilings with (p−2)(q−2) > 4 |
| `models.crystal(structure)` | unit cells with occluded ball-and-stick atoms |

```python
faces = models.surface(lambda x, y: 0.6 * (x * x - y * y), (-1.2, 1.2), (-1.2, 1.2), resolution=10)
cam = models.camera(phi=0.6, theta=0.5, projection="perspective", focal=6)
gallery = (Scene("3D")
           .model(models.mesh(faces, camera=cam, end=models.camera(theta=2.2)), scale=150)
           .block("disk").model(models.honeycomb(7, 3, layers=3), scale=230)
           .block("cell").model(models.crystal(science.cubic_perovskite(), cell=True), scale=45))
gallery.validate()
```

`science.crystal_structure(basis, sites, bonds)` builds Cartesian positions from fractional coordinates. Bonds are used only if you list them: Python never infers chemistry and presents it as measured. `cubic_perovskite()` uses an illustrative 4 Å edge.
