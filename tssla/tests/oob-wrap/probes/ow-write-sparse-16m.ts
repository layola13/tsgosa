const ns: number[] = [10];
const i: number = 16777216;
ns[i] = 99;
console.log(ns.length);
console.log(ns[i]);
console.log(ns[100] === undefined);
console.log(ns[0]);
