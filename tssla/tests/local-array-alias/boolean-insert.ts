function indexWrite(): void {
  const a: boolean[] = [false, true];
  const b: boolean[] = a;
  b[2] = false;
  console.log(a === b, a.length, b.length, a[1], a[2], b[2]);
}
function insert(): void {
  const a: boolean[] = [false, true];
  const b: boolean[] = a;
  console.log(a.unshift(true));
  const removed: boolean[] = b.splice(2, 0, false, true);
  console.log(a === b, a.length, b.length, a[0], b[1], a[2], b[3], removed.length);
}
indexWrite();
insert();
