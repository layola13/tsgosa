function main(): void {
  const original: number[] = [1, 2];
  const alias: number[] = original;
  console.log(original === alias, original.length, alias.length, original[0], alias[1]);
  console.log(alias.push(3));
  console.log(original === alias, original.length, alias.length, original[2], alias[2]);
}
main();
