function f(x: string | undefined): void { console.log(x); console.log(`${x}`); console.log(x === undefined); console.log(typeof x); console.log(!x); console.log(x ?? "FB"); }
f(undefined); f("hi");
