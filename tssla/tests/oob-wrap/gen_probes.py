import os, subprocess
HERE = os.path.dirname(os.path.abspath(__file__))
PROBES = {}
def P(name, body): PROBES[name] = body

# --- read side: huge / wrap indices (expected absent, ult check) ---
READ_IDXS = ["2147483647", "2147483648", "4294967294", "4294967295",
             "4294967296", "9007199254740991", "9007199254740992",
             "4611686018427387904", "1e19", "-1e19", "Infinity", "-Infinity"]
body = "const ns: number[] = [10, 20];\n"
for i, ix in enumerate(READ_IDXS):
    body += f"const i{i}: number = {ix};\nconsole.log(ns[i{i}] === undefined);\n"
body += "console.log(ns.length);\nconsole.log(ns[0]);\n"
P('ow-read-num-big', body)

P('ow-read-negzero',
  "const ns: number[] = [10, 20];\nconst z: number = -0;\n"
  "console.log(ns[z]);\nns[z] = 99;\nconsole.log(ns[0]);\nconsole.log(ns.length);\n")

for tag, decl, val in [("str", "string[]", '"a"'), ("any", "any[]", "1"),
                       ("opt", "(number | undefined)[]", "1")]:
    P(f'ow-read-{tag}-big',
      f"const xs: {decl} = [{val}];\nconst i: number = 4294967296;\n"
      "console.log(xs[i]);\nconst j: number = 4611686018427387904;\n"
      "console.log(xs[j]);\nconsole.log(xs.length);\n")

P('ow-tup-big',
  "const t: [number, string] = [1, \"a\"];\nconst i: number = 4294967296;\n"
  "console.log(t[i]);\nt[i] = 99;\nconsole.log(t[0]);\nconsole.log(t.length);\n")

# --- write side: index >= 2^32 is a named property in JS, length unchanged ---
for tag, ix in [("2p32", "4294967296"), ("1e12", "1000000000000"),
                ("2p62", "4611686018427387904"),
                ("2p53m1", "9007199254740991"), ("1e19", "1e19"),
                ("inf", "Infinity")]:
    P(f'ow-write-named-{tag}',
      f"const ns: number[] = [10, 20];\nconst i: number = {ix};\n"
      "ns[i] = 99;\nconsole.log(ns.length);\nconsole.log(ns[0]);\n"
      "ns.push(30);\nconsole.log(ns.length);\nconsole.log(ns[2]);\n")

for tag, decl, val, w in [("str", "string[]", '"a"', '"z"'),
                          ("any", "any[]", "1", "99"),
                          ("opt", "(number | undefined)[]", "1", "99")]:
    P(f'ow-write-{tag}-named',
      f"const xs: {decl} = [{val}];\nconst i: number = 4294967296;\n"
      f"xs[i] = {w};\nconsole.log(xs.length);\nconsole.log(xs[0]);\n")

# readback of named property (subset policy: invisible, registered if SILENT)
P('ow-write-named-readback',
  "const ns: number[] = [10];\nconst i: number = 4294967296;\n"
  "ns[i] = 99;\nconsole.log(ns[i]);\nconsole.log(ns.length);\n")

# --- write side: valid sparse index, dense grow cost ---
P('ow-write-sparse-16m',
  "const ns: number[] = [10];\nconst i: number = 16777216;\n"
  "ns[i] = 99;\nconsole.log(ns.length);\nconsole.log(ns[i]);\n"
  "console.log(ns[100] === undefined);\nconsole.log(ns[0]);\n")
P('ow-write-sparse-2p31m1',
  "const ns: number[] = [10];\nconst i: number = 2147483647;\n"
  "ns[i] = 99;\nconsole.log(ns.length);\nconsole.log(ns[i]);\nconsole.log(ns[0]);\n")
P('ow-write-sparse-maxidx',
  "const ns: number[] = [10];\nconst i: number = 4294967294;\n"
  "ns[i] = 99;\nconsole.log(ns.length);\nconsole.log(ns[i]);\nconsole.log(ns[0]);\n")

# --- compound assign at wrap indices ---
P('ow-compound-named',
  "const ns: number[] = [10, 20];\nconst i: number = 4294967296;\n"
  "ns[i] += 1;\nconsole.log(ns.length);\nconsole.log(ns[0]);\n")
P('ow-compound-sparse',
  "const ns: number[] = [10];\nconst i: number = 16777216;\n"
  "ns[i] += 1;\nconsole.log(ns.length);\nconsole.log(ns[i] === undefined);\n"
  "console.log(ns[0]);\n")

# --- computed index arithmetic wrap ---
P('ow-computed-idx',
  "const ns: number[] = [10, 20];\nconst i: number = 4294967295 + 1;\n"
  "ns[i] = 99;\nconsole.log(ns.length);\nconsole.log(ns[0]);\n"
  "const j: number = 9007199254740992 + 1;\nconsole.log(ns[j] === undefined);\n")

# --- length setter ---
P('ow-length-shrink-grow',
  "const ns: number[] = [10, 20, 30];\nns.length = 1;\nconsole.log(ns.length);\n"
  "console.log(ns[1] === undefined);\nns.length = 5;\nconsole.log(ns.length);\n"
  "console.log(ns[4] === undefined);\nconsole.log(ns[0]);\n")
for tag, v in [("2p32", "4294967296"), ("neg", "-1"), ("frac", "1.5"),
               ("inf", "Infinity"), ("max", "4294967295")]:
    P(f'ow-length-{tag}',
      "const ns: number[] = [10, 20];\ntry {\n"
      f"  ns.length = {v};\n  console.log(\"set\");\n"
      "} catch (e) {\n  console.log(\"throw\");\n}\n"
      "console.log(ns.length);\nconsole.log(ns[0]);\n")

for name, body in PROBES.items():
    src = body if body.endswith("\n") else body + "\n"
    open(os.path.join(HERE, 'probes', name + '.ts'), 'w').write(src)
    r = subprocess.run(['node', '--experimental-strip-types', '-e', src],
                       capture_output=True, text=True,
                       env={**os.environ, 'TZ': 'UTC'})
    open(os.path.join(HERE, 'goldens', name + '.txt'), 'w').write(r.stdout)
    print(name, r.returncode, repr(r.stdout[:90]))
print(len(PROBES), 'probes')
