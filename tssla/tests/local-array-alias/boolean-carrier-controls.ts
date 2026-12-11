function append(values: boolean[]): number {
  return values.push(false);
}
function main(): void {
  const a: boolean[] = [];
  a.push(true);
  const b: boolean[] = a;
  console.log(append(b), a === b, a.length, b.length, a[1], b[1]);

  const owner: { items: boolean[] } = { items: [true, false] };
  const items: boolean[] = owner.items;
  items.push(true);
  console.log(owner.items === items, owner.items.length, items.length, owner.items[2]);

  owner.items = [false, false, false];
  items.push(false, true);
  console.log(owner.items !== items, owner.items.length, items.length, owner.items[0], items[4]);
}
main();
