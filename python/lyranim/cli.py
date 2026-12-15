"""Command line: ``python3 -m lyranim <command>`` (also installed as ``lyranim-py``).

The npm package already owns the ``lyranim`` command; this one is named
``lyranim-py`` so both can be installed side by side.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import List, Optional

from . import __version__
from .export import AUTOLOAD_URL, standalone_html, to_tikz, typescript_module
from .manim import translate
from .tikz import from_tikz
from .narration import to_webvtt
from .poster import audit, render_poster_svg
from .share import STUDIO_URL, studio_url
from .validate import first_error, validate_tape

EXIT_OK, EXIT_FAIL, EXIT_PARTIAL = 0, 1, 2


def _load(path: str) -> dict:
    data = json.loads(Path(path).read_text(encoding="utf-8"))
    return validate_tape(data)


def _write(path: Optional[str], text: str) -> int:
    if path is None or path == "-":
        sys.stdout.write(text if text.endswith("\n") else text + "\n")
    else:
        Path(path).write_text(text, encoding="utf-8")
    return EXIT_OK


def _script(value: Optional[str]):
    if value is None:
        return AUTOLOAD_URL
    return value if value.startswith("https://") else Path(value)


def convert_manim(args: argparse.Namespace) -> int:
    source = Path(args.file)
    result = translate(source, args.scene, filename=str(source))
    shown = [d for d in result.diagnostics if args.verbose or d["severity"] != "info"]
    if shown:
        print(result.report(include_info=args.verbose), file=sys.stderr)
    if result.scene is None or (args.strict and result.errors):
        print(f"{source}: no output written ({len(result.errors)} error(s))", file=sys.stderr)
        return EXIT_FAIL
    tape = result.scene.to_dict()
    if args.theme:
        tape["theme"] = args.theme
    out = Path(args.out) if args.out else source.parent
    out.mkdir(parents=True, exist_ok=True)
    stem = source.stem
    written = []

    def emit(name: str, text: str) -> None:
        (out / name).write_text(text, encoding="utf-8")
        written.append(str(out / name))

    emit(f"{stem}.json", json.dumps(tape, ensure_ascii=False, indent=2) + "\n")
    emit(f"{stem}.lyranim.ts", typescript_module(tape, source=source.name))
    emit(f"{stem}.html", standalone_html(tape, script=_script(args.script), mode=args.mode))
    try:
        emit(f"{stem}.tex", to_tikz(tape))
    except ValueError as e:
        print(f"{source}: skipped {stem}.tex: {e}", file=sys.stderr)
    link = studio_url(tape, base=args.base)
    for path in written:
        print(f"wrote {path}", file=sys.stderr)
    print(link)
    if result.errors:
        print(f"{source}: partial translation, {len(result.errors)} statement(s) skipped", file=sys.stderr)
        return EXIT_PARTIAL
    return EXIT_OK


def validate_cmd(args: argparse.Namespace) -> int:
    status = EXIT_OK
    for path in args.files:
        try:
            error = first_error(json.loads(Path(path).read_text(encoding="utf-8")))
        except (OSError, ValueError) as e:
            error = str(e)
        print(f"{path}: {'ok' if error is None else error}")
        if error is not None:
            status = EXIT_FAIL
    return status


def audit_cmd(args: argparse.Namespace) -> int:
    report = audit(
        _load(args.file), both_themes=args.both_themes, all_sliders=args.all_sliders, fps=args.fps, cli=args.cli
    )
    print(json.dumps(report))
    return EXIT_FAIL if report["failed"] or report["browserErrors"] else EXIT_OK


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(prog="lyranim-py", description="Lyranim for Python: translate, validate and export scenes.")
    parser.add_argument("--version", action="version", version=f"lyranim {__version__}")
    sub = parser.add_subparsers(dest="command", required=True)

    p = sub.add_parser("convert-manim", help="translate a ManimCE scene to .json, .lyranim.ts, .html and .tex plus a Studio link")
    p.add_argument("file")
    p.add_argument("--scene", help="Scene class to translate when the file has several")
    p.add_argument("-o", "--out", help="output directory (default: next to the input)")
    p.add_argument("--strict", action="store_true", help="write nothing if any statement cannot be translated")
    p.add_argument("--theme", choices=["obsidian-cinema", "warm-monograph"])
    p.add_argument("--mode", default="cinema", choices=["cinema", "classroom", "scroll"])
    p.add_argument("--script", help="autoloader for the .html: an https URL or a trusted local file to inline")
    p.add_argument("--base", default=STUDIO_URL, help="Web Studio base URL for the permalink")
    p.add_argument("-v", "--verbose", action="store_true", help="also print informational notes")
    p.set_defaults(run=convert_manim)

    p = sub.add_parser("validate", help="check tapes with the offline parseTape port")
    p.add_argument("files", nargs="+")
    p.set_defaults(run=validate_cmd)

    p = sub.add_parser("studio-url", help="print a Web Studio #scene= permalink for a tape")
    p.add_argument("file")
    p.add_argument("--time", type=float)
    p.add_argument("--mode", choices=["cinema", "classroom"])
    p.add_argument("--base", default=STUDIO_URL)
    p.set_defaults(run=lambda a: _write(None, studio_url(_load(a.file), base=a.base, **{k: v for k, v in (("time", a.time), ("mode", a.mode)) if v is not None})))

    p = sub.add_parser("poster", help="extract a standalone SVG thumbnail")
    p.add_argument("file")
    p.add_argument("-o", "--out")
    p.add_argument("--theme", choices=["obsidian-cinema", "warm-monograph"])
    p.add_argument("--time", type=float)
    p.add_argument("--samples", type=int, default=20)
    p.add_argument("--cli", help="use the npm CLI for full KaTeX and engine models")
    p.set_defaults(
        run=lambda a: _write(
            a.out,
            render_poster_svg(
                _load(a.file), samples=a.samples, time=a.time, cli=a.cli, **({"theme": a.theme} if a.theme else {})
            ),
        )
    )

    p = sub.add_parser("audit", help="measure visual gates with the npm CLI and Chromium")
    p.add_argument("file")
    p.add_argument("--both-themes", action="store_true")
    p.add_argument("--all-sliders", action="store_true")
    p.add_argument("--fps", type=int)
    p.add_argument("--cli", default="lyranim")
    p.set_defaults(run=audit_cmd)

    p = sub.add_parser("from-tikz", help="import a drawing through the npm CLI")
    p.add_argument("file")
    p.add_argument("-o", "--out")
    p.add_argument("--cli", default="lyranim")
    p.add_argument("--duration", type=float, default=5)
    p.add_argument("--static", action="store_true")
    p.add_argument("--still", action="store_true")
    p.set_defaults(
        run=lambda a: _write(
            a.out,
            from_tikz(
                sys.stdin.read() if a.file == "-" else Path(a.file).read_text(encoding="utf-8"),
                cli=a.cli, duration=a.duration, draggable=not a.static, animate=not a.still,
            ).to_json(indent=2),
        )
    )

    p = sub.add_parser("tikz", help="export one frame as a standalone TikZ document")
    p.add_argument("file")
    p.add_argument("-o", "--out")
    p.add_argument("--time", type=float)
    p.add_argument("--theme", choices=["obsidian-cinema", "warm-monograph"])
    p.add_argument("--cli", help="use the npm CLI for all live models")
    p.set_defaults(run=lambda a: _write(a.out, to_tikz(_load(a.file), a.time, theme=a.theme, cli=a.cli)))

    p = sub.add_parser("html", help="export a standalone .html page")
    p.add_argument("file")
    p.add_argument("-o", "--out")
    p.add_argument("--mode", default="cinema", choices=["cinema", "classroom", "scroll"])
    p.add_argument("--script")
    p.set_defaults(run=lambda a: _write(a.out, standalone_html(_load(a.file), mode=a.mode, script=_script(a.script))))

    p = sub.add_parser("vtt", help="export the narration stored in a tape as WebVTT")
    p.add_argument("file")
    p.add_argument("-o", "--out")
    p.set_defaults(run=lambda a: _write(a.out, to_webvtt(_load(a.file).get("metadata", {}).get("narration", []))))

    args = parser.parse_args(argv)
    try:
        return args.run(args)
    except (OSError, ValueError) as e:
        print(f"lyranim-py {args.command}: {e}", file=sys.stderr)
        return EXIT_FAIL


if __name__ == "__main__":
    sys.exit(main())
