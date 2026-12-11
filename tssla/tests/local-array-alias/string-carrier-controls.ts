function append(values: string[]): number {
  return values.push('add');
}
function main(): void {
  const a: string[] = [];
  a.push('initial');
  const b: string[] = a;
  console.log(append(b), a === b, a.length, b.length, a[1], b[1]);

  const owner: { items: string[] } = { items: ['before', ''] };
  const items: string[] = owner.items;
  items.push('third');
  console.log(owner.items === items, owner.items.length, items.length, owner.items[2]);

  owner.items = ['after', 'other', 'new'];
  items.push('fourth', 'fifth');
  console.log(owner.items !== items, owner.items.length, items.length, owner.items[0], items[4]);
}
main();
