const ns: number[] = [10];
const i: number = 16777216;
ns[i] += 1;
console.log(ns.length);
console.log(ns[i] === undefined);
console.log(ns[0]);
