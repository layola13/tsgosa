interface I { x: number; } class C implements I { x: number = 1; } const a = new C(); const v: I = a; v.x = 9; console.log(a.x);
