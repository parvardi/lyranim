from manim import *
import numpy as np


class TangentTracker(MovingCameraScene):
    def construct(self):
        axes = Axes(x_range=[-3, 3, 1], y_range=[-1, 9, 2], x_length=8, y_length=5)
        labels = axes.get_axis_labels(x_label="x", y_label="y")
        f = lambda x: x ** 2
        graph = axes.plot(f, color=YELLOW)
        t = ValueTracker(-2)
        dot = always_redraw(lambda: Dot(axes.c2p(t.get_value(), f(t.get_value())), color=RED))
        tangent = always_redraw(
            lambda: Line(
                axes.c2p(t.get_value() - 1, f(t.get_value()) - 2 * t.get_value()),
                axes.c2p(t.get_value() + 1, f(t.get_value()) + 2 * t.get_value()),
                color=BLUE,
            )
        )
        slope = always_redraw(lambda: MathTex(f"m = {2 * t.get_value():.1f}").to_corner(UL))
        self.play(Create(axes), Write(labels))
        self.play(Create(graph))
        self.add(dot, tangent, slope)
        self.play(t.animate.set_value(2), run_time=4, rate_func=linear)
        self.camera.frame.save_state()
        self.play(self.camera.frame.animate.scale(0.5).move_to(dot))
        self.wait()
        self.play(Restore(self.camera.frame))
