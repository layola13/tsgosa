function report(label: string, value: Date): void {
  console.log(label);
  console.log(Boolean(value));
  console.log(!value);
  if (value) console.log("present");
  else console.log("absent");
  const selected = value ?? new Date(100);
  console.log(String(selected.getTime()));
}

report("epoch", new Date(0));
report("ordinary date", new Date(1000));
report("invalid numeric date", new Date(NaN));
report("invalid parsed date", new Date("not a date"));

// Pass the two absent kinds through the same Date slot and consumers.
const nullable: any[] = [null];
report("undefined", nullable[5]);
report("null", nullable[0]);
