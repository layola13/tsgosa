class C {}
function f(x: C | undefined | null): void { console.log(x instanceof C); }
f(undefined); f(null); f(new C());
