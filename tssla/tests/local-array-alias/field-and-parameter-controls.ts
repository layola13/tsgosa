function append(values: number[]): number {
  return values.push(2);
}
function main(): void {
  const a: number[] = [];
  a.push(1);
  const b = a;
  console.log(append(b), a === b, a.length, b.length, a[1], b[1]);

  const owner: { items: number[] } = { items: [1, 2] };
  const fieldAlias = owner.items;
  fieldAlias.push(3);
  console.log(owner.items === fieldAlias, owner.items.length, fieldAlias.length, owner.items[2]);

  owner.items = [10, 20, 30];
  fieldAlias.push(4, 5);
  console.log(owner.items !== fieldAlias, owner.items.length, fieldAlias.length, owner.items[0], fieldAlias[4]);
}
main();
