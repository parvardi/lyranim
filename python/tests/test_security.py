"""Hostile input: exports and the Manim reader must stay inert."""

from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase

from lyranim import Scene, from_manim
from lyranim.export import SAFE_MATH_MACROS, to_tikz

from .helpers import program


def tikz_of(tex):
    return Scene().tex(tex).to_tikz()


class TikzAllowlist(TestCase):
    def assert_rejected(self, tex):
        with self.assertRaises(ValueError, msg=tex):
            tikz_of(tex)

    def test_write18_without_word_boundary(self):
        self.assert_rejected(r"\write18{rm -rf ~}")

    def test_csname_indirection(self):
        self.assert_rejected(r"\csname input\endcsname{/etc/passwd}")

    def test_definitions(self):
        self.assert_rejected(r"\def\x{\input}\x{/etc/passwd}")
        self.assert_rejected(r"\let\x\relax")

    def test_caret_escapes(self):
        self.assert_rejected(r"^^5cinput{/etc/passwd}")

    def test_at_macros(self):
        self.assert_rejected(r"\makeatletter\@input{x}")

    def test_math_mode_escape(self):
        self.assert_rejected(r"x$ \input{a} $")

    def test_file_primitives(self):
        for word in ("input", "include", "openin", "openout", "read", "immediate", "catcode", "directlua", "special", "usepackage", "scantokens"):
            self.assertNotIn(word, SAFE_MATH_MACROS)
            self.assert_rejected("\\" + word + "{x}")

    def test_file_writing_environments(self):
        self.assert_rejected(r"\begin{filecontents}{/tmp/x}\end{filecontents}")
        self.assert_rejected(r"\begin {verbatimwrite}{/tmp/x}")
        self.assert_rejected(r"\begin\relax{matrix}")
        self.assert_rejected(r"\end{filecontents}")

    def test_math_environments_pass(self):
        doc = tikz_of(r"\begin{pmatrix} a & b \\ c & d \end{pmatrix}")
        self.assertIn(r"\begin{pmatrix}", doc)

    def test_ordinary_math_passes(self):
        doc = tikz_of(r"\sum_{n=1}^{\infty} \frac{1}{n^s} = \prod_p \left(1-p^{-s}\right)^{-1}")
        self.assertIn(r"\prod_p", doc)

    def test_comment_cannot_hide_payload(self):
        doc = tikz_of("x % \\input{secret}")
        self.assertNotIn("secret", doc)

    def test_katex_html_markers_stripped(self):
        doc = tikz_of(r"\htmlId{a}{x}+y")
        self.assertIn("{x}+y", doc)
        self.assertNotIn("htmlId", doc)

    def test_title_newline_cannot_leave_comment(self):
        doc = Scene("x\n\\input{/etc/passwd}").tex("y").to_tikz()
        self.assertNotIn("\n\\input", doc)
        self.assertIn("\\textbackslash{}input", doc)

    def test_text_items_are_escaped(self):
        doc = Scene().text("\\input{/etc/passwd} 100% $x$").to_tikz()
        self.assertIn("\\textbackslash{}input\\{/etc/passwd\\} 100\\% \\$x\\$", doc)

    def test_direct_tape_input_also_checked(self):
        tape = Scene().tex("x").to_dict()
        tape["blocks"][0]["items"][0]["value"] = r"\write18{id}"
        with self.assertRaises(ValueError):
            to_tikz(tape)


class ManimReaderInert(TestCase):
    def test_dunder_access_rejected(self):
        with self.assertRaises(ValueError):
            from_manim(program("x = ().__class__.__bases__[0].__subclasses__()"))

    def test_no_eval_or_exec(self):
        for call in ("eval('1')", "exec('x=1')", "__import__('os')", "compile('1','a','eval')", "globals()"):
            with self.assertRaises(ValueError, msg=call):
                from_manim(program(f"x = {call}"))

    def test_open_never_runs(self):
        with TemporaryDirectory() as d:
            target = Path(d) / "pwned"
            with self.assertRaises(ValueError):
                from_manim(program(f"open({str(target)!r}, 'w').write('x')"))
            self.assertFalse(target.exists())

    def test_huge_power_is_bounded(self):
        with self.assertRaisesRegex(ValueError, "too large"):
            from_manim(program("x = 10 ** 10 ** 10"))

    def test_infinite_loop_is_bounded(self):
        with self.assertRaisesRegex(ValueError, "exceeds"):
            from_manim(program("for i in range(10**6):\n    self.wait(0)"))

    def test_recursion_is_bounded(self):
        src = program("def f(n):\n    return f(n + 1)\nx = f(0)")
        with self.assertRaisesRegex(ValueError, "depth"):
            from_manim(src)

    def test_string_bomb_is_bounded(self):
        with self.assertRaisesRegex(ValueError, "too long"):
            from_manim(program("s = 'a' * 10**8"))

    def test_top_level_side_effects_ignored(self):
        with TemporaryDirectory() as d:
            target = Path(d) / "pwned"
            src = f"import os\nos.system('touch {target}')\n" + program("self.add(Dot())")
            from_manim(src)
            self.assertFalse(target.exists())
