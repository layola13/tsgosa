#!/usr/bin/env python3
"""I2 reference-identity census. Template-generated probes; goldens from
Node strip-types run (never hand-written)."""
import os, subprocess
HERE = os.path.dirname(os.path.abspath(__file__))
PROBES = os.path.join(HERE, 'probes'); GOLD = os.path.join(HERE, 'goldens')
os.makedirs(PROBES, exist_ok=True); os.makedirs(GOLD, exist_ok=True)

P = {}
# --- eq identity across carriers ---
P['i2-eq-arr-alias'] = 'const a: number[] = [1,2]; const b: number[] = a; console.log(a === b); console.log(a !== b);'
P['i2-eq-arr-distinct'] = 'const a: number[] = [1]; const b: number[] = [1]; console.log(a === b);'
P['i2-eq-obj-alias'] = 'const a = { x: 1 }; const b = a; console.log(a === b);'
P['i2-eq-cls-alias'] = 'class C { x: number = 1; } const a = new C(); const b = a; console.log(a === b); console.log(a instanceof C);'
P['i2-eq-fn-alias'] = 'function g(): number { return 1; } const h = g; console.log(g === h);'
P['i2-eq-date-alias'] = 'const a = new Date(0); const b = a; console.log(a === b); console.log(a instanceof Date);'
P['i2-eq-arr-any'] = 'const a: number[] = [1]; const x: any = a; console.log(x === a); console.log(a === x);'
P['i2-eq-obj-any'] = 'const a = { x: 1 }; const y: any = a; console.log(y === a);'
P['i2-eq-cls-any'] = 'class C { x: number = 1; } const a = new C(); const y: any = a; console.log(y === a);'
P['i2-eq-arr-opt'] = 'const a: number[] = [1]; const b: number[] | undefined = a; console.log(b === a);'
P['i2-eq-arr-union'] = 'const a: number[] = [1]; const b: number[] | string = a; console.log(b === a);'
P['i2-eq-cls-union'] = 'class C { x: number = 1; } const a = new C(); const b: C | string = a; console.log(b === a);'
P['i2-eq-param'] = 'function f(a: number[], b: number[]): void { console.log(a === b); } const x: number[] = [1]; f(x, x); f(x, [1]);'
P['i2-eq-return'] = 'function id(a: number[]): number[] { return a; } const x: number[] = [1]; console.log(id(x) === x);'
P['i2-eq-field'] = 'const a: number[] = [1]; const o = { v: a }; console.log(o.v === a);'
P['i2-eq-elem'] = 'const a: number[] = [1]; const xs: number[][] = [a]; console.log(xs[0] === a);'
P['i2-eq-iface-view'] = 'interface I { x: number; } class C implements I { x: number = 1; } const a = new C(); const v: I = a; console.log(v === a);'
P['i2-eq-struct-iface'] = 'interface I { x: number; } const a = { x: 1, y: 2 }; const v: I = a; console.log(v === a);'
# --- alias write visibility / copy write-loss ---
P['i2-alias-elem-write'] = 'const a: number[] = [1,2]; const b: number[] = a; b[0] = 9; console.log(a[0]);'
P['i2-alias-push'] = 'const a: number[] = [1]; const b: number[] = a; b.push(2); console.log(a.length); console.log(a[1]);'
P['i2-alias-push-many'] = 'const a: number[] = [1]; const b: number[] = a; for (let i = 0; i < 20; i++) { b.push(i); } console.log(a.length); console.log(a[20]);'
P['i2-param-push'] = 'function f(a: number[]): void { a.push(9); } const x: number[] = [1]; f(x); console.log(x.length); console.log(x[1]);'
P['i2-alias-field-write'] = 'const a = { x: 1 }; const b = a; b.x = 9; console.log(a.x);'
P['i2-cls-field-write'] = 'class C { x: number = 1; } const a = new C(); const b = a; b.x = 9; console.log(a.x);'
P['i2-iface-write'] = 'interface I { x: number; } class C implements I { x: number = 1; } const a = new C(); const v: I = a; v.x = 9; console.log(a.x);'
P['i2-struct-iface-write'] = 'interface I { x: number; } const a = { x: 1, y: 2 }; const v: I = a; v.x = 9; console.log(a.x);'
P['i2-opt-write'] = 'const a: number[] = [1]; const b: number[] | undefined = a; if (b !== undefined) { b[0] = 9; } console.log(a[0]);'
P['i2-union-write'] = 'const a: number[] = [1]; const b: number[] | string = a; if (typeof b !== "string") { b[0] = 9; } console.log(a[0]);'
P['i2-any-write'] = 'const a: number[] = [1]; const x: any = a; x[0] = 9; console.log(a[0]);'
P['i2-nested-alias'] = 'const inner: number[] = [1]; const o = { v: inner }; o.v[0] = 9; console.log(inner[0]); console.log(o.v === inner);'
P['i2-arr-oob-grow-alias'] = 'const a: number[] = [1]; const b: number[] = a; b[5] = 9; console.log(a.length); console.log(a[5]);'
# --- instanceof identity across carriers ---
P['i2-inst-cls-alias'] = 'class C { x: number = 1; } class D extends C { y: number = 2; } const a = new D(); const b: C = a; console.log(b instanceof D); console.log(b instanceof C);'
P['i2-inst-any'] = 'class C { x: number = 1; } const a = new C(); const y: any = a; console.log(y instanceof C);'
P['i2-inst-union'] = 'class C { x: number = 1; } const a: C | string = new C(); console.log(a instanceof C);'
P['i2-inst-opt'] = 'class C { x: number = 1; } const a: C | undefined = new C(); console.log(a instanceof C);'
P['i2-inst-arr-any'] = 'const a: number[] = [1]; const x: any = a; console.log(x instanceof Array);'
P['i2-inst-date-any'] = 'const a = new Date(0); const x: any = a; console.log(x instanceof Date);'

for pid, body in P.items():
    p = os.path.join(PROBES, pid + '.ts')
    open(p, 'w').write(body + '\n')
    r = subprocess.run(['node', '--experimental-strip-types', p],
                       capture_output=True, text=True, timeout=30)
    golden = r.stdout + (f'[node rc={r.returncode}]\n' if r.returncode else '')
    open(os.path.join(GOLD, pid + '.txt'), 'w').write(golden)
    print(pid, repr(golden))
print(len(P), 'probes')
