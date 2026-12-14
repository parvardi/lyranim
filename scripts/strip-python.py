"""Compact a Python module for the npm tarball without changing its code.

    python3 -I scripts/strip-python.py SOURCE OUTPUT

Removes docstrings, comments, blank lines and indentation width, working
on tokens so string literals stay byte-identical. Output is accepted only if
its AST equals the source AST with docstrings removed. The readable source
remains the one shipped to PyPI.
"""

import ast
import io
import sys
import tokenize

KEEP_FIRST = ("#!", "# -*-", "# vim:")


def docstring_nodes(tree):
    """(statement, owner) for every module, class and function docstring."""
    for node in ast.walk(tree):
        if isinstance(node, (ast.Module, ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef)):
            body = node.body
            if body and isinstance(body[0], ast.Expr) and isinstance(body[0].value, ast.Constant) and isinstance(body[0].value.value, str):
                yield body[0], node


def without_docstrings(tree):
    for stmt, owner in list(docstring_nodes(tree)):
        owner.body.remove(stmt)
        if not owner.body:
            owner.body.append(ast.Pass())
    return tree


def strip(source):
    tree = ast.parse(source)
    lines = source.splitlines(keepends=True)
    drop = set()  # 1-based physical lines removed entirely
    pass_at = {}  # line -> indentation for a docstring that was a whole body
    for stmt, owner in docstring_nodes(tree):
        first, last = stmt.lineno, stmt.end_lineno
        # Only remove docstrings that own their lines (the usual layout).
        if lines[first - 1][: stmt.col_offset].strip() or lines[last - 1][stmt.end_col_offset :].strip():
            raise SystemExit(f"strip-python: docstring at line {first} shares its line")
        drop.update(range(first, last + 1))
        if len(owner.body) == 1:
            pass_at[first] = stmt.col_offset

    tokens = list(tokenize.generate_tokens(io.StringIO(source).readline))
    comments = {}  # line -> column where a comment starts
    in_string = set()  # lines 2.. of multi-line string tokens: copied verbatim
    opens_string = set()  # first line of a multi-line string: keep its tail
    logical_start = set()  # physical lines that begin a logical line
    new_logical = True
    for tok in tokens:
        kind, (srow, scol), (erow, _ecol) = tok.type, tok.start, tok.end
        if kind == tokenize.COMMENT:
            if not (srow == 1 and tok.string.startswith(KEEP_FIRST)):
                comments[srow] = scol
            continue
        if kind in (tokenize.NL, tokenize.INDENT, tokenize.DEDENT, tokenize.ENCODING):
            continue
        if kind == tokenize.NEWLINE:
            new_logical = True
            continue
        if new_logical and kind != tokenize.ENDMARKER:
            logical_start.add(srow)
            new_logical = False
        if erow > srow:
            opens_string.add(srow)
            in_string.update(range(srow + 1, erow + 1))

    # Map each indentation width in use to its nesting depth.
    widths = sorted({len(lines[n - 1]) - len(lines[n - 1].lstrip(" ")) for n in logical_start if n not in drop})
    depth = {w: i for i, w in enumerate(widths)}

    out = []
    for n, line in enumerate(lines, 1):
        if n in pass_at:
            out.append(" " * depth[pass_at[n]] + "pass\n")
            continue
        if n in drop:
            continue
        if n in in_string:
            # Inside a multi-line literal (or its closing line): keep the
            # bytes, but a comment can still follow the closing quotes.
            out.append(line[: comments[n]].rstrip() + "\n" if n in comments else line)
            continue
        body = line[: comments[n]] if n in comments else line
        # Trailing spaces may belong to a string that continues on the next line.
        body = body.rstrip("\r\n") if n in opens_string else body.rstrip()
        if not body.strip():
            continue
        stripped = body.lstrip(" ")
        if n in logical_start:
            body = " " * depth[len(body) - len(stripped)] + stripped
        else:
            # Continuation (brackets or backslash): one space separates tokens.
            body = " " + stripped
        out.append(body + "\n")
    return "".join(out)


def main():
    src_path, out_path = sys.argv[1:3]
    with open(src_path, encoding="utf-8") as f:
        source = f.read()
    compact = strip(source)
    want = ast.dump(without_docstrings(ast.parse(source)))
    if ast.dump(ast.parse(compact)) != want:
        raise SystemExit("strip-python: compacted module differs from its source")
    with open(out_path, "w", encoding="utf-8", newline="\n") as f:
        f.write(compact)


if __name__ == "__main__":
    main()
