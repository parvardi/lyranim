"""Generate and execute the Lyranim showcase notebooks.

    python3 examples/notebooks/build_notebooks.py            # write + execute all
    python3 examples/notebooks/build_notebooks.py --no-exec  # write sources only

Execution needs ``nbclient``, ``nbformat`` and ``ipykernel`` (not runtime
dependencies of lyranim). The kernel imports lyranim from ``python/`` in this
checkout. Every notebook ends with the expression ``scene`` so its last output
holds the player HTML and the tape JSON that ``python/tests/test_notebooks.py``
validates.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import textwrap
from pathlib import Path

HERE = Path(__file__).resolve().parent
PYTHON = HERE.parents[1] / "python"

SETUP = """\
# In Colab or a fresh environment run:  %pip install lyranim
import math
import lyranim
from lyranim import Scene, Axes, models, science
print("lyranim", lyranim.__version__)"""


def md(text):
    return ("markdown", textwrap.dedent(text).strip())


def code(text):
    return ("code", textwrap.dedent(text).strip())


NOTEBOOKS = []


def notebook(slug, title, *cells):
    NOTEBOOKS.append((slug, title, [md(f"# {title}"), *cells]))


# ---------------------------------------------------------------- geometry
notebook(
    "01-nine-point-circle",
    "Olympiad geometry: the nine-point circle",
    md(
        r"""
        For any triangle the feet of the three altitudes, the midpoints of the three sides and the
        midpoints of the segments from each vertex to the orthocentre $H$ lie on one circle. Its centre
        $N$ is the midpoint of $OH$ (with $O$ the circumcentre) and its radius is $R/2$.

        Below we **check** this numerically for one triangle (a check, not a proof), then display the
        browser's `triangle` model, whose vertices $A$, $B$, $C$ are draggable: the construction is
        recomputed on every drag.
        """
    ),
    code(SETUP),
    code(
        """
        def sub(p, q): return (p[0] - q[0], p[1] - q[1])
        def mid(p, q): return ((p[0] + q[0]) / 2, (p[1] + q[1]) / 2)
        def circumcenter(a, b, c):
            d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]))
            ux = sum((p[0] ** 2 + p[1] ** 2) * (q[1] - r[1]) for p, q, r in ((a, b, c), (b, c, a), (c, a, b))) / d
            uy = sum((p[0] ** 2 + p[1] ** 2) * (r[0] - q[0]) for p, q, r in ((a, b, c), (b, c, a), (c, a, b))) / d
            return (ux, uy)
        def foot(p, a, b):
            d = sub(b, a); t = ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / (d[0] ** 2 + d[1] ** 2)
            return (a[0] + t * d[0], a[1] + t * d[1])

        A, B, C = (300, 400), (690, 420), (430, 150)
        O = circumcenter(A, B, C)
        H = (A[0] + B[0] + C[0] - 2 * O[0], A[1] + B[1] + C[1] - 2 * O[1])   # Euler: H = A + B + C - 2O
        N = mid(O, H)
        R = math.dist(O, A)
        nine = [foot(A, B, C), foot(B, C, A), foot(C, A, B), mid(B, C), mid(C, A), mid(A, B), mid(A, H), mid(B, H), mid(C, H)]
        worst = max(abs(math.dist(N, p) - R / 2) for p in nine)
        print(f"R = {R:.3f} px, max |NP - R/2| over the nine points = {worst:.2e} px")
        assert worst < 1e-9
        """
    ),
    code(
        """
        scene = (Scene("Nine-point circle", theme="warm-monograph")
                 .text("Drag A, B or C", at=(480, 36), size=17, color="muted", duration=0.4)
                 .model(models.triangle([A, B, C], staged=True), center=(480, 500), scale=1, duration=8))
        scene.validate()
        scene
        """
    ),
)

notebook(
    "02-incircle-tangent-lengths",
    "Olympiad geometry: incircle and tangent lengths",
    md(
        r"""
        With semiperimeter $s$, the incircle touches $BC$ at distance $s-b$ from $B$ and $s-c$ from $C$
        (and cyclically). The incentre is $I = (aA + bB + cC)/(a+b+c)$ and the inradius is
        $r = [ABC]/s$. We compute the construction in Python, verify the tangency numerically and
        export the final frame as standalone TikZ.
        """
    ),
    code(SETUP),
    code(
        """
        A, B, C = (250, 430), (720, 430), (410, 130)
        a, b, c = math.dist(B, C), math.dist(C, A), math.dist(A, B)
        s = (a + b + c) / 2
        area = abs((B[0] - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (B[1] - A[1])) / 2
        I = tuple((a * A[k] + b * B[k] + c * C[k]) / (a + b + c) for k in range(2))
        r = area / s
        def toward(p, q, d):
            L = math.dist(p, q); return (p[0] + (q[0] - p[0]) * d / L, p[1] + (q[1] - p[1]) * d / L)
        D, E, F = toward(B, C, s - b), toward(C, A, s - c), toward(A, B, s - a)
        for name, P in zip("DEF", (D, E, F)):
            print(f"|I{name}| - r = {math.dist(I, P) - r:+.2e}")
            assert abs(math.dist(I, P) - r) < 1e-9
        """
    ),
    code(
        """
        scene = (Scene("Incircle", theme="warm-monograph")
                 .polygon([A, B, C], name="tri", color="ink", width=2.5)
                 .circle(I, r, name="incircle", color="cyan", width=2.5, duration=1.5)
                 .dot(I, name="I", color="cyan", duration=0.3))
        for name, P in zip("DEF", (D, E, F)):
            scene.dot(P, name=name, color="amber", duration=0.25).line(I, P, color="muted", width=1.2, dash="4 5", duration=0.3)
        for name, P in zip("ABC", (A, B, C)):
            scene.label(name, (P[0] + (P[0] - I[0]) * 0.12, P[1] + (P[1] - I[1]) * 0.12))
        scene.tex(r"BD = s-b,\\quad CD = s-c", at=(480, 490), size=26, name="lengths")
        scene.validate()
        print(scene.to_tikz().splitlines()[0])
        print(len(scene.to_tikz().splitlines()), "lines of TikZ")
        scene
        """
    ),
)

notebook(
    "03-ptolemy-slider",
    "Olympiad geometry: Ptolemy's theorem with a slider",
    md(
        r"""
        For a cyclic quadrilateral $ABCD$, Ptolemy's theorem states
        $AC\cdot BD = AB\cdot CD + BC\cdot DA$. Here $D$ runs along the arc and a slider scrubs it.
        Each keyframe is computed in Python (`animate_value`): the tape stores only numbers.
        The live readout shows both sides agreeing for every position (an illustration; the
        identity itself is classical).
        """
    ),
    code(SETUP),
    code(
        """
        O, R = (480, 285), 190
        def on_circle(deg):
            t = math.radians(deg); return (O[0] + R * math.cos(t), O[1] - R * math.sin(t))
        A, B, C = on_circle(200), on_circle(320), on_circle(30)

        def frame(theta):
            D = on_circle(theta)
            d = lambda p, q: math.dist(p, q) / R
            lhs, rhs = d(A, C) * d(B, D), d(A, B) * d(C, D) + d(B, C) * d(D, A)
            return [
                {"kind": "path", "points": [list(A), list(B), list(C), list(D)], "closed": True, "color": "cyan", "width": 2.5},
                {"kind": "path", "points": [list(A), list(C)], "color": "amber", "width": 2},
                {"kind": "path", "points": [list(B), list(D)], "color": "amber", "width": 2},
                {"kind": "dot", "at": list(D), "radius": 7, "color": "coral"},
                {"kind": "tex", "value": f"AC\\\\cdot BD = {lhs:.4f}", "at": [800, 230], "size": 22},
                {"kind": "tex", "value": f"AB\\\\cdot CD + BC\\\\cdot DA = {rhs:.4f}", "at": [800, 270], "size": 22},
            ]

        worst = 0
        for k in range(61):
            th = 60 + 110 * k / 60
            D = on_circle(th)
            lhs = math.dist(A, C) * math.dist(B, D)
            rhs = math.dist(A, B) * math.dist(C, D) + math.dist(B, C) * math.dist(D, A)
            worst = max(worst, abs(lhs - rhs) / lhs)
        print(f"max relative gap over 61 positions: {worst:.1e}")
        assert worst < 1e-12
        """
    ),
    code(
        """
        scene = (Scene("Ptolemy", theme="obsidian-cinema")
                 .circle(O, R, color="muted", width=1.5, duration=0.8)
                 .slider("theta", 60, 170, value=100, step=1, label="angle of D (degrees)")
                 .animate_value(frame, 60, 170, frames=55, slider="theta", range=(60, 170), duration=4))
        for name, P in zip("ABC", (A, B, C)):
            scene.dot(P, name=name, duration=0.2).label(name, (P[0] + (P[0] - O[0]) * 0.1, P[1] + (P[1] - O[1]) * 0.1))
        scene.validate()
        scene
        """
    ),
)

# -------------------------------------------------------- number theory
notebook(
    "04-dirichlet-phasors",
    "Analytic number theory: Dirichlet phasors",
    md(
        r"""
        The partial sums of $\eta(s) = \sum_{n\ge1} (-1)^{n-1} n^{-s}$ at $s = \tfrac12 + it$ are drawn
        head to tail: term $n$ is a vector of length $n^{-1/2}$ turned by $-t\log n$. As $t$ sweeps,
        the chain's endpoint passes close to the origin near the first zeta zero
        $t \approx 14.1347$ (since $\eta(s) = (1-2^{1-s})\zeta(s)$).

        **Provenance:** the animation illustrates partial sums; it does not verify a zero. The
        numerical check below uses the averaged partial sum (a simple acceleration), with its
        tolerance stated.
        """
    ),
    code(SETUP),
    code(
        """
        def eta_partial(sigma, t, N):
            z = 0j
            for n in range(1, N + 1):
                z += (-1) ** (n - 1) * n ** (-complex(sigma, t))
            return z
        def eta_averaged(sigma, t, N):
            return (eta_partial(sigma, t, N) + eta_partial(sigma, t, N + 1)) / 2
        for t in (10.0, 14.134725, 18.0):
            print(f"t = {t:9.6f}   |eta_avg| = {abs(eta_averaged(0.5, t, 4000)):.5f}")
        assert abs(eta_averaged(0.5, 14.134725, 4000)) < 1e-3
        """
    ),
    code(
        """
        scene = (Scene("Dirichlet phasors", theme="obsidian-cinema")
                 .tex(r"\\eta(\\tfrac12+it)=\\sum_{n\\ge1}\\frac{(-1)^{n-1}}{n^{1/2+it}}", at=(480, 40), size=28, duration=0.8)
                 .slider("t", 0, 30, value=14.1347, step=0.0001, label="t")
                 .model(models.phasors(0.5, 120, alternating=True, trail=True, readout=(720, 500)),
                        center=(420, 300), scale=160, duration=10, slider="t", range=(0, 30)))
        scene.validate()
        scene
        """
    ),
)

notebook(
    "05-perron-contour-shift",
    "Analytic number theory: shifting a Perron contour",
    md(
        r"""
        Perron's formula writes $\sum_{n\le x} 1 = \frac{1}{2\pi i}\int_{(2)} \zeta(s)\,\frac{x^s}{s}\,ds$
        for non-integer $x > 0$. Moving the line of integration left past $s=1$ and $s=0$ collects the
        residues $x$ and $\zeta(0)=-\tfrac12$:
        $\lfloor x\rfloor = x - \tfrac12 + \frac{1}{2\pi i}\int_{\mathcal C'}\zeta(s)\,\frac{x^s}{s}\,ds$.

        **Limits:** the picture shows the bookkeeping of residues. Truncating at height $T$ and
        controlling the horizontal segments and the remaining integral is the analytic work it
        does not do. The narration track is exported as WebVTT with `@cue` anchors.
        """
    ),
    code(SETUP),
    code(
        """
        for x in (2.5, 7.25, 10.9):
            print(f"x = {x:5}: floor(x) - (x - 1/2) = {math.floor(x) - (x - 0.5):+.2f}  (the remaining integral)")
        ax = Axes((-2.5, 3), (-4, 4), at=(90, 70), size=(560, 420))
        strip = [ax.c2p(0, -4), ax.c2p(1, -4), ax.c2p(1, 4), ax.c2p(0, 4)]
        line = [ax.c2p(2, -3.5), ax.c2p(2, 3.5)]
        shifted = [ax.c2p(2, -3.5), ax.c2p(-0.5, -3.5), ax.c2p(-0.5, 3.5), ax.c2p(2, 3.5)]
        """
    ),
    code(
        """
        scene = Scene("Perron contour shift").add(ax.items(x_label=r"\\sigma", y_label="t"), advance=False)
        scene.polygon(strip, color="violet", fill="violet", fillOpacity=0.12, width=0, duration=0.6)
        scene.line(ax.c2p(0.5, -4), ax.c2p(0.5, 4), color="violet", dash="5 6", width=1.4, duration=0.5)
        scene.dot(ax.c2p(1, 0), name="pole", color="coral", radius=7).dot(ax.c2p(0, 0), name="zero", color="amber", radius=6)
        scene.narrate("Start on the line sigma equals two.", 2.2, cue="line")
        scene.path(line, name="contour", color="cyan", width=3, arrow=True, duration=1.5)
        scene.tex(r"\\sum_{n\\le x}1=\\frac{1}{2\\pi i}\\int_{(2)}\\zeta(s)\\frac{x^s}{s}\\,ds", at=(800, 120), size=24, name="perron")
        scene.wait(0.5).narrate("Shift left, past the pole at one and the point zero.", 2.6, cue="shift")
        scene.morph("contour", [shifted], duration=2.5)
        scene.indicate("pole").indicate("zero")
        scene.narrate("Each crossing leaves a residue behind.", 2.0, cue="residues")
        scene.tex(r"\\operatorname{Res}_{s=1}=x,\\quad \\operatorname{Res}_{s=0}=\\zeta(0)=-\\tfrac12", at=(800, 205), size=22, name="res")
        scene.tex(r"\\lfloor x\\rfloor = x-\\tfrac12+\\frac{1}{2\\pi i}\\int_{\\mathcal C'}\\zeta(s)\\frac{x^s}{s}\\,ds", at=(800, 380), size=22, color="amber", name="result")
        scene.validate()
        print(scene.to_webvtt())
        scene
        """
    ),
)

notebook(
    "06-prime-counting",
    "Analytic number theory: counting primes against li(x)",
    md(
        r"""
        $\pi(x)$ below is **counted exactly** with a sieve (data). The logarithmic integral
        $\operatorname{li}(x) = \gamma + \log\log x + \sum_{k\ge1} \frac{(\log x)^k}{k\cdot k!}$ and
        $x/\log x$ are **models** from the prime number theorem. They are drawn in different colours
        and labelled as such.
        """
    ),
    code(SETUP),
    code(
        """
        N = 1000
        sieve = [True] * (N + 1); sieve[0] = sieve[1] = False
        for p in range(2, int(N ** 0.5) + 1):
            if sieve[p]:
                sieve[p * p :: p] = [False] * len(range(p * p, N + 1, p))
        primes = [p for p in range(N + 1) if sieve[p]]
        def li(x, terms=60):
            L = math.log(x); s, term = 0.0, 1.0
            for k in range(1, terms):
                term *= L / k; s += term / k
            return 0.5772156649015329 + math.log(L) + s
        print(f"pi(1000) = {len(primes)},  li(1000) = {li(1000):.2f},  1000/log 1000 = {1000 / math.log(1000):.2f}")
        assert len(primes) == 168
        """
    ),
    code(
        """
        ax = Axes((0, 1000), (0, 190), at=(90, 50), size=(780, 430))
        steps, count = [ax.c2p(2, 0)], 0
        for p in primes:
            steps += [ax.c2p(p, count), ax.c2p(p, count + 1)]
            count += 1
        steps.append(ax.c2p(1000, count))
        scene = (Scene("Prime counting", theme="warm-monograph")
                 .add(ax.items(x_label="x"), advance=False)
                 .path(steps, name="pi", color="ink", width=2, duration=3)
                 .path(ax.graph(li, (2.5, 1000), samples=300), name="li", color="coral", width=2, duration=2)
                 .path(ax.graph(lambda x: x / math.log(x), (2.5, 1000), samples=300), name="xlog", color="cyan", width=2, dash="6 5", duration=2)
                 .text("π(x): counted", at=(250, 120), color="ink", size=16)
                 .text("li(x): model", at=(250, 145), color="coral", size=16)
                 .text("x / log x: model", at=(250, 170), color="cyan", size=16))
        scene.validate()
        scene
        """
    ),
)

notebook(
    "07-euler-product",
    "Analytic number theory: the Euler product for ζ(2)",
    md(
        r"""
        A calculation chain records *why* each equality holds. The partial Euler products
        $\prod_{p\le P}(1-p^{-2})^{-1}$ are then computed and plotted against $\pi^2/6$.
        """
    ),
    code(SETUP),
    code(
        """
        from lyranim import CalcChainBoard
        primes = [p for p in range(2, 2000) if all(p % q for q in range(2, int(p ** 0.5) + 1))]
        partial, products = 1.0, []
        for p in primes:
            partial /= 1 - p ** -2
            products.append(partial)
        target = math.pi ** 2 / 6
        print(f"{len(primes)} primes below 2000: product = {products[-1]:.8f}, pi^2/6 = {target:.8f}, gap = {target - products[-1]:.2e}")
        assert 0 < target - products[-1] < 1e-3
        """
    ),
    code(
        """
        chain = CalcChainBoard(r"\\zeta(2)", [
            dict(at=1.0, relation="=", tex=r"\\sum_{n\\ge 1}\\frac{1}{n^{2}}", by="definition"),
            dict(at=2.0, relation="=", tex=r"\\prod_{p}\\Bigl(1-\\frac{1}{p^{2}}\\Bigr)^{-1}", by="unique factorisation"),
            dict(at=3.0, relation="=", tex=r"\\frac{\\pi^{2}}{6}", by="Basel problem (Euler, 1734)"),
        ], at=(60, 90), width=470, size=24)
        ax = Axes((0, len(primes)), (1.3, 1.7), at=(590, 80), size=(330, 380))
        scene = (Scene("Euler product")
                 .add(chain)
                 .add(ax.items(x_label=r"\\#p", start=3.4), advance=False)
                 .path([ax.c2p(i + 1, v) for i, v in enumerate(products)], color="amber", width=2, duration=2)
                 .line(ax.c2p(0, target), ax.c2p(len(primes), target), color="emerald", dash="5 5", width=1.5, duration=0.6)
                 .label(r"\\pi^2/6", (ax.c2p(len(primes), target)[0] - 30, ax.c2p(0, target)[1] - 18)))
        scene.validate()
        scene
        """
    ),
)

# ----------------------------------------------------------------- Lean 4
LEAN_AMGM = '''theorem two_mul_le_add_sq (a b : ℝ) : 2 * a * b ≤ a ^ 2 + b ^ 2 := by
  have h : 0 ≤ (a - b) ^ 2 := sq_nonneg (a - b)
  nlinarith [h]'''

notebook(
    "08-lean-goal-card",
    "Lean 4: a tactic proof as a goal card",
    md(
        """
        `ProofGoalCard` animates tactic states: hypotheses added by a tactic flash emerald and
        the goal rewrites in place. Each state links back to its Lean line with `lean_anchor`
        (UTF-16 offsets, as the browser counts them).

        **Provenance:** the states below were written by hand to mirror the proof; Lean was not
        run while building this notebook. Treat the card as a presentation of a proof, not as a
        machine check of it.
        """
    ),
    code(SETUP),
    code(
        f"""
        from lyranim import ProofGoalCard, lean_anchor
        lean = {LEAN_AMGM!r}
        states = [
            dict(at=0.0, tactic="intro", hypotheses=[r"a\\;b : \\mathbb{{R}}"], goal=r"2ab \\le a^2+b^2", **lean_anchor(lean, 1)),
            dict(at=2.0, tactic="have h := sq_nonneg (a - b)", hypotheses=[r"a\\;b : \\mathbb{{R}}", dict(name="h", tex=r"0 \\le (a-b)^2")],
                 goal=r"2ab \\le a^2+b^2", **lean_anchor(lean, 2)),
            dict(at=4.0, tactic="nlinarith [h]", goal=None, summary=r"\\checkmark", **lean_anchor(lean, 3)),
        ]
        print(states[1]["reason"]["lean"])
        print(states[1]["sourceSpan"])
        """
    ),
    code(
        """
        scene = (Scene("Goal card", theme="warm-monograph")
                 .narrate("We start from two real numbers.", 1.8, cue="intro")
                 .proof_goal_card(states, at=(160, 70), width=640, size=24))
        scene.wait(0.6)
        print(scene.to_webvtt())
        scene.validate()
        scene
        """
    ),
)

LEAN_CALC = '''example (a b : ℝ) : (a + b) ^ 2 ≥ 4 * a * b := by
  calc (a + b) ^ 2 = a ^ 2 + 2 * a * b + b ^ 2 := by ring
    _ = (a - b) ^ 2 + 4 * a * b := by ring
    _ ≥ 4 * a * b := by nlinarith [sq_nonneg (a - b)]'''

notebook(
    "09-lean-calc-chain",
    "Lean 4: a calc chain with source anchors",
    md(
        """
        Open with `TheoremStage`. The goal moves into a compact header as the givens fade.
        `CalcChainBoard` then lays out the relation column, right-hand sides and the
        justification for each step, linked to its Lean line. A bound step gets emerald rules.
        Each algebraic step is spot-checked numerically at fixed sample points before display.
        The seal marks the end of the calculation. A Lean check is separate. The last cell
        uses `render_poster_svg` (TypeScript `renderPosterSvg`) to select a card for this proof.
        """
    ),
    code(SETUP),
    code(
        f"""
        from lyranim import CalcChainBoard, lean_anchor
        lean = {LEAN_CALC!r}
        samples = [(-2.5, 1.25), (0.0, 3.0), (7.0, -4.5), (1e3, 1e3 + 1)]
        for a, b in samples:
            assert abs((a + b) ** 2 - (a * a + 2 * a * b + b * b)) <= 1e-9 * max(1, (a + b) ** 2)
            assert abs((a * a + 2 * a * b + b * b) - ((a - b) ** 2 + 4 * a * b)) <= 1e-9 * max(1, (a + b) ** 2)
            assert (a - b) ** 2 + 4 * a * b >= 4 * a * b
        print("all steps hold at", len(samples), "sample points")
        steps = [
            dict(at=4.6, relation="=", tex=r"a^2+2ab+b^2", by="ring", **lean_anchor(lean, 2)),
            dict(at=6.1, relation="=", tex=r"(a-b)^2+4ab", by="ring", **lean_anchor(lean, 3)),
            dict(at=7.6, relation="≥", tex=r"4ab", by="nlinarith [sq_nonneg (a - b)]", bound=True, **lean_anchor(lean, 4)),
        ]
        """
    ),
    code(
        """
        from xml.etree.ElementTree import fromstring
        scene = (Scene("A square gives the bound", source=lean,
                       metadata={"provenance": "Illustration of the supplied calculation. Lean verification is separate."})
                 .theorem_stage(badge="INEQUALITY  /  01", title="A square gives the bound",
                                givens=[r"a,b\\in\\mathbb{R}"], goal=r"(a+b)^2\\ge 4ab",
                                qed_seal={"at": 8.65}, **lean_anchor(lean, 1))
                 .calc_chain(r"(a+b)^2", steps, start=3.4, at=(100, 159), width=760, size=30, line_height=88)
                 .wait(0.85))
        poster = scene.render_poster_svg()
        card = fromstring(poster)
        assert float(card.attrib["data-time"]) >= 8.65 and card.attrib["data-issues"] == "0"
        print("SVG poster at", card.attrib["data-time"], "seconds")
        scene.validate()
        tikz = scene.to_tikz()
        print(tikz.splitlines()[0], "...", tikz.count("\\\\node"), "nodes in the final frame")
        scene
        """
    ),
)

notebook(
    "10-induction-tree",
    "Lean 4: an induction tree and its step",
    md(
        r"""
        `InductionTree` shows the shape of a proof by induction for
        $\sum_{k=1}^{n} k = \frac{n(n+1)}{2}$; a second block (page) carries the calculation of the
        inductive step. The identity is also checked for $n \le 500$.
        """
    ),
    code(SETUP),
    code(
        """
        from lyranim import InductionTree, CalcChainBoard
        assert all(sum(range(1, n + 1)) == n * (n + 1) // 2 for n in range(1, 501))
        tree = InductionTree(
            theorem=dict(tex=r"\\forall n\\ge1,\\ \\sum_{k=1}^{n}k=\\tfrac{n(n+1)}{2}"),
            base=dict(tex=r"n=1:\\ 1=\\tfrac{1\\cdot2}{2}", closed=True),
            step=dict(tex=r"P(n)\\Rightarrow P(n+1)"),
            hypothesis=dict(tex=r"\\text{IH: }\\sum_{k=1}^{n}k=\\tfrac{n(n+1)}{2}", closed=True),
            at=(60, 90), width=840, size=22,
        )
        step = CalcChainBoard(r"\\sum_{k=1}^{n+1}k", [
            dict(at=6.5, relation="=", tex=r"\\tfrac{n(n+1)}{2}+(n+1)", by="IH"),
            dict(at=7.5, relation="=", tex=r"\\tfrac{(n+1)(n+2)}{2}", by="ring"),
        ], at=(120, 160), width=700, size=30, start=5.6)
        """
    ),
    code(
        """
        scene = Scene("Induction", theme="warm-monograph").add(tree).wait(0.5).block("step", "Inductive step").add(step).wait(1)
        scene.validate()
        print([b["id"] for b in scene.to_dict()["blocks"]], scene.time)
        scene
        """
    ),
)

# ------------------------------------------------------------- dynamics
notebook(
    "11-lorenz-rk45",
    "Dynamical systems: the Lorenz attractor with RK45",
    md(
        r"""
        `science.rk45` is a step-for-step port of the browser's Dormand–Prince 5(4) integrator
        (same tableau, error control and dense output). The test suite pins its step counts to the
        TypeScript solver on this very system. Block 1 bakes a Python orbit into a path; block 2 hands the
        same system to the browser's `ode` model, whose seed is draggable.
        """
    ),
    code(SETUP),
    code(
        """
        orbit = science.rk45(science.lorenz, [1, 1, 1], 40)
        print(f"accepted {orbit.accepted} steps, rejected {orbit.rejected}, {orbit.evaluations} evaluations")
        print("state at t = 40:", [round(v, 4) for v in orbit.states[-1]])
        samples = orbit.sample(1600)
        ax = Axes((-25, 25), (0, 55), at=(180, 40), size=(600, 460))
        """
    ),
    code(
        """
        scene = (Scene("Lorenz")
                 .add(ax.items(x_label="x", y_label="z"), advance=False)
                 .narrate("Integrate the Lorenz system for forty time units.", 3, cue="orbit")
                 .path(ax.polyline([(p[0], p[2]) for p in samples]), name="orbit", color="amber", width=1.2, duration=6, ease="linear")
                 .block("live", "Drag the seed")
                 .model(models.ode("lorenz", [1, 1, 1], 30, handle="seed"), center=(480, 500), scale=8.5, duration=8))
        scene.validate()
        scene
        """
    ),
)

notebook(
    "12-pendulum-phase-portrait",
    "Dynamical systems: a damped pendulum's phase portrait",
    md(
        r"""
        The field $(\theta, \omega) \mapsto (\omega,\ -\sin\theta - 0.25\,\omega)$ is sampled in Python
        into a grid (`phase_portrait`); the browser interpolates it bilinearly and integrates from a
        draggable seed. Block 2 plots the energy $E = \tfrac12\omega^2 + 1 - \cos\theta$ along a
        Python RK45 orbit: it must decrease, and the code asserts it does.
        """
    ),
    code(SETUP),
    code(
        """
        damping = 0.25
        field = lambda p: (p[1], -math.sin(p[0]) - damping * p[1])
        spec = models.phase_portrait(field, [-3.5, 3.5, -3, 3], [2.8, 0], 20, resolution=28, handle="seed", color="amber")
        orbit = science.rk45(lambda t, y: field(y), [2.8, 0], 20)
        ts = [20 * i / 400 for i in range(401)]
        energy = [0.5 * w * w + 1 - math.cos(th) for th, w in (orbit.at(t) for t in ts)]
        assert all(b <= a + 1e-9 for a, b in zip(energy, energy[1:]))
        print(f"E(0) = {energy[0]:.4f}  ->  E(20) = {energy[-1]:.4f}")
        """
    ),
    code(
        """
        ax = Axes((0, 20), (0, 2.1), at=(110, 60), size=(740, 400))
        scene = (Scene("Damped pendulum", theme="warm-monograph")
                 .slider("progress", 0, 1, value=1, label="progress")
                 .model(spec, center=(480, 270), scale=70, duration=6, slider="progress")
                 .block("energy", "Energy decays")
                 .add(ax.items(x_label="t", y_label="E"), advance=False)
                 .path([ax.c2p(t, e) for t, e in zip(ts, energy)], color="coral", width=2.2, duration=3))
        scene.validate()
        scene
        """
    ),
)

notebook(
    "13-logistic-cobweb",
    "Dynamical systems: logistic map cobwebs",
    md(
        r"""
        For $x_{k+1} = r x_k(1-x_k)$ the fixed point $1-1/r$ is stable for $1<r<3$; a period-2 orbit
        is born at $r=3$ and doubles again at $r = 1+\sqrt6 \approx 3.449$. Scrub $r$ with the slider:
        each keyframe is a cobweb computed in Python.
        """
    ),
    code(SETUP),
    code(
        """
        ax = Axes((0, 1), (0, 1), at=(260, 40), size=(440, 440))
        def cobweb(r, x0=0.2, steps=24):
            pts, x = [ax.c2p(x0, 0)], x0
            for _ in range(steps):
                y = r * x * (1 - x)
                pts += [ax.c2p(x, y), ax.c2p(y, y)]
                x = y
            curve = ax.graph(lambda x: r * x * (1 - x), (0, 1), samples=40)
            return [
                {"kind": "path", "points": curve, "color": "cyan", "width": 2},
                {"kind": "path", "points": pts, "color": "amber", "width": 1.3, "opacity": 0.9},
                {"kind": "tex", "value": f"r = {r:.3f}", "at": [820, 80], "size": 26},
            ]
        r2 = 1 + math.sqrt(6)
        x = 0.2
        for _ in range(2000):
            x = 3.2 * x * (1 - x)
        orbit = sorted({round(x, 6), round(3.2 * x * (1 - x), 6)})
        print("period-2 orbit at r = 3.2:", orbit, "  second doubling at", round(r2, 6))
        assert len(orbit) == 2
        """
    ),
    code(
        """
        scene = (Scene("Logistic map")
                 .add(ax.items(x_label="x_k", y_label="x_{k+1}"), advance=False)
                 .line(ax.c2p(0, 0), ax.c2p(1, 1), color="muted", width=1.2, duration=0.5)
                 .slider("r", 2.8, 4.0, value=3.2, step=0.005, label="r")
                 .animate_value(cobweb, 2.8, 4.0, frames=36, slider="r", range=(2.8, 4.0), duration=6))
        scene.validate()
        scene
        """
    ),
)

# --------------------------------------------------------- linear algebra
notebook(
    "14-eigenvectors",
    "Linear algebra: shears and eigenvectors",
    md(
        r"""
        The `linear` model interpolates the plane from the identity to a matrix. A shear
        $\begin{pmatrix}1&1\\0&1\end{pmatrix}$ has a single eigendirection; the symmetric
        $\begin{pmatrix}2&1\\1&2\end{pmatrix}$ has eigenvalues 3 and 1 along $(1,1)$ and $(1,-1)$,
        drawn as fixed lines that the grid slides along.
        """
    ),
    code(SETUP),
    code(
        """
        S = [[2, 1], [1, 2]]
        values = science.eigen2(S)
        print("eigenvalues:", values)
        for lam, v in zip(values, [(1, 1), (1, -1)]):
            image = science.mat2_apply(S, v)
            assert all(abs(image[i] - lam.real * v[i]) < 1e-12 for i in range(2))
        unit, center = 55, (480, 280)
        to_px = lambda x, y: (center[0] + unit * x, center[1] - unit * y)
        """
    ),
    code(
        """
        scene = (Scene("Linear maps")
                 .tex(r"\\begin{pmatrix}1&1\\\\0&1\\end{pmatrix}", at=(860, 60), size=24)
                 .model(models.linear([[1, 1], [0, 1]], domain=[-4, 4, -4, 4]), center=center, scale=unit, duration=3)
                 .block("symmetric", "Eigenvectors stay on their lines")
                 .line(to_px(-4, -4), to_px(4, 4), color="emerald", width=2.5, duration=0.6)
                 .line(to_px(-4, 4), to_px(4, -4), color="coral", width=2.5, duration=0.6)
                 .tex(r"\\lambda=3", at=to_px(3.3, 2.6), size=22, color="emerald")
                 .tex(r"\\lambda=1", at=to_px(3.3, -2.6), size=22, color="coral")
                 .model(models.linear(S, domain=[-2, 2, -2, 2]), center=center, scale=unit, duration=3))
        scene.validate()
        scene
        """
    ),
)

notebook(
    "15-rotation-slider",
    "Linear algebra: a rotation matrix on a slider",
    md(
        r"""
        $R_\theta = \begin{pmatrix}\cos\theta & -\sin\theta\\ \sin\theta & \cos\theta\end{pmatrix}$
        moves $e_1$ and $e_2$ around the unit circle. Each slider keyframe shows the images of the
        basis vectors and the matrix entries, computed in Python.
        """
    ),
    code(SETUP),
    code(
        """
        c0, unit = (360, 280), 170
        px = lambda x, y: [c0[0] + unit * x, c0[1] - unit * y]
        def frame(deg):
            t = math.radians(deg); c, s = math.cos(t), math.sin(t)
            return [
                {"kind": "path", "points": [px(0, 0), px(c, s)], "color": "coral", "width": 3, "arrow": True},
                {"kind": "path", "points": [px(0, 0), px(-s, c)], "color": "emerald", "width": 3, "arrow": True},
                {"kind": "tex", "value": f"R_{{\\\\theta}}=\\\\begin{{pmatrix}}{c:.3f}&{-s:.3f}\\\\\\\\{s:.3f}&{c:.3f}\\\\end{{pmatrix}}", "at": [760, 250], "size": 26},
                {"kind": "tex", "value": f"\\\\theta={deg:.0f}^\\\\circ", "at": [760, 340], "size": 24, "color": "muted"},
            ]
        det = lambda deg: math.cos(math.radians(deg)) ** 2 + math.sin(math.radians(deg)) ** 2
        assert all(abs(det(d) - 1) < 1e-15 for d in range(0, 361))
        print(frame(30)[2]["value"])
        """
    ),
    code(
        """
        scene = (Scene("Rotation", theme="warm-monograph")
                 .circle(c0, unit, color="muted", width=1.2, duration=0.6)
                 .line(px(-1.2, 0), px(1.2, 0), color="major", width=1, duration=0.3)
                 .line(px(0, -1.2), px(0, 1.2), color="major", width=1, duration=0.3)
                 .slider("theta", 0, 360, value=30, step=1, label="theta (degrees)")
                 .animate_value(frame, 0, 360, frames=72, slider="theta", range=(0, 360), duration=6))
        scene.validate()
        scene
        """
    ),
)

notebook(
    "16-gram-schmidt",
    "Linear algebra: Gram–Schmidt step by step",
    md(
        r"""
        From $v_1=(3,1)$ and $v_2=(2,2)$: $u_1 = v_1$, $u_2 = v_2 - \frac{\langle v_2,u_1\rangle}{\langle u_1,u_1\rangle}u_1$.
        The projection is drawn, then $v_2$'s tip slides to $u_2$, and the code checks
        $\langle u_1, u_2\rangle = 0$.
        """
    ),
    code(SETUP),
    code(
        """
        v1, v2 = (3, 1), (2, 2)
        k = (v2[0] * v1[0] + v2[1] * v1[1]) / (v1[0] ** 2 + v1[1] ** 2)
        proj = (k * v1[0], k * v1[1])
        u2 = (v2[0] - proj[0], v2[1] - proj[1])
        print(f"projection coefficient {k}, u2 = {u2}, <u1,u2> = {v1[0] * u2[0] + v1[1] * u2[1]}")
        assert abs(v1[0] * u2[0] + v1[1] * u2[1]) < 1e-12
        c0, unit = (330, 380), 95
        px = lambda x, y: (c0[0] + unit * x, c0[1] - unit * y)
        """
    ),
    code(
        """
        from lyranim import CalcChainBoard
        scene = (Scene("Gram-Schmidt")
                 .arrow(px(0, 0), px(*v1), name="v1", color="cyan", width=3)
                 .label("v_1=u_1", (px(*v1)[0] + 30, px(*v1)[1] + 10))
                 .arrow(px(0, 0), px(*v2), name="v2", color="amber", width=3)
                 .label("v_2", (px(*v2)[0] - 10, px(*v2)[1] - 22))
                 .line(px(*v2), px(*proj), color="muted", dash="5 5", width=1.5, duration=0.8)
                 .dot(px(*proj), name="p", color="muted", radius=5)
                 .morph("v2", [[px(0, 0), px(*u2)]], duration=1.6)
                 .label("u_2", (px(*u2)[0] - 26, px(*u2)[1] - 10), color="emerald"))
        scene.add(CalcChainBoard(r"u_2", [
            dict(at=scene.time + 0.4, relation="=", tex=r"v_2-\\tfrac{\\langle v_2,u_1\\rangle}{\\langle u_1,u_1\\rangle}u_1"),
            dict(at=scene.time + 1.4, relation="=", tex=r"(2,2)-\\tfrac{8}{10}(3,1)=(-0.4,\\,1.2)"),
        ], at=(560, 120), width=380, size=22, start=scene.time))
        scene.validate()
        scene
        """
    ),
)

# ------------------------------------------------- 3D and non-Euclidean
notebook(
    "17-spheres-tilings-crystals",
    "3D occlusion: spheres, surfaces, hyperbolic tilings and crystals",
    md(
        """
        Four pages, each a browser model with depth-sorted rendering:
        a spherical triangle with its medians (back arcs are hidden by the sphere), a saddle sampled
        in Python into coloured quads, a hyperbolic {7,3} tiling of the Poincaré disk, and an ideal
        cubic perovskite cell. Drag in a 3D view to orbit the camera.

        **Provenance:** the 4 Å perovskite edge is illustrative, not a measured lattice constant.
        """
    ),
    code(SETUP),
    code(
        """
        faces = models.surface(lambda x, y: 0.6 * (x * x - y * y), (-1.2, 1.2), (-1.2, 1.2), resolution=10)
        print(len(faces), "faces; first colour", faces[0]["color"])
        cell = science.cubic_perovskite()
        print(cell["name"], [a["element"] for a in cell["atoms"]])
        """
    ),
    code(
        """
        view = models.camera(phi=0.55, theta=0.6, projection="perspective", focal=6)
        scene = (Scene("3D gallery")
                 .model(models.sphere([[1, 0.2, 0.3], [0.1, 1, 0.2], [0.2, 0.3, 1]], "medians", camera=view, end=models.camera(theta=2.6)), scale=170, duration=6)
                 .block("surface", "A saddle, sampled in Python")
                 .model(models.mesh(faces, camera=models.camera(phi=0.6, theta=0.5), end=models.camera(theta=2.2)), scale=150, duration=6)
                 .block("hyperbolic", "{7,3} in the Poincaré disk")
                 .model(models.honeycomb(7, 3, layers=3), scale=230, duration=5)
                 .block("crystal", "Ideal cubic perovskite (illustrative)")
                 .model(models.crystal(cell, cell=True), scale=45, duration=6))
        scene.validate()
        scene
        """
    ),
)

# ----------------------------------------------------- Manim migrations
notebook(
    "18-manim-migration-basics",
    "Manim migration: transforms and shapes",
    md(
        """
        `lyranim.manim.translate` reads a Manim Community scene with Python's `ast` module: the file
        is **never imported or executed**. The result carries line-numbered diagnostics. Here the
        algebra scene from `manim/transforms.py` translates with a single warning (a target colour
        that cannot be animated).
        """
    ),
    code(SETUP),
    code(
        """
        from pathlib import Path
        from lyranim.manim import translate
        source = Path("manim/transforms.py")
        print(source.read_text())
        result = translate(source)
        print(result.report())
        """
    ),
    code(
        """
        scene = result.scene
        ts = scene.to_typescript(source=source.name)
        print(ts.splitlines()[0])
        print(scene.to_studio_url()[:80] + "...")
        scene.validate()
        scene
        """
    ),
)

notebook(
    "19-manim-value-tracker",
    "Manim migration: ValueTracker, always_redraw and the camera",
    md(
        """
        `always_redraw(lambda: ...)` is sampled into `redraw` keyframes over the interval in which
        its inputs change (24 fps, at most 480 frames). `MovingCameraScene` frame animations become
        the block camera's `focus` entries.
        """
    ),
    code(SETUP),
    code(
        """
        from pathlib import Path
        from lyranim.manim import translate
        result = translate(Path("manim/tracker.py"))
        print(result.report())
        tape = result.scene.to_dict()
        for item in tape["blocks"][0]["items"]:
            if item["kind"] == "redraw":
                print(f"{item['id']:8} {len(item['frames']):3} frames from {item['timing']['start']} s for {item['timing']['duration']} s")
        print("camera:", tape["blocks"][0]["focus"])
        """
    ),
    code(
        """
        scene = result.scene
        scene.validate()
        scene
        """
    ),
)

notebook(
    "20-manim-fixing-diagnostics",
    "Manim migration: reading and fixing diagnostics",
    md(
        """
        `manim/unsupported.py` uses three things a tape cannot hold: indexing into a formula's parts,
        an updater (arbitrary code per frame) and `random`. Each diagnostic names the line and
        suggests a replacement. The fixed version below follows the hints and translates in strict
        mode.
        """
    ),
    code(SETUP),
    code(
        """
        from pathlib import Path
        from lyranim.manim import translate
        print(translate(Path("manim/unsupported.py")).report())
        """
    ),
    code(
        '''
        fixed = """
        from manim import *

        class Tidy(Scene):
            def construct(self):
                eq = MathTex("{{a}} + {{b}}")
                self.play(Write(eq))
                self.play(TransformMatchingTex(eq, MathTex("{{b}} + {{a}}")))
                t = ValueTracker(0)
                d = always_redraw(lambda: Dot(RIGHT * t.get_value(), color=RED))
                self.add(d)
                self.play(t.animate.set_value(3), run_time=2)
                x = 0.42
                self.wait()
        """
        result = translate(fixed, strict=True)
        print(result.report())
        scene = result.scene
        scene.validate()
        scene
        '''
    ),
)


# --------------------------------------------------------------- writer
def to_ipynb(title, cells):
    out = []
    for kind, text in cells:
        lines = text.splitlines(keepends=True)
        cell = {"cell_type": kind, "metadata": {}, "source": lines}
        if kind == "code":
            cell.update(execution_count=None, outputs=[])
        out.append(cell)
    return {
        "cells": out,
        "metadata": {
            "kernelspec": {"display_name": "Python 3", "language": "python", "name": "python3"},
            "language_info": {"name": "python"},
            "lyranim": {"title": title},
        },
        "nbformat": 4,
        "nbformat_minor": 5,
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--no-exec", action="store_true")
    ap.add_argument("only", nargs="*")
    args = ap.parse_args()
    if not args.no_exec:
        import nbformat
        from nbclient import NotebookClient

        os.environ["PYTHONPATH"] = str(PYTHON) + os.pathsep + os.environ.get("PYTHONPATH", "")
    for i, (slug, title, cells) in enumerate(NOTEBOOKS):
        if args.only and slug not in args.only:
            continue
        nb = to_ipynb(title, cells)
        for j, cell in enumerate(nb["cells"]):
            cell["id"] = f"{slug[:2]}-{j:02d}"
        if not args.no_exec:
            node = nbformat.reads(json.dumps(nb), as_version=4)
            NotebookClient(node, timeout=300, kernel_name="python3", resources={"metadata": {"path": str(HERE)}}).execute()
            nb = json.loads(nbformat.writes(node))
            nb["metadata"].pop("widgets", None)
            for cell in nb["cells"]:
                cell.get("metadata", {}).pop("execution", None)
        (HERE / f"{slug}.ipynb").write_text(json.dumps(nb, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        print(f"[{i + 1:2}/{len(NOTEBOOKS)}] {slug}.ipynb")


if __name__ == "__main__":
    sys.exit(main())
