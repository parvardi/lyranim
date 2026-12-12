from manim import *


class Distribute(Scene):
    def construct(self):
        a = MathTex(r"{{x}}({{y}}+{{z}})", font_size=64, color=BLUE)
        b = MathTex(r"{{x}}{{y}}+{{x}}{{z}}")
        self.play(Write(a))
        self.wait(0.5)
        self.play(TransformMatchingTex(a, b, path_arc=PI), run_time=2)
        self.play(Indicate(b))
