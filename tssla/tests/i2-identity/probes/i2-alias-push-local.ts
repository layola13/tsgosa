function f(): void { const a: number[] = [1]; const b: number[] = a; b.push(2); console.log(a.length); } f();
