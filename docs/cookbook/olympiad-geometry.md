# Olympiad geometry

Three patterns cover most olympiad figures:

1. **A static construction computed in Python.** Compute the points with your own formulas, check the claim numerically for the instance you show, then draw it.
2. **A browser model with draggable vertices.** `models.triangle` recomputes the orthocentre, the circumcircle and the nine-point circle on every drag.
3. **A slider scrub.** `animate_value` samples a Python function of one parameter into keyframes. A slider moves through the keyframes, and the tape stores only numbers.

## A computed construction (incircle)

```python
import math
from lyranim import Scene

A, B, C = (250, 430), (720, 430), (410, 130)
a, b, c = math.dist(B, C), math.dist(C, A), math.dist(A, B)
s = (a + b + c) / 2
area = abs((B[0] - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (B[1] - A[1])) / 2
I = tuple((a * A[k] + b * B[k] + c * C[k]) / (a + b + c) for k in range(2))
r = area / s

scene = (Scene("Incircle", theme="warm-monograph")
         .polygon([A, B, C], color="ink", width=2.5)
         .circle(I, r, color="cyan", width=2.5)
         .dot(I, name="I", color="cyan")
         .label("I", (I[0] + 14, I[1] - 12)))
scene.validate()
```

`label` places small math that the browser's layout solver may nudge away from ink. Use `tex` when the exact position matters.

## Draggable vertices

```python
from lyranim import models

live = Scene("Euler line").model(models.triangle([A, B, C], staged=True), center=(480, 500), scale=1, duration=8)
live.validate()
```

For your own figure, `draggable_polygon({"A": A, "B": B, "C": C})` creates named draggable dots joined by edges docked to them. Dependent points, such as an incentre, stay where Python put them. If they must update during a drag, use `models.triangle`, or write the figure in TikZ with `models.tikz(..., draggable=True)`, whose numeric coordinates become handles.

## Slider scrubs

```python
O, R = (480, 285), 190
def on_circle(deg):
    t = math.radians(deg)
    return (O[0] + R * math.cos(t), O[1] - R * math.sin(t))

def frame(theta):
    D = on_circle(theta)
    return [{"kind": "dot", "at": list(D), "radius": 7, "color": "coral"},
            {"kind": "tex", "value": f"\\theta={theta:.0f}^\\circ", "at": [820, 80], "size": 24}]

scrub = (Scene("Scrub")
         .circle(O, R, color="muted")
         .slider("theta", 60, 170, value=100, step=1)
         .animate_value(frame, 60, 170, frames=55, slider="theta", range=(60, 170), duration=4))
scrub.validate()
```

Adjacent keyframes are interpolated, so 40–60 frames give smooth motion. A frame may contain paths, dots, text, math and arrows, but not models. Keyframe coordinates are rounded to 0.001 px.

## Checklist

- **Check the instance.** Assert the claim numerically for the triangle you show, and say in the text that this is a check and not a proof (notebooks 01–03 do this).
- **Use the right theme for print.** `theme="warm-monograph"` reads well on paper. `scene.to_tikz()` exports the final frame as a standalone LaTeX document.
- **Leave room for labels.** Keep them about 12 px from vertices. The translator's collision warning and `npm run audit` both catch overlaps.
