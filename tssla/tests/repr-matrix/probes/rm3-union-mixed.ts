function f(x: number | string): void { console.log(x); console.log(typeof x); console.log(!x); }
f(42); f("hi"); f(0); f("");
