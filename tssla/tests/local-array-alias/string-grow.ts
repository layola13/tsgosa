function main(): void {
  const original: string[] = ['alpha', ''];
  const first: string[] = original;
  const second = first;
  console.log(original === first, first === second, original.length, first.length, second[1], original[0]);
  console.log(first.push('雪'));
  console.log(original === second, original.length, first.length, second.length, original[2], second[2]);
  console.log(original.push('bravo', 'é', '', 'delta', 'echo', 'zulu'));
  console.log(original === first, first === second, original.length, first.length, second.length, original[8], second[4]);
}
main();
