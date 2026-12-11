function compareUnion(a: Date | number, b: Date | number): void {
  console.log(a === b);
}
function compareOptional(a: Date | null | undefined, b: Date | null | undefined): void {
  console.log(a === b);
  console.log(a == b);
}
const x = new Date(1234);
const sameTime = new Date(1234);
compareUnion(x, x);
compareUnion(x, sameTime);
compareUnion(x, 1234);
compareUnion(1234, 1234);
compareOptional(x, x);
compareOptional(x, sameTime);
compareOptional(null, undefined);
compareOptional(null, null);

function inspect(value: Date | undefined): void {
  console.log(value ?? "fallback");
}
inspect(x);
inspect(undefined);
