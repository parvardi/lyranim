// Gzipped npm tarball budget, in bytes, shared by every pack gate.
//
// 2.2.0 raised it from 195,000. `lyranim from-manim` now ships the full
// ManimCE translator (dist/manim.py, the PyPI translator compacted by
// scripts/strip-python.py), which costs about 32 kB in the tarball where
// the earlier 11 kB literal importer cost about 3.5 kB. The rest of the
// package packs to about 182 kB. Measured on 2026-12-14: 214,465 bytes.
// 2.3.0 keeps the same limit. The AST-checked translator now ships in
// dist/manim.py.bin and is decompressed only for the from-manim command.
// dist/commands.bin holds the CLI and the five static Studio files.
// The verified distribution re-encodes npm's exact tar stream with Zopfli.
// Always measure the delivered .tgz, including all headers and file contents.
export const PACKAGE_BUDGET = 220000
