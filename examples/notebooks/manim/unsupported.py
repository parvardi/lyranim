from manim import *


class Messy(Scene):
    def construct(self):
        eq = MathTex("a", "+", "b")
        self.play(Write(eq))
        self.play(eq[0].animate.set_color(RED))
        d = Dot()
        d.add_updater(lambda m, dt: m.shift(RIGHT * dt))
        self.add(d)
        x = random.random()
        self.wait()
