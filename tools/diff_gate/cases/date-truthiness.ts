const epoch = new Date(0);
const invalid = new Date(NaN);
console.log(epoch ? "present" : "missing");
console.log(!invalid);
