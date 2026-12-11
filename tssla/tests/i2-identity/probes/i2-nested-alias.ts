const inner: number[] = [1]; const o = { v: inner }; o.v[0] = 9; console.log(inner[0]); console.log(o.v === inner);
