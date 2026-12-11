function display(value: Date): void {
  console.log(String(value));
  console.log(`template: ${value}`);
  console.log(value.toString());
  console.log(JSON.stringify(value));
  console.log(value ?? "fallback");
}

const epoch = new Date(0);
display(epoch);
console.log(epoch.toISOString());
display(new Date("not a date"));
