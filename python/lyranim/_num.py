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


def numeric_text(value):
    """Shortest-round-trip digits with ECMAScript exponent cutoffs."""
    from decimal import Decimal

    if not value:
        return "0"
    v = float(value)
    if abs(v) >= 1e21 or abs(v) < 1e-6:
        mantissa, exponent = repr(v).split("e")
        return mantissa + "e" + format(int(exponent), "+d")
    if v == int(v) and abs(v) < 2**53:
        return str(int(v))
    return format(Decimal(repr(v)), "f").removesuffix(".0")
