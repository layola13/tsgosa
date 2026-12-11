function spareAndIndependent(): void {
  const a: string[] = [];
  a.push('first');
  const b: string[] = a;
  const other: string[] = ['separate'];
  b[0] = '';
  b.push('second');
  other.push('different');
  console.log(a === b, a !== other, a.length, b.length, other.length, a[0], b[1], other[0], other[1]);
}
function rebound(): void {
  const a: string[] = ['before'];
  let b = a;
  b = ['after'];
  b.push('append');
  console.log(a !== b, a.length, b.length, a[0], b[0], b[1]);
}
spareAndIndependent();
rebound();
