import os, subprocess
HERE=os.path.dirname(os.path.abspath(__file__))
PROBES={}
def P(name,body): PROBES[name]=body
# any strict equality / binary
P('i1-any-eq', 'const a: any = 1; const b: any = 1; console.log(a === b); console.log(a === 1); const u: any = undefined; console.log(u === undefined); const n: any = null; console.log(n === null);')
P('i1-any-plus', 'const a: any = 1; console.log(a + 2); const s: any = "x"; console.log(s + "y");')
P('i1-any-template', 'const a: any = 42; console.log(`v=${a}`); const d: any = new Date(0); console.log(`d=${d}`);')
# union without absent member, absent fed via any
P('i1-union-absent', 'function f(x: number | string): void { console.log(typeof x); console.log(x); console.log(x === undefined); }\nconst xs: any[] = [null]; f(xs[5]); f(xs[0]); f(42); f("hi");')
P('i1-union-date', 'function f(x: number | Date): void { console.log(typeof x); console.log(x); }\nconst xs: any[] = [null]; f(xs[5]); f(new Date(0)); f(7);')
# ptr print inspect
P('i1-ptr-print', 'const a: number[] = [1, 2]; console.log(a); const o = { x: 1 }; console.log(o);')
P('i1-date-print', 'console.log(new Date(0)); const a: any = new Date(0); console.log(a); console.log(`${new Date(0)}`);')
P('i1-date-absent-consumers', 'function f(x: Date): void { console.log(!x); console.log(x ?? "FB"); console.log(typeof x); console.log(x === undefined); console.log(x === null); }\nconst xs: any[] = [null]; f(xs[5]); f(xs[0]); f(new Date(0));')
P('i1-any-date-eq', 'const d = new Date(0); const a: any = d; console.log(a === d);')
P('i1-opt-date', 'function f(x: Date | undefined | null): void { console.log(x ?? "FB"); console.log(typeof x); console.log(x); }\nf(undefined); f(null); f(new Date(0));')
for name,body in PROBES.items():
    src=body+"\n"
    open(os.path.join(HERE,'probes',name+'.ts'),'w').write(src)
    r=subprocess.run(['node','--experimental-strip-types','-e',src],capture_output=True,text=True,env={**os.environ,'TZ':'UTC'})
    open(os.path.join(HERE,'goldens',name+'.txt'),'w').write(r.stdout)
    print(name, r.returncode, repr(r.stdout[:80]))
