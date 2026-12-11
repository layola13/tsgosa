function f(x: Date | undefined | null): void { console.log(x ?? "FB"); console.log(typeof x); console.log(x); }
f(undefined); f(null); f(new Date(0));
