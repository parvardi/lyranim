"""A Marimo app showing a Lyranim scene. Run: marimo edit docs/cookbook/marimo_lesson.py"""

import marimo

app = marimo.App()


@app.cell
def _():
    from lyranim import Scene, models

    return Scene, models


@app.cell
def _(Scene, models):
    scene = (
        Scene("Marimo lesson")
        .tex(r"\eta(\tfrac12+it)", at=(480, 40), size=28)
        .slider("t", 0, 30, value=14.1347, step=0.0001)
        .model(models.phasors(0.5, 80, alternating=True, trail=True), center=(420, 300), scale=160,
               duration=8, slider="t", range=(0, 30))
    )
    scene  # Marimo displays it through Scene._mime_()
    return (scene,)


if __name__ == "__main__":
    app.run()
