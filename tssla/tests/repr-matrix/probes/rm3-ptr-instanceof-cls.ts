class C {}
function f(x: number[]): void { console.log(x instanceof C); }
const xs: any[] = [null];
f(xs[5]); f(xs[0]); f([1]);
