const xs: (number | undefined)[] = [1];
const i: number = 4294967296;
xs[i] = 99;
console.log(xs.length);
console.log(xs[0]);
