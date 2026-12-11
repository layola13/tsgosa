function f(a: number[], b: number[]): void { console.log(a === b); } const x: number[] = [1]; f(x, x); f(x, [1]);
