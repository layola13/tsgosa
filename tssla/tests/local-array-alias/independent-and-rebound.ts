function independent(): void {
  const a: number[] = [1, 2];
  const b: number[] = a;
  const other: number[] = [1, 2];
  const otherAlias: number[] = other;
  a[0] = 10;
  otherAlias[1] = 20;
  console.log(a === b, other === otherAlias, a !== other, a[0], b[0], other[0], otherAlias[1]);
}
function rebound(): void {
  let original: number[] = [1, 2];
  const alias = original;
  original = [10, 20];
  alias.push(3);
  console.log(original !== alias, original.length, alias.length, original[0], alias[2]);

  const immutable: number[] = [1, 2];
  let variant = immutable;
  variant = [10, 20];
  variant.push(30);
  console.log(immutable !== variant, immutable.length, variant.length, immutable[0], variant[2]);
}
independent();
rebound();
