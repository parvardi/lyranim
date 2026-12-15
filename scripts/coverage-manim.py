"""Exercise the checked-in AST translator. Scene strings are data, even in probes."""

import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "python" / "lyranim"))
import _manim as m  # noqa: E402

registry = {
    name
    for name, val in m.Translator("").globals.items()
    if isinstance(val, m.Builtin) and name == val.name
}
registry.update(m.SCENE_BASES)
registry.update(m.UNSUPPORTED_BASES)
rows = []


def check(family, names, code, expected, base="Scene", status="subset", duration=None):
    """Every positive example must emit the particular motion it advertises."""
    source = f"class Example({base}):\n def construct(self):\n  " + code.replace(
        "\n", "\n  "
    )
    result = m.translate(source)
    errors = result.errors
    if status == "diagnostic":
        if not errors or expected not in {x["code"] for x in errors}:
            raise AssertionError((family, names, errors))
    else:
        if errors or not result.tape:
            raise AssertionError((family, names, errors))
        if duration is not None and result.tape["duration"] != duration:
            raise AssertionError((names, result.tape["duration"]))
        block = result.tape["blocks"][0]
        items = block["items"]
        effects = [e["kind"] for x in items for e in x.get("effects", [])]
        if not items or not expected(block, items, effects):
            raise AssertionError((family, names, result.tape))
    names = names.split()
    for name in names:
        if name in registry:
            registry.remove(name)
        elif status != "diagnostic" and name not in {"add_updater", ".animate"}:
            raise AssertionError(f"Undeclared or duplicate entry {name}")
    rows.append([family, names, status])


check(
    "Scene and time",
    "Scene Wait",
    "self.add(Dot())\nself.play(Wait(2))",
    lambda b, i, e: i[0]["kind"] == "dot",
    duration=2,
)
check(
    "Moving camera",
    "MovingCameraScene Restore",
    "self.add(Dot())\nf=self.camera.frame\nf.save_state()\nself.play(f.animate.scale(0.5))\nself.play(Restore(f))",
    lambda b, i, e: [f["zoom"] for f in b["focus"]] == [2, 1],
    "MovingCameraScene",
)
check(
    "Inset camera",
    "ZoomedScene",
    "self.activate_zooming()",
    "E-unsupported-call",
    "ZoomedScene",
    "diagnostic",
)
check(
    "Linear scene",
    "LinearTransformationScene",
    "self.apply_matrix([[1,1],[0,1]])",
    "E-unsupported-call",
    "LinearTransformationScene",
    "diagnostic",
)
for name in sorted(m.UNSUPPORTED_BASES):
    check(
        "External and spatial scenes",
        name,
        "self.add(Dot())",
        "E-3d" if "ThreeD" in name else "E-scene-base",
        name,
        "diagnostic",
    )
for name, kind in sorted(m.REVEAL.items()):
    obj = "MathTex('x')" if kind == "write" else "Circle()"
    check(
        "Writing and creation",
        name,
        f"self.play({name}({obj}))",
        lambda b, i, e: kind in e,
        status="mapped",
    )
for name in sorted(m.HIDE):
    check(
        "Removal",
        name,
        f"a=Circle()\nself.add(a)\nself.play({name}(a))",
        lambda b, i, e: "fade" in e,
        status="mapped",
    )
for name in sorted(m.EMPHASIS):
    check(
        "Emphasis",
        name,
        f"self.play({name}(Circle()))",
        lambda b, i, e: "indicate" in e,
        status="mapped",
    )
for name in sorted(m.TRANSFORMS):
    obj = (
        "MathTex('a'),MathTex('b')"
        if name == "TransformMatchingTex"
        else "Circle(),Square()"
    )
    if name == "CyclicReplace":
        check(
            "Transforms",
            name,
            f"self.play({name}({obj}))",
            "E-unsupported-call",
            status="diagnostic",
        )
        continue
    check(
        "Transforms",
        name,
        f"self.play({name}({obj}))",
        lambda b, i, e: bool(set(e) & {"match", "morph", "fade"}),
        status="mapped",
    )
for name in ["AnimationGroup", "LaggedStart", "Succession", "LaggedStartMap"]:
    args = (
        "Create,VGroup(Circle(),Square())"
        if name.endswith("Map")
        else "Create(Circle()),Create(Square())"
    )
    check(
        "Composition",
        name,
        f"self.play({name}({args}))",
        lambda b, i, e: e.count("create") == 2,
    )
for name, body, effect in [
    ("MoveAlongPath", "MoveAlongPath(Dot(),Line(LEFT,RIGHT))", "along"),
    ("Rotate", "Rotate(a,PI/3)", "morph"),
    ("ApplyMatrix", "ApplyMatrix([[1,1],[0,1]],a)", "morph"),
    ("ScaleInPlace", "ScaleInPlace(a,2)", "morph"),
    ("MoveToTarget", "MoveToTarget(a)", "move"),
    (".animate", "a.animate.shift(UP)", "move"),
]:
    check(
        "Path, affine and target motion",
        name,
        "a=Square()\nself.add(a)\na.generate_target().shift(RIGHT)\nself.play("
        + body
        + ")",
        lambda b, i, e: effect in e,
    )
check(
    "Numbers",
    "Integer ChangeDecimalToValue",
    "n=Integer(1)\nself.add(n)\nself.play(ChangeDecimalToValue(n,3))",
    lambda b, i, e: "match" in e,
    status="mapped",
)
check(
    "Sampled dependencies",
    "ValueTracker DecimalNumber always_redraw",
    "v=ValueTracker(0)\nself.add(always_redraw(lambda:DecimalNumber(v.get_value())))\nself.play(v.animate.set_value(1))",
    lambda b, i, e: i[0]["frames"][-1][0]["value"] == "1.00",
    status="mapped",
)
check(
    "Updaters",
    "add_updater",
    "Dot().add_updater(lambda d:d.move_to(LEFT))",
    "E-updater",
    status="diagnostic",
)
for name in (
    "ApplyFunction",
    "ApplyPointwiseFunction",
    "Homotopy",
    "Rotating",
    "Variable",
):
    check(
        "Rejected call",
        name,
        name + "(Dot())",
        "E-unsupported-call",
        status="diagnostic",
    )
check(
    "Style timing only",
    "FadeToColor",
    "self.add(Dot())\nself.play(FadeToColor(Dot(),RED,run_time=2))",
    lambda b, i, e: not e or e == ["create"],
    status="timing",
    duration=2,
)
for name in (
    "Union",
    "Difference",
    "Intersection",
    "Exclusion",
    "BraceBetweenPoints",
    "BarChart",
    "Code",
):
    check(
        "Specialized objects",
        name,
        f"self.add({name}(Square(),Circle()))",
        "E-undefined-name",
        status="diagnostic",
    )

# Enumerate the remaining registered constructors separately from motion probes.
# A new animation must be classified explicitly.
assert registry and not {
    x
    for x in registry
    if "animation" in m.Translator("").globals[x].fn.__code__.co_names
}, registry
rows.append(["Object constructors", sorted(registry), "registry"])
print(json.dumps(rows))
