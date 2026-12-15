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


def docstring_nodes(tree):
    """(statement, owner) for every module, class and function docstring."""
    for node in ast.walk(tree):
        if isinstance(node, (ast.Module, ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef)):
            body = node.body
            if (
                body
                and isinstance(body[0], ast.Expr)
                and isinstance(body[0].value, ast.Constant)
                and isinstance(body[0].value.value, str)
            ):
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

    # Erase separators except between words or after a number (an
    # attribute's dot must stay separate from the decimal point). Preserve
    # every literal verbatim. Python 3.12 tokenizes f-strings in pieces,
    # while earlier versions return the original token as a whole.
    fstring = getattr(tokenize, "FSTRING_START", None)
    finish = getattr(tokenize, "FSTRING_END", None)
    depth, level, out = 0, 0, []
    fresh = True
    body = "".join(
        (line[: len(line) - len(line.lstrip())] + "pass\n" if i in pass_at else "" if i in drop else line)
        for i, line in enumerate(lines, 1)
    )
    for token in tokenize.generate_tokens(io.StringIO(body).readline):
        kind, word = token.type, token.string
        if kind == fstring:
            if not level:
                start = token.start
            level += 1
        if kind == finish:
            level -= 1
            if not level:
                if token.end[0] != start[0]:
                    raise SystemExit("strip-python: unexpected multiline f-string")
                word = token.line[start[1] : token.end[1]]
        if level or kind in (tokenize.COMMENT, tokenize.NL, tokenize.ENDMARKER):
            continue
        if kind == tokenize.INDENT:
            depth += 1
        elif kind == tokenize.DEDENT:
            depth -= 1
        elif kind == tokenize.NEWLINE:
            fresh = True
            out.append("\n")
        else:
            if fresh:
                out.append(" " * depth)
            elif (out[-1][-1].isalnum() or out[-1][-1] in "_.") and (word[0].isalnum() or word[0] == "_"):
                out.append(" ")
            elif out[-1][-1].isdigit() and word[0] == ".":
                out.append(" ")
            fresh = False
            out.append(word)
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
