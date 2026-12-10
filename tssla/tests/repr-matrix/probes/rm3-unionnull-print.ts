function f(x: number | null): void { console.log(x); console.log(`${x}`); console.log(x === null); console.log(typeof x); console.log(!x); console.log(x ?? "FB"); }
f(null); f(42);
