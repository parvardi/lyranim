# Lyranim for Python

Author a scene with the standard library, then display it as selectable math in a trusted Jupyter or Colab output cell. From the repository run `python3 -m pip install ./python`. In a notebook you can also install the wheel from the [GitHub release](https://github.com/parvardi/lyranim/releases/tag/v2.1.0).

```python
from lyranim import Scene
lesson = (Scene("Factorization")
          .tex("x^2-1=0", name="eq", color="cyan")
          .wait(0.5).cue("factor")
          .match("eq", "(x-1)(x+1)=0", duration=2, path_arc=1)
          .wait(1))
lesson
```

The last expression supplies rich HTML. Press Play to replay. A notebook must allow scripts in sandboxed frames. The default [hosted autoloader](https://parvardi.github.io/lyranim/lyranim-autoload.global.js) fits the picture above the controls in a 560 px cell. For offline notebooks, download that file and use a trusted local path.

```python
from pathlib import Path
from IPython.display import HTML
from lyranim import from_manim
clip = from_manim(Path("distribute.py"), scene="Distribute")
clip.save("lesson.json")
HTML(clip.html(script=Path("lyranim-autoload.global.js"), mode="classroom", height=640))
```

If you use the archived v2.1.0 script, wide cinema cells may need a taller frame. For a 1440 px cell, use `HTML(clip.html(script=Path("lyranim-autoload.global.js"), height=900))`.

Use seconds, radians and a 960 × 540 logical screen with y increasing downward. Draw with `text`, `tex`, `dot`, `circle`, `line` or `path`. A zero duration places the object instantly. Give it a name to use `match`, `move`, `fade` or `indicate` later in the same block. Start another page with `block("id")`. Round-trip JSON through `Scene.from_tape(...)`. The browser validates the complete v1 schema. The Python builder checks its arguments and passes additional v1 style fields through unchanged.

`from_manim` accepts source text or an explicit Path. It parses literal ManimCE Scene classes using Python's AST. It supports MathTex, Tex, Text, Dot, Line, Arrow, Polygon, Square and Circle with simple transforms, animations and waits. Imports and other top-level code never run. Computed programs, updaters and arbitrary method calls are outside this subset. Input is limited to 200,000 UTF-8 bytes. Only use local renderer scripts you trust.
