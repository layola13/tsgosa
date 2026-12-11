function spareAndIndependent(): void {
  const a: boolean[] = [];
  a.push(false);
  const b: boolean[] = a;
  const other: boolean[] = [false];
  b[0] = true;
  b.push(false);
  other.push(true);
  console.log(a === b, a !== other, a.length, b.length, other.length, a[0], b[1], other[0], other[1]);
}
function rebound(): void {
  const a: boolean[] = [false];
  let b = a;
  b = [true];
  b.push(false);
  console.log(a !== b, a.length, b.length, a[0], b[0], b[1]);
}
spareAndIndependent();
rebound();
