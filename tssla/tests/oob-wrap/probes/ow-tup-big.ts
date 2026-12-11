const t: [number, string] = [1, "a"];
const i: number = 4294967296;
console.log(t[i]);
t[i] = 99;
console.log(t[0]);
console.log(t.length);
