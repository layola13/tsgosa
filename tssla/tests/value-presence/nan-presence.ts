function report(label: string, value: number): void {
  console.log(label);
  console.log(String(value));
  console.log(typeof value);
  console.log(value === undefined);
  console.log(value === null);
  console.log(String(value ?? 7));
}

report("parseFloat failure", parseFloat("no number"));
report("parseInt failure", parseInt("no number", 10));
report("Date.parse failure", Date.parse("not a date"));
report("invalid Date getter", new Date("not a date").getUTCFullYear());
report("NaN literal", NaN);
report("valid parseFloat", parseFloat("2.5"));
report("valid parseInt", parseInt("10", 2));
report("present zero", 0);

// The dynamic boundary supplies null/undefined to a numeric slot. Their
// established absence encodings must still trigger ?? and keep their identity.
const nullable: any[] = [null];
report("undefined", nullable[5]);
report("null", nullable[0]);
