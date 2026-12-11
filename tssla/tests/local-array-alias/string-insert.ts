function indexWrite(): void {
  const a: string[] = ['a', 'b'];
  const b: string[] = a;
  b[2] = '札';
  console.log(a === b, a.length, b.length, a[1], a[2], b[2]);
}
function insert(): void {
  const a: string[] = ['a', 'b'];
  const b: string[] = a;
  console.log(a.unshift('start'));
  const removed: string[] = b.splice(2, 0, '', '雪');
  console.log(a === b, a.length, b.length, a[0], b[1], a[2], b[3], removed.length);
}
indexWrite();
insert();
