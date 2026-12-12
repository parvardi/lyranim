"""Read the AST of a small literal ManimCE scene. Never import or execute it."""
import ast
import json
import math
import sys

source = sys.stdin.read(200001)
if len(source) > 200000:
    raise ValueError("Scene over 200 KB")
tree = ast.parse(source)
scenes = [x for x in tree.body if isinstance(x, ast.ClassDef) and
          any(isinstance(b, ast.Name) and b.id == "Scene" for b in x.bases)]
if len(sys.argv) > 1:
    scenes = [s for s in scenes if s.name == sys.argv[1]]
if len(scenes) != 1:
    raise ValueError("Select exactly one Scene class")
scene = scenes[0]
method = next(x for x in scene.body if isinstance(x, ast.FunctionDef) and x.name == "construct")
colors = dict(WHITE="ink", BLUE="cyan", TEAL="emerald", GREEN="emerald",
              RED="coral", ORANGE="amber", YELLOW="amber", PURPLE="violet")
names = dict(colors, ORIGIN=[0,0,0], UP=[0,1,0], DOWN=[0,-1,0], RIGHT=[1,0,0],
             LEFT=[-1,0,0], PI=math.pi, TAU=math.tau)
items = []
time = 0

def fail(n):
    raise ValueError(f"Unsupported ManimCE syntax at line {n.lineno}: {ast.unparse(n)[:100]}")

def screen(p):
    return [480 + p[0]*67.5, 270 - p[1]*67.5]

def expr(n):
    if isinstance(n, ast.Constant) and isinstance(n.value,(float,int,str)):
        return n.value
    if isinstance(n, ast.Name) and n.id in names:
        return names[n.id]
    if isinstance(n, (ast.List,ast.Tuple)):
        return [expr(x) for x in n.elts]
    if isinstance(n, ast.UnaryOp) and isinstance(n.op,ast.USub):
        a = expr(n.operand)
        return [-x for x in a] if isinstance(a,list) else -a
    if isinstance(n, ast.BinOp):
        a,b = expr(n.left),expr(n.right)
        if isinstance(n.op,ast.Mult):
            if isinstance(a,list):
                a,b=b,a
            if isinstance(a,(int,float)):
                if isinstance(b,list) and all(isinstance(x,(int,float)) for x in b):
                    return [a*x for x in b]
                if isinstance(b,(int,float)):
                    return a*b
        if isinstance(n.op,(ast.Add,ast.Sub)):
            s = 1 if isinstance(n.op,ast.Add) else -1
            if isinstance(a,list) and isinstance(b,list):
                return [x+s*y for x,y in zip(a,b)]
            if isinstance(a,(int,float)) and isinstance(b,(int,float)):
                return a+s*b
    if not isinstance(n,ast.Call):
        fail(n)
    args = [expr(x) for x in n.args]
    kw = {x.arg:expr(x.value) for x in n.keywords}
    if set(kw)-{"color","font_size","radius","side_length","point","stroke_width","fill_opacity"}:
        fail(n)
    if isinstance(n.func,ast.Attribute):
        obj = expr(n.func.value)
        if n.func.attr=="set_color":
            obj["color"]=args[0]
        elif n.func.attr in ("move_to","shift"):
            p = screen(args[0])
            if "at" in obj:
                if n.func.attr=="shift":
                    p = [obj["at"][i]+p[i]-[480,270][i] for i in range(2)]
                obj["at"]=p
            else:
                obj["points"]=[[x+p[0]-480,y+p[1]-270] for x,y in obj["points"]]
        else:
            fail(n)
        return obj
    if not isinstance(n.func,ast.Name):
        fail(n)
    name=n.func.id
    color=kw.get("color","ink")
    if name in ("Text","MathTex","Tex"):
        return dict(kind="text" if name=="Text" else "tex",value="".join(args),
                    color=color,at=[480,270],size=kw.get("font_size",40))
    if name=="Dot":
        return dict(kind="dot",color=color,at=screen(kw.get("point",args[0] if args else [0,0])),
                    radius=kw.get("radius",.08)*67.5)
    if name in ("Line","Arrow","Polygon","Circle","Square"):
        if name=="Circle":
            r=kw.get("radius",args[0] if args else 1)
            args=[[r*math.cos(i*math.tau/128),r*math.sin(i*math.tau/128)] for i in range(128)]
        if name=="Square":
            r=kw.get("side_length",args[0] if args else 2)/2
            args=[[-r,-r],[-r,r],[r,r],[r,-r]]
        p=dict(kind="path",points=[screen(x) for x in args],color=color,width=kw.get("stroke_width",3),
               closed=name in ("Polygon","Square","Circle"),arrow=name=="Arrow")
        if "fill_opacity" in kw:
            p.update(fill=color,fillOpacity=kw["fill_opacity"])
        return p
    fail(n)

def add(obj):
    if not any(x is obj for x in items):
        items.append(obj)

def animate(n,duration):
    if not isinstance(n,ast.Call):
        fail(n)
    kw={x.arg:expr(x.value) for x in n.keywords}
    if set(kw)-{"run_time","path_arc"}:
        fail(n)
    duration=kw.get("run_time",duration)
    effect=dict(start=time,duration=duration)
    if isinstance(n.func,ast.Attribute) and n.func.attr=="move_to" and isinstance(n.func.value,ast.Attribute) and n.func.value.attr=="animate":
        obj=expr(n.func.value.value)
        effect.update(kind="move",to=screen(expr(n.args[0])))
    elif isinstance(n.func,ast.Name):
        name=n.func.id
        obj=expr(n.args[0])
        if name=="TransformMatchingTex":
            target=expr(n.args[1])
            effect.update(kind="match",tex=target["value"],pathArc=kw.get("path_arc",.5))
            if isinstance(n.args[1],ast.Name):
                names[n.args[1].id]=obj
        else:
            kinds=dict(Create="create",Write="write",FadeIn="create",FadeOut="fade",Indicate="indicate")
            if name not in kinds:
                fail(n)
            effect["kind"]=kinds[name]
    else:
        fail(n)
    add(obj)
    obj.setdefault("effects",[]).append(effect)
    return duration

for line in method.body:
    if isinstance(line,ast.Assign) and len(line.targets)==1 and isinstance(line.targets[0],ast.Name):
        names[line.targets[0].id]=expr(line.value)
        continue
    if isinstance(line,ast.Expr) and isinstance(line.value,ast.Constant) and isinstance(line.value.value,str):
        continue
    if not isinstance(line,ast.Expr) or not isinstance(line.value,ast.Call):
        fail(line)
    call=line.value
    if not isinstance(call.func,ast.Attribute) or ast.unparse(call.func.value)!="self":
        fail(line)
    kw={x.arg:expr(x.value) for x in call.keywords}
    if set(kw)-{"run_time"}:
        fail(call)
    if call.func.attr=="wait":
        time+=expr(call.args[0]) if call.args else 1
    elif call.func.attr=="play":
        time+=max(animate(x,kw.get("run_time",1)) for x in call.args)
    elif call.func.attr=="add":
        for x in call.args:
            obj=expr(x)
            add(obj)
            obj.setdefault("effects",[]).append(dict(kind="create",duration=0,start=time))
    else:
        fail(line)
print(json.dumps(dict(version=1,title=scene.name,duration=time or 1,
                      blocks=[dict(id="main",start=0,height=540,items=items)]),allow_nan=False))

