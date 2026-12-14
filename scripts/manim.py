"""Source-tree entry point for the same isolated reader shipped with the CLI."""

from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "python"))
from lyranim._manim import main

if __name__ == "__main__":
    main()
