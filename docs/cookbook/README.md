# Lyranim for Python: cookbook

Recipes for writing mathematical animations in Python and publishing them from a notebook. Each guide links to an executed notebook in [`examples/notebooks`](../../examples/notebooks). Every notebook's stored output is a validated tape, and the test suite re-runs each notebook to check that its stored output is still current.

```sh
pip install lyranim        # zero dependencies, Python 3.9+
```

| Guide | Notebooks |
| --- | --- |
| [Notebook front ends: JupyterLab, Colab, VS Code, Marimo, Quarto](frontends.md) | all |
| [Olympiad geometry](olympiad-geometry.md) | [01 nine-point circle](../../examples/notebooks/01-nine-point-circle.ipynb), [02 incircle](../../examples/notebooks/02-incircle-tangent-lengths.ipynb), [03 Ptolemy slider](../../examples/notebooks/03-ptolemy-slider.ipynb) |
| [Analytic number theory](analytic-number-theory.md) | [04 Dirichlet phasors](../../examples/notebooks/04-dirichlet-phasors.ipynb), [05 Perron contour shift](../../examples/notebooks/05-perron-contour-shift.ipynb), [06 prime counting](../../examples/notebooks/06-prime-counting.ipynb), [07 Euler product](../../examples/notebooks/07-euler-product.ipynb) |
| [Lean 4 goal cards and calc chains](lean-calc-chains.md) | [08 goal card](../../examples/notebooks/08-lean-goal-card.ipynb), [09 calc chain](../../examples/notebooks/09-lean-calc-chain.ipynb), [10 induction tree](../../examples/notebooks/10-induction-tree.ipynb) |
| [Dynamical systems](dynamical-systems.md) | [11 Lorenz](../../examples/notebooks/11-lorenz-rk45.ipynb), [12 pendulum](../../examples/notebooks/12-pendulum-phase-portrait.ipynb), [13 logistic cobweb](../../examples/notebooks/13-logistic-cobweb.ipynb) |
| [Linear algebra and 3D](linear-algebra.md) | [14 eigenvectors](../../examples/notebooks/14-eigenvectors.ipynb), [15 rotation slider](../../examples/notebooks/15-rotation-slider.ipynb), [16 Gram–Schmidt](../../examples/notebooks/16-gram-schmidt.ipynb), [17 spheres, tilings, crystals](../../examples/notebooks/17-spheres-tilings-crystals.ipynb) |
| [Migrating from Manim Community](manim-migration.md) | [18 basics](../../examples/notebooks/18-manim-migration-basics.ipynb), [19 ValueTracker](../../examples/notebooks/19-manim-value-tracker.ipynb), [20 fixing diagnostics](../../examples/notebooks/20-manim-fixing-diagnostics.ipynb) |

## How the notebooks are built

`python3 examples/notebooks/build_notebooks.py` defines every notebook as data, runs it with a Jupyter kernel and writes the executed `.ipynb`. Running it requires `nbclient`, `nbformat` and `ipykernel`, which are not dependencies of lyranim. `python/tests/test_notebooks.py` then confirms the following:

- **Execution:** every code cell ran in order with no errors and no stderr output.
- **Display:** each notebook displays exactly one scene in an iframe sandboxed with `allow-scripts allow-downloads`.
- **Payloads:** the HTML payload and the `application/vnd.lyranim.tape.v1+json` payload are the same valid tape, and the embedded JSON cannot close its `<script>` element.
- **Freshness:** re-running each notebook's code produces exactly the stored tape.

## Conventions used throughout

Coordinates are logical CSS pixels on a 960-pixel-wide screen with y increasing downward. Model specs use math units at `scale` pixels per unit, with y increasing upward. Times are in seconds and angles in radians. The guides keep three kinds of content apart:

- **Exact data**, such as π(x) counted by a sieve.
- **Models**, such as li(x).
- **Illustrations**, such as a phasor chain near a zeta zero.

Python-side numerical checks, such as `assert worst < 1e-9`, test the specific instance on screen. They do not prove a theorem.
