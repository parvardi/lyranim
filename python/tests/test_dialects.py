"""The engine adapter passes text as data and validates the returned tape."""

from io import StringIO
import json
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from lyranim import Scene, TapeError, compile_tikz, from_tikz
from lyranim.cli import main


SOURCE = r"\begin{tikzpicture}\tkzDefPoint(0,0){A}\tkzDrawPoints(A)\end{tikzpicture}"


def result(data, code=0):
    return SimpleNamespace(returncode=code, stderr="Unknown point", stdout=json.dumps(data))


class TestTikz(unittest.TestCase):
    def setUp(self):
        self.tape = Scene("Origin").tex("A").wait(2).to_dict()

    @patch("lyranim._engine.subprocess.run")
    def test_literal_input(self, run):
        run.return_value = result(self.tape)
        s = from_tikz(SOURCE, cli=["node", "engine"], duration=2, title="Origin")
        self.assertEqual(s.to_dict(), self.tape)
        command = run.call_args.args[0]
        self.assertEqual(command[:-1], ["node", "engine", "from-tikz", "-", "--options"])
        self.assertEqual(json.loads(command[-1]), {"duration": 2, "title": "Origin"})
        self.assertFalse(run.call_args.kwargs.get("shell"))
        self.assertEqual(run.call_args.kwargs["input"], SOURCE)
        run.return_value = result({"coordinates": {"A": [0, 0]}})
        self.assertEqual(compile_tikz(SOURCE)["coordinates"]["A"], [0, 0])
        self.assertIn("--geometry", run.call_args.args[0])

    @patch("lyranim._engine.subprocess.run")
    def test_round_trip_options(self, run):
        run.return_value = result(self.tape)
        s = from_tikz(SOURCE)
        run.return_value.stdout = r"\begin{tikzpicture}"
        self.assertEqual(s.to_tikz(1, theme="warm-monograph", background=False, cli="lyranim"), run.return_value.stdout)
        self.assertEqual(json.loads(run.call_args.kwargs["input"]), self.tape)
        self.assertEqual(run.call_args.args[0], [
            "lyranim", "to-tikz", "-", "--portable", "--time", "1", "--theme", "warm-monograph", "--transparent",
        ])

    @patch("lyranim._engine.subprocess.run")
    def test_invalid(self, run):
        with self.assertRaises(TypeError):
            compile_tikz({})
        with self.assertRaises(ValueError):
            from_tikz(SOURCE, scale=float("nan"))
        run.assert_not_called()
        run.return_value = result({})
        with self.assertRaises(TapeError):
            from_tikz(SOURCE)
        run.return_value = result(None, 1)
        with self.assertRaisesRegex(ValueError, "Unknown point"):
            from_tikz(SOURCE)

    @patch("lyranim._engine.subprocess.run")
    def test_cli(self, run):
        run.return_value = result(self.tape)
        with patch("sys.stdin", StringIO(SOURCE)), patch("sys.stdout", new_callable=StringIO) as out:
            self.assertEqual(main(["from-tikz", "-", "--duration", "2", "--static", "--still"]), 0)
        self.assertEqual(json.loads(out.getvalue()), self.tape)
        self.assertEqual(run.call_args.kwargs["input"], SOURCE)
        self.assertEqual(json.loads(run.call_args.args[0][-1]), {"duration": 2, "draggable": False, "animate": False})
