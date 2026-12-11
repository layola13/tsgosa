const a: number[] = [1]; const b: number[] | undefined = a; if (b !== undefined) { b[0] = 9; } console.log(a[0]);
