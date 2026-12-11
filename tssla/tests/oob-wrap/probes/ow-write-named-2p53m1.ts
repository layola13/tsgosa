const ns: number[] = [10, 20];
const i: number = 9007199254740991;
ns[i] = 99;
console.log(ns.length);
console.log(ns[0]);
ns.push(30);
console.log(ns.length);
console.log(ns[2]);
