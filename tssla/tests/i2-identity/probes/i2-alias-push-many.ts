const a: number[] = [1]; const b: number[] = a; for (let i = 0; i < 20; i++) { b.push(i); } console.log(a.length); console.log(a[20]);
