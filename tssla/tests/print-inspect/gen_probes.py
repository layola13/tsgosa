import os, subprocess
HERE = os.path.dirname(os.path.abspath(__file__))
PROBES = {}
def P(name, body): PROBES[name] = body

# --- console.log inspect format: arrays ---
for tag, decl, val in [
    ("num", "number[]", "[1, 2, 3]"),
    ("str", "string[]", '["a", "b"]'),
    ("bool", "boolean[]", "[true, false]"),
    ("empty", "number[]", "[]"),
    ("one", "number[]", "[42]"),
    ("any", "any[]", '[1, "a", true, null]'),
    ("opt", "(number | undefined)[]", "[1, undefined, 3]"),
    ("nested", "number[][]", "[[1, 2], [3]]"),
    ("float", "number[]", "[1.5, -0, NaN, Infinity]"),
]:
    P(f'pi-arr-{tag}', f"const xs: {decl} = {val};\nconsole.log(xs);\n")

P('pi-arr-obj',
  "const xs: { x: number }[] = [{ x: 1 }, { x: 2 }];\nconsole.log(xs);\n")
P('pi-arr-long',
  "const xs: number[] = [0,1,2,3,4,5,6,7,8,9,10,11,12];\nconsole.log(xs);\n")

# --- console.log inspect format: objects / class / iface / tuple / dict ---
P('pi-obj', "const o: { x: number; y: string } = { x: 1, y: \"a\" };\nconsole.log(o);\n")
P('pi-obj-nested',
  "const o: { a: { b: number }; c: number[] } = { a: { b: 2 }, c: [3, 4] };\nconsole.log(o);\n")
P('pi-obj-empty', "const o: { x?: number } = {};\nconsole.log(o);\n")
P('pi-cls',
  "class Pt { x: number = 1; y: number = 2; }\nconst p: Pt = new Pt();\nconsole.log(p);\n")
P('pi-iface',
  "interface Pt { x: number; y: number }\nconst p: Pt = { x: 1, y: 2 };\nconsole.log(p);\n")
P('pi-tuple', "const t: [number, string] = [1, \"a\"];\nconsole.log(t);\n")
P('pi-dict',
  "const d: Record<string, number> = { a: 1, b: 2 };\nconsole.log(d);\n")
P('pi-set', "const s: Set<number> = new Set([1, 2]);\nconsole.log(s);\n")
P('pi-map',
  "const m: Map<string, number> = new Map([[\"a\", 1]]);\nconsole.log(m);\n")
P('pi-fn', "function f(): number { return 1; }\nconsole.log(f);\n")

# --- toStr paths: template / String() / join / concat ---
P('pi-tpl-arr', "const xs: number[] = [1, 2];\nconsole.log(`v=${xs}`);\n")
P('pi-tpl-obj',
  "const o: { x: number } = { x: 1 };\nconsole.log(`v=${o}`);\n")
P('pi-string-arr', "const xs: number[] = [1, 2];\nconsole.log(String(xs));\n")
P('pi-string-obj',
  "const o: { x: number } = { x: 1 };\nconsole.log(String(o));\n")
P('pi-join', "const xs: number[] = [1, 2, 3];\nconsole.log(xs.join(\"-\"));\n")
P('pi-join-default', "const xs: string[] = [\"a\", \"b\"];\nconsole.log(xs.join());\n")
P('pi-arr-tostring',
  "const xs: number[] = [1, 2];\nconsole.log(xs.toString());\n")

# --- any / union holding ptr values ---
P('pi-any-arr', "const a: any = [1, 2];\nconsole.log(a);\n")
P('pi-any-obj', "const a: any = { x: 1 };\nconsole.log(a);\n")
P('pi-any-tpl-arr', "const a: any = [1, 2];\nconsole.log(`v=${a}`);\n")
P('pi-union-arr',
  "const u: number[] | string = [1, 2];\nconsole.log(u);\n")
P('pi-union-obj',
  "const u: { x: number } | string = { x: 1 };\nconsole.log(u);\n")

# --- multi-arg + absent controls ---
P('pi-multi', "const xs: number[] = [1];\nconsole.log(\"xs\", xs, \"end\");\n")
P('pi-absent-arr',
  "const xs: number[] | null = null;\nconsole.log(xs);\n"
  "const ys: number[] | undefined = undefined;\nconsole.log(ys);\n")
P('pi-date-ctl',
  "const d: Date = new Date(0);\nconsole.log(d);\nconsole.log(`v=${d}`);\n")

for name, body in PROBES.items():
    src = body if body.endswith("\n") else body + "\n"
    open(os.path.join(HERE, 'probes', name + '.ts'), 'w').write(src)
    r = subprocess.run(['node', '--experimental-strip-types', '-e', src],
                       capture_output=True, text=True,
                       env={**os.environ, 'TZ': 'UTC'})
    open(os.path.join(HERE, 'goldens', name + '.txt'), 'w').write(r.stdout)
    print(name, r.returncode, repr(r.stdout[:90]))
print(len(PROBES), 'probes')
