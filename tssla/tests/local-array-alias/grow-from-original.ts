function main(): void {
  const original = [1, 2];
  const first = original;
  const second = first;
  console.log(original.push(3, 4, 5)); // 2 -> 4 -> 8 capacity
  console.log(original === first, first === second, original.length, first.length, second.length);
  console.log(original[4], first[4], second[4]);
  console.log(second.push(6, 7, 8, 9)); // cross the next capacity through another binding
  console.log(original === second, original.length, first.length, second.length, original[8], first[8], second[8]);
}
main();
