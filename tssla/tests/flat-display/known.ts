function numbers(values: number[]): void {
  const boxed: any = values;
  const alias = boxed;
  console.log(alias);
  console.log(String(alias));
  console.log("%s", alias);
}

function flags(values: boolean[]): void {
  const boxed: any = values;
  console.log(boxed);
  console.log(String(boxed));
}

function records(): void {
  const boxed: any = { zed: 2, alpha: false };
  console.log(boxed);
  console.log(String(boxed));
  console.log("%s", boxed);
  console.log({} as any);
}

numbers([]);
numbers([1, 2]);
numbers([0 / -1, NaN, Infinity, -Infinity]);
numbers([9_007_199_254_740_991, -9_007_199_254_740_991, 7, 8]);
flags([true, false]);
records();
