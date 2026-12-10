function f(x: Date): void { console.log(x ?? "FB"); console.log(!x); console.log(typeof x); console.log(x === undefined); console.log(x === null); }
const xs: any[] = [null];
f(xs[5]); f(xs[0]); f(new Date(0));
