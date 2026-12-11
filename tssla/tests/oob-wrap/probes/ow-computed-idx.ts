const ns: number[] = [10, 20];
const i: number = 4294967295 + 1;
ns[i] = 99;
console.log(ns.length);
console.log(ns[0]);
const j: number = 9007199254740992 + 1;
console.log(ns[j] === undefined);
