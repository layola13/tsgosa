class C { x: number = 1; } class D extends C { y: number = 2; } const a = new D(); const b: C = a; console.log(b instanceof D); console.log(b instanceof C);
