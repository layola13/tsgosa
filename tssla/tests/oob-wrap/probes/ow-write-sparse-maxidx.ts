const ns: number[] = [10];
const i: number = 4294967294;
ns[i] = 99;
console.log(ns.length);
console.log(ns[i]);
console.log(ns[0]);
