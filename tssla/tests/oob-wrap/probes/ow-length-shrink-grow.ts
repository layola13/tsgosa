const ns: number[] = [10, 20, 30];
ns.length = 1;
console.log(ns.length);
console.log(ns[1] === undefined);
ns.length = 5;
console.log(ns.length);
console.log(ns[4] === undefined);
console.log(ns[0]);
