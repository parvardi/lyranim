"""Pure-Python numerics that bake scientific models into inert tape data.

These ports follow ``src/science/ode.ts``, ``src/science/phase.ts`` and
``src/science/crystals.ts`` step for step so that a Python notebook and the
browser agree on the same orbit to within the stated tolerances. Nothing here
is sent to the browser as code: callables are sampled in Python and only the
numbers cross the data boundary.
"""

from __future__ import annotations

import bisect
import math
from dataclasses import dataclass, field
from typing import Any, Callable, Dict, List, Mapping, Optional, Sequence, Tuple

from ._num import total

__all__ = [
    "RK45Result",
    "rk45",
    "lorenz",
    "pendulum",
    "lotka_volterra",
    "van_der_pol",
    "ODE_SYSTEMS",
    "sample_phase_field",
    "lattice_basis",
    "fractional_to_cartesian",
    "crystal_structure",
    "cubic_perovskite",
    "eigen2",
    "mat2_apply",
]

Vector = List[float]
Derivative = Callable[[float, Sequence[float]], Sequence[float]]

_NODES = (1 / 5, 3 / 10, 4 / 5, 8 / 9, 1, 1)
_ROWS = (
    (1 / 5,),
    (3 / 40, 9 / 40),
    (44 / 45, -56 / 15, 32 / 9),
    (19372 / 6561, -25360 / 2187, 64448 / 6561, -212 / 729),
    (9017 / 3168, -355 / 33, 46732 / 5247, 49 / 176, -5103 / 18656),
    (35 / 384, 0, 500 / 1113, 125 / 192, -2187 / 6784, 11 / 84),
)
_ERROR = (71 / 57600, 0, -71 / 16695, 71 / 1920, -17253 / 339200, 22 / 525, -1 / 40)
# Shampine's fourth-order continuous extension of the Dormand–Prince pair.
_DENSE = (
    -12715105075 / 11282082432,
    0,
    87487479700 / 32700410799,
    -10690763975 / 1880347072,
    701980252875 / 199316789632,
    -1453857185 / 822651844,
    69997945 / 29380423,
)


def _finite(*xs: float) -> None:
    if not all(type(x) in (int, float) and math.isfinite(x) for x in xs):
        raise ValueError("Expected finite numbers")


def _clamp(x: float, lo: float, hi: float) -> float:
    return min(max(x, lo), hi)


# Seeds for m ** -0.2 at the geometric centre of each octave [2**(k-1), 2**k),
# that is 2 ** (0.1 - 0.2k), k = 0..4; within 7.2% of the root over the octave.
# Literals, not computed: the parser rounds them identically everywhere.
_ROOT_SEEDS = (1.0718, 0.933, 0.8123, 0.7071, 0.6156)


def _inverse_fifth_root(x: float) -> float:
    """``x ** -0.2`` for finite ``x > 0``, bit-identical on every platform.

    CPython hands ``**`` to the C library's ``pow``, which is not correctly
    rounded: glibc on x86_64 and Apple's libm on arm64 differ in the last bit
    for some inputs. One differing bit in a step-size factor changes every
    later step, and a chaotic system (Lorenz) amplifies that into a visibly
    different orbit. ``frexp``/``ldexp`` are exact and ``+ - * /`` are
    correctly rounded by IEEE 754, so this fixed Newton iteration is
    reproducible. It agrees with ``pow`` to a few ULP, far inside what the
    controller needs. (V8's ``Math.pow`` is a bundled fdlibm port, so the
    TypeScript twin is already platform-independent.)
    """
    m, e = math.frexp(x)  # x = m * 2**e, 0.5 <= m < 1, exact
    q, k = divmod(e, 5)  # floor division: 0 <= k < 5
    m = math.ldexp(m, k)  # x = m * 2**(5q), 0.5 <= m < 16, exact
    r = _ROOT_SEEDS[k]
    for _ in range(6):  # quadratic: 7% -> 1.5% -> 7e-4 -> 1e-6 -> 5e-12 -> ULPs
        r5 = r * r
        r5 = r5 * r5 * r
        r = r * (6 - m * r5) / 5
    return math.ldexp(r, -q)


