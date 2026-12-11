function main(): void {
  const original: boolean[] = [false, true];
  const first: boolean[] = original;
  const second = first;
  console.log(original === first, first === second, original.length, first.length, original[0], second[1]);
  console.log(first.push(false));
  console.log(original === second, original.length, first.length, second.length, original[2], second[2]);
  console.log(original.push(true, false, true, false, true, false));
  console.log(original === first, first === second, original.length, first.length, second.length, original[8], second[8]);
}
main();
