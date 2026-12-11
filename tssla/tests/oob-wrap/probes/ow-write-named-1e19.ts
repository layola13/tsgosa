const ns: number[] = [10, 20];
const i: number = 1e19;
ns[i] = 99;
console.log(ns.length);
console.log(ns[0]);
ns.push(30);
console.log(ns.length);
console.log(ns[2]);
