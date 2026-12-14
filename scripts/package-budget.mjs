// Gzipped npm tarball budget, in bytes, shared by every pack gate.
//
// 2.2.0 raised it from 195,000. `lyranim from-manim` now ships the full
// ManimCE translator (dist/manim.py, the PyPI translator compacted by
// scripts/strip-python.py), which costs about 32 kB in the tarball where
// the earlier 11 kB literal importer cost about 3.5 kB. The rest of the
// package packs to about 182 kB. Measured on 2026-12-14: 214,465 bytes.
export const PACKAGE_BUDGET = 220000
