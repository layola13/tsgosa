const a: number[] = [1]; const b: number[] | string = a; if (typeof b !== "string") { b[0] = 9; } console.log(a[0]);
