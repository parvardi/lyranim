from manim import *


class Algebra(Scene):
    def construct(self):
        steps = [
            r"{{x}}^2 - 5{{x}} + 6 = 0",
            r"({{x}} - 2)({{x}} - 3) = 0",
            r"{{x}} = 2 \;\text{or}\; {{x}} = 3",
        ]
        eq = MathTex(steps[0])
        self.play(Write(eq))
        for s in steps[1:]:
            nxt = MathTex(s)
            self.play(TransformMatchingTex(eq, nxt), run_time=1.5)
            eq = nxt
            self.wait(0.5)
        box = SurroundingRectangle(eq, color=YELLOW, buff=0.2)
        self.play(Create(box))
        circle = Circle(radius=1.2).shift(DOWN * 2)
        square = Square(side_length=2).shift(DOWN * 2)
        self.play(Create(circle))
        self.play(ReplacementTransform(circle, square))
        self.play(square.animate.shift(RIGHT * 3).rotate(PI / 4))
        self.play(FadeOut(square, eq, box))