@dataclass
class _Step:
    h: float
    delta: Vector
    left: Vector
    right: Vector
    correction: Vector


def _interpolate(y: Sequence[float], s: _Step, f: float) -> Vector:
    g = 1 - f
    return [
        v + f * (s.delta[i] + g * (s.left[i] + f * (s.right[i] + g * s.correction[i])))
        for i, v in enumerate(y)
    ]


@dataclass
class RK45Result:
    """Accepted steps of an adaptive Dormand–Prince 5(4) solve with dense output."""

    times: List[float]
    states: List[Vector]
    accepted: int
    rejected: int
    evaluations: int
    stopped: bool
    _steps: List[_Step] = field(repr=False, default_factory=list)

    def at(self, time: float) -> Vector:
        """Continuous (4th-order) state at ``time``, clamped to the solved span."""
        _finite(time)
        start, stop = self.times[0], self.times[-1]
        direction = 1 if stop >= start else -1
        if (time - start) * direction <= 0:
            return list(self.states[0])
        if (time - stop) * direction >= 0:
            return list(self.states[-1])
        keys = self.times if direction > 0 else [-t for t in self.times]
        i = bisect.bisect_right(keys, time * direction) - 1
        return _interpolate(self.states[i], self._steps[i], (time - self.times[i]) / self._steps[i].h)

    def sample(self, count: int) -> List[Vector]:
        """``count + 1`` states evenly spaced in time, endpoints included."""
        if type(count) is not int or not 1 <= count <= 100000:
            raise ValueError("Invalid subdivision count")
        a, b = self.times[0], self.times[-1]
        return [self.at(a + (b - a) * i / count) for i in range(count + 1)]


def rk45(
    f: Derivative,
    initial: Sequence[float],
    span: float | Tuple[float, float],
    *,
    rtol: float = 1e-7,
    atol: float = 1e-9,
    min_step: float = 0,
    max_step: Optional[float] = None,
    initial_step: Optional[float] = None,
    max_steps: int = 100000,
    event: Optional[Callable[[float, Sequence[float]], float]] = None,
) -> RK45Result:
    """Adaptive nonstiff IVP integrator matching ``rk45Trajectory`` in TypeScript.

    Internal steps depend on the tolerances alone, so sampling more frames never
    changes an orbit. ``event`` stops at its first sign change.
    """
    start, end = (0.0, float(span)) if not isinstance(span, (tuple, list)) else span
    rng = abs(end - start)
    direction = (end > start) - (end < start)
    max_step = (rng or 1) if max_step is None else max_step
    initial_step = min(max_step, (rng or 1) / 64) if initial_step is None else initial_step
    y = [float(v) for v in initial]
    n = len(y)
    if not n or n > 512:
        raise ValueError("Invalid state dimension")
    _finite(start, end, rng, rtol, atol, min_step, max_step, initial_step, *y)
    if (
        rtol < 0
        or atol <= 0
        or min_step < 0
        or max_step <= 0
        or min_step > max_step
        or initial_step <= 0
        or type(max_steps) is not int
        or not 0 < max_steps <= 1000000
    ):
        raise ValueError("Invalid RK45 controls")
    times, states = [start], [y]
    steps: List[_Step] = []
    t, size = start, _clamp(initial_step, min_step, max_step)
    rejected = evaluations = 0
    stopped = retry = False

    def ev(time: float, p: Sequence[float]) -> Vector:
        nonlocal evaluations
        v = list(f(time, list(p)))
        evaluations += 1
        if len(v) != n or not all(type(x) in (int, float) and math.isfinite(x) for x in v):
            raise ValueError("Invalid derivative")
        return [float(x) for x in v]

    def value(time: float, z: Sequence[float]) -> float:
        v = event(time, list(z)) if event else 1
        _finite(v)
        return v

    first = ev(t, y) if direction else []
    last = value(t, y)
    while (end - t) * direction > 0:
        if len(steps) + rejected >= max_steps or len(steps) * n >= 2000000:
            raise ValueError("RK45 step budget exceeded")
        final = size >= abs(end - t)
        h = end - t if final else direction * size
        if t + h == t or (not final and size < min_step):
            raise ValueError("RK45 cannot achieve tolerance")
        slopes = [first]

        def combine(coeff: Sequence[float], i: int) -> float:
            return h * total(c * slopes[j][i] for j, c in enumerate(coeff))

        nxt = y
        for j in range(6):
            nxt = [v + combine(_ROWS[j], i) for i, v in enumerate(y)]
            slopes.append(ev(t + h * _NODES[j], nxt))
        scaled = [combine(_ERROR, i) / (atol + rtol * max(abs(y[i]), abs(nxt[i]))) for i in range(n)]
        sq = total(s * s for s in scaled)  # not ** 2: that is libm pow in CPython
        ratio = math.sqrt(sq / n)  # sqrt is correctly rounded by IEEE 754
        if not math.isfinite(ratio) or not all(math.isfinite(v) for v in nxt):
            raise ValueError("Non-finite RK45 step")
        factor = _clamp(0.9 * _inverse_fifth_root(ratio) if ratio else 8, 0.2, 1 if retry else 8)
        if ratio > 1:
            rejected += 1
            if abs(h) <= min_step:
                raise ValueError("RK45 minimum step reached")
            size = max(min_step, abs(h) * factor)
            retry = True
            continue
        delta = [nxt[i] - v for i, v in enumerate(y)]
        left = [h * slopes[0][i] - d for i, d in enumerate(delta)]
        right = [d - h * slopes[6][i] - left[i] for i, d in enumerate(delta)]
        step = _Step(h, delta, left, right, [combine(_DENSE, i) for i in range(n)])
        time = end if final else t + h
        v = value(time, nxt)
        if event and last != 0 and (v == 0 or (v < 0) != (last < 0)):
            lo, hi = 0.0, 1.0
            for _ in range(54):
                d = (lo + hi) / 2
                z = value(t + d * h, _interpolate(y, step, d))
                if z == 0:
                    lo = hi = d
                    break
                if (z < 0) == (last < 0):
                    lo = d
                else:
                    hi = d
            k = (lo + hi) / 2
            time = t + k * h
            nxt = _interpolate(y, step, k)
            stopped = True
        steps.append(step)
        times.append(time)
        states.append(nxt)
        if stopped:
            break
        t, y, first, last = time, nxt, slopes[6], v
        size = _clamp(abs(h) * factor, min_step, max_step)
        retry = False
    return RK45Result(times, states, len(steps), rejected, evaluations, stopped, steps)


