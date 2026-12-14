# Notebook front ends

A `Scene` renders itself in every common notebook front end. The scene object provides three hooks:

| Hook | Used by |
| --- | --- |
| `_repr_html_()` | JupyterLab, Notebook 7, VS Code, Google Colab, Quarto (Jupyter engine), nbconvert |
| `_repr_mimebundle_()` | the same front ends; adds `text/plain` and the raw tape as `application/vnd.lyranim.tape.v1+json` |
| `_mime_()` | Marimo |

The player runs inside `<iframe sandbox="allow-scripts allow-downloads" srcdoc="...">`. Without `allow-same-origin` it cannot read the notebook page, its cookies or the kernel. The tape travels as JSON inside a `<script type="application/json">` element, with `<`, `>` and `&` escaped as `<`, `>` and `&`. The test suite checks for this escaping, so hostile titles or TeX cannot close the script element.

```python
from lyranim import Scene

scene = Scene("Front ends").tex(r"e^{i\pi}+1=0", name="euler").indicate("euler")
bundle = scene._repr_mimebundle_()
print(sorted(bundle))
assert 'sandbox="allow-scripts allow-downloads"' in bundle["text/html"]
```

## JupyterLab and VS Code

Make `scene` the last expression in a cell. To place a player in the middle of a cell, call `IPython.display.display(scene)`. VS Code renders the same HTML. If a workspace blocks scripts in output, trust the notebook.

## Google Colab

Colab sandboxes outputs in their own frames, and the player works inside them. Install the package in the first cell with `%pip install lyranim`.

## Offline and air-gapped notebooks

By default the player loads the hosted autoloader. To work offline, download `lyranim-autoload.global.js` once and pass it as a `Path`. The script is then inlined, so no network access is needed:

```py
from pathlib import Path
from IPython.display import HTML
HTML(scene.html(script=Path("lyranim-autoload.global.js"), mode="classroom", height=640))
```

Only pass local scripts you trust: an inlined script runs in the player frame.

## Marimo

Marimo calls `_mime_()`, so a cell whose last expression is a `Scene` shows the player. See [`marimo_lesson.py`](marimo_lesson.py) for a complete app (`marimo edit docs/cookbook/marimo_lesson.py`).

## Quarto

With the Jupyter engine, Quarto executes the code cells and keeps the HTML output. See [`quarto-lesson.qmd`](quarto-lesson.qmd) and render it with `quarto render docs/cookbook/quarto-lesson.qmd`. For a PDF target, export a still frame instead with `scene.save_tikz("frame.tex")` and `\input` the result. Compile exported TikZ without `-shell-escape`, as you would any LaTeX you did not write.

## Files instead of cells

```python
from tempfile import TemporaryDirectory
from pathlib import Path

with TemporaryDirectory() as out:
    out = Path(out)
    scene.save(out / "scene.json").save_html(out / "scene.html").save_tikz(out / "scene.tex")
    print(sorted(p.name for p in out.iterdir()))
    print(scene.to_studio_url()[:60], "...")
```
