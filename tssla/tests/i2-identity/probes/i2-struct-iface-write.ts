interface I { x: number; } const a = { x: 1, y: 2 }; const v: I = a; v.x = 9; console.log(a.x);
