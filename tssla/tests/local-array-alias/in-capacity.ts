function main(): void {
  const original: number[] = [];
  original.push(1);
  const alias = original;
  alias[0] = 8;
  alias.push(2);
  console.log(original === alias, original.length, alias.length, original[0], alias[0], original[1], alias[1]);
}
main();
