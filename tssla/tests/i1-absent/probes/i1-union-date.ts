function f(x: number | Date): void { console.log(typeof x); console.log(x); }
const xs: any[] = [null]; f(xs[5]); f(new Date(0)); f(7);