def lorenz(_t, s, sigma=10.0, rho=28.0, beta=8 / 3):
    x, y, z = s
    return [sigma * (y - x), x * (rho - z) - y, x * y - beta * z]


def pendulum(_t, s, g_over_l=1.0, damping=0.0):
    angle, v = s
    return [v, -g_over_l * math.sin(angle) - damping * v]


def lotka_volterra(_t, s, alpha=1.5, beta=1.0, delta=1.0, gamma=3.0):
    x, y = s
    return [x * (alpha - beta * y), y * (delta * x - gamma)]


def van_der_pol(_t, s, mu=1.0):
    x, v = s
    return [v, mu * (1 - x * x) * v - x]


#: Tape system names and their Python right-hand sides.
ODE_SYSTEMS: Dict[str, Derivative] = {
    "lorenz": lorenz,
    "pendulum": pendulum,
    "lotkaVolterra": lotka_volterra,
    "vanDerPol": van_der_pol,
}


def sample_phase_field(
    fn: Callable[[Tuple[float, float]], Sequence[float]],
    bounds: Sequence[float],
    n: int = 24,
    m: Optional[int] = None,
) -> Dict[str, object]:
    """Bake an autonomous planar field into a tape ``PhaseField``.

    Matches ``samplePhaseField``: ``m + 1`` rows advance along positive y and
    each holds ``n + 1`` vectors. The browser interpolates bilinearly.
    """
    m = n if m is None else m
    left, right, bottom, top = bounds
    _finite(left, right, bottom, top)
    if not (left < right and bottom < top and type(n) is int and type(m) is int and 1 <= n <= 128 and 1 <= m <= 128):
        raise ValueError("Invalid phase lattice")
    rows = []
    for j in range(m + 1):
        y = bottom + (top - bottom) * j / m
        row = []
        for i in range(n + 1):
            x = left + (right - left) * i / n
            w = [float(c) for c in fn((x, y))]
            if len(w) != 2:
                raise ValueError("A phase field returns two components")
            _finite(*w)
            row.append(w)
        rows.append(row)
    return {"bounds": [left, right, bottom, top], "vectors": rows}


