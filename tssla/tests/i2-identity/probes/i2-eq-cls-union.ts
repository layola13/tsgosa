class C { x: number = 1; } const a = new C(); const b: C | string = a; console.log(b === a);
