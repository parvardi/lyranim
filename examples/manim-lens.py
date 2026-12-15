"""Use lyranim from-manim examples/manim-lens.py -o lens.json."""

from manim import *


class AWindowOnTheDiagonal(ZoomedScene):
    def construct(self):
        track = ValueTracker(-4)
        tick = Dot(color=YELLOW)
        tick.add_updater(lambda m: m.move_to([track.get_value(), track.get_value() / 2 + 1, 0]))
        readout = DecimalNumber(-4, num_decimal_places=1, color=YELLOW).move_to([-3, -2.25, 0])
        readout.add_updater(lambda m: m.set_value(track.get_value()))
        segment = Line([-5, -1.5, 0], [-1, 0.5, 0], color=BLUE)
        self.add(segment, tick, readout, MathTex("x=").move_to([-4.1, -2.25, 0]))
        frame = self.zoomed_camera.frame
        frame.move_to([-4, -1, 0])
        self.activate_zooming()
        self.play(track.animate.set_value(-2), frame.animate.shift(2 * RIGHT + UP), run_time=3, rate_func=linear)
        self.play(frame.animate.scale(0.55), run_time=1.5)
        self.wait(0.5)
