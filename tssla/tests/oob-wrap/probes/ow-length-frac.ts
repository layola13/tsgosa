const ns: number[] = [10, 20];
try {
  ns.length = 1.5;
  console.log("set");
} catch (e) {
  console.log("throw");
}
console.log(ns.length);
console.log(ns[0]);
