from manim import *


class Pythagoras(Scene):
    """Squares on the sides of a 3-4-5 right triangle."""

    def construct(self):
        title = Text("Pythagoras", font_size=40).to_edge(UP)
        a, b = 1.5, 2.0
        tri = Polygon(ORIGIN, RIGHT * b, UP * a, color=WHITE)
        tri.shift(LEFT * 2 + DOWN)
        right_angle = Elbow(width=0.25).move_to(tri.get_vertices()[0], aligned_edge=DL)
        sq_a = Square(side_length=a, color=BLUE, fill_opacity=0.3).next_to(tri, LEFT, buff=0)
        sq_b = Square(side_length=b, color=GREEN, fill_opacity=0.3).next_to(tri, DOWN, buff=0)
        eq = MathTex("a^2", "+", "b^2", "=", "c^2", font_size=56).to_edge(RIGHT, buff=1)
        self.play(Write(title))
        self.play(Create(tri), Create(right_angle))
        self.play(LaggedStart(FadeIn(sq_a), FadeIn(sq_b), lag_ratio=0.5), run_time=2)
        self.play(Write(eq))
        self.play(Indicate(eq))
        self.wait()
