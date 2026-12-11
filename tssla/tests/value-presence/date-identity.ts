function same(label: string, a: Date, b: Date): void {
  console.log(label);
  console.log(a === b);
  console.log(a !== b);
  console.log(a == b);
}

function forward(value: Date): Date {
  return value;
}

const original = new Date(0);
same("same reference", original, original);
same("distinct at the same time", original, new Date(0));
same("forwarded alias", original, forward(original));
same("copy constructor", original, new Date(original));
const invalid = new Date("not a date");
same("same invalid reference", invalid, forward(invalid));
same("distinct invalid references", invalid, new Date(NaN));

const alias = original;
const box = { date: original };
const values: Date[] = [original];
const copy = new Date(original);
function retime(value: Date): void {
  console.log(value.setTime(1234));
}
retime(alias);
console.log(original.getTime());
console.log(box.date.getTime());
console.log(values[0]!.getTime());
console.log(copy.getTime());
same("still identical after a mutation", box.date, values[0]!);

const clipped = new Date(10.9);
console.log(clipped.getTime());
console.log(clipped.setTime(-20.9));
console.log(clipped.getTime());
const outside = new Date(8_640_000_000_000_001);
console.log(Boolean(outside));
console.log(String(outside.getTime()));
