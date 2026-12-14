"""Left-to-right float accumulation, as JavaScript and Python < 3.12 do it.

Python 3.12 made ``sum()`` of floats compensated (Neumaier). That changes the
last bits of results, which a chaotic system such as Lorenz amplifies into a
different orbit. Numerics that feed tapes use :func:`total` so results match
the TypeScript engine and are identical on every supported Python version.
"""


def total(values, start=0.0):
    acc = start
    for v in values:
        acc += v
    return acc
