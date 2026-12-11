const ns: number[] = [10, 20];
try {
  ns.length = 4294967295;
  console.log("set");
} catch (e) {
  console.log("throw");
}
console.log(ns.length);
console.log(ns[0]);