def lattice_basis(lengths: Sequence[float], angles: Sequence[float] = (90, 90, 90)) -> List[List[float]]:
    """Cell vectors from lengths (Å) and angles (degrees), like ``latticeBasis``."""
    a, b, c = lengths
    _finite(a, b, c, *angles)
    if min(a, b, c) <= 0 or any(v <= 0 or v >= 180 for v in angles):
        raise ValueError("Invalid unit cell")
    alpha, beta, gamma = (math.radians(v) for v in angles)
    x = math.cos(beta)
    y = (math.cos(alpha) - x * math.cos(gamma)) / math.sin(gamma)
    z = 1 - x * x - y * y
    if z <= 1e-14:
        raise ValueError("Impossible lattice angles")
    return [
        [a, 0.0, 0.0],
        [b * math.cos(gamma), b * math.sin(gamma), 0.0],
        [c * x, c * y, c * math.sqrt(z)],
    ]


def fractional_to_cartesian(basis: Sequence[Sequence[float]], f: Sequence[float]) -> List[float]:
    return [total(basis[k][i] * f[k] for k in range(3)) for i in range(3)]


def crystal_structure(
    basis: Sequence[Sequence[float]],
    sites: Sequence[Mapping[str, Any]],
    bonds: Sequence[Tuple[int, int]] = (),
    *,
    name: Optional[str] = None,
) -> Dict[str, object]:
    """A ``Structure`` with Cartesian atom positions from fractional sites.

    Bonds are taken as given (``bondSource: "explicit"``) or omitted
    (``"none"``). Python does not estimate covalent bonds: pass the bonds you
    mean, so a model never shows inferred chemistry as measured data.
    """
    atoms = []
    for s in sites:
        frac = [float(v) for v in s["fractional"]]
        atom: Dict[str, object] = {
            "element": s["element"],
            "position": fractional_to_cartesian(basis, frac),
            "fractional": frac,
        }
        for key in ("label", "occupancy"):
            if key in s:
                atom[key] = s[key]
        atoms.append(atom)
    out: Dict[str, object] = {
        "atoms": atoms,
        "bonds": [list(b) for b in bonds],
        "basis": [list(map(float, v)) for v in basis],
        "bondSource": "explicit" if bonds else "none",
    }
    if name:
        out["name"] = name
    return out


def cubic_perovskite(a: float = 4.0, A: str = "Ca", B: str = "Ti", X: str = "O") -> Dict[str, object]:
    """Ideal cubic ABO3 cell. The default 4 Å edge is illustrative, not measured."""
    sites = [
        {"element": A, "fractional": [0, 0, 0]},
        {"element": B, "fractional": [0.5, 0.5, 0.5]},
        {"element": X, "fractional": [0.5, 0.5, 0]},
        {"element": X, "fractional": [0.5, 0, 0.5]},
        {"element": X, "fractional": [0, 0.5, 0.5]},
    ]
    return crystal_structure(
        lattice_basis([a, a, a]),
        sites,
        bonds=[(1, 2), (1, 3), (1, 4)],
        name=f"{A}{B}{X}3 (ideal cubic)",
    )


def mat2_apply(m: Sequence[Sequence[float]], p: Sequence[float]) -> List[float]:
    """Apply a row-major 2x2 matrix to a column vector."""
    return [m[0][0] * p[0] + m[0][1] * p[1], m[1][0] * p[0] + m[1][1] * p[1]]


def eigen2(m: Sequence[Sequence[float]]) -> List[complex]:
    """Both eigenvalues of a 2x2 matrix, as complex numbers, larger real part first."""
    (a, b), (c, d) = m
    tr, det = a + d, a * d - b * c
    disc = complex(tr * tr / 4 - det) ** 0.5
    pair = [tr / 2 + disc, tr / 2 - disc]
    return sorted(pair, key=lambda z: (-z.real, -z.imag))
