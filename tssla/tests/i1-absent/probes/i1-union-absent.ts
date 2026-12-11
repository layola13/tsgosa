function f(x: number | string): void { console.log(typeof x); console.log(x); console.log(x === undefined); }
const xs: any[] = [null]; f(xs[5]); f(xs[0]); f(42); f("hi");
