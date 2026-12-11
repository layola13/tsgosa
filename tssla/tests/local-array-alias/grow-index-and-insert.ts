function indexWrite(): void {
  const original: number[] = [1, 2];
  const alias: number[] = original;
  alias[2] = 3;
  console.log(original === alias, original.length, alias.length, original[2], alias[2]);
}
function insert(): void {
  const original: number[] = [1, 2];
  const alias: number[] = original;
  console.log(alias.unshift(0));
  const removed: number[] = original.splice(2, 0, 8, 9);
  console.log(original === alias, original.length, alias.length, original[2], alias[3], removed.length);
}
indexWrite();
insert();
