// sagrep (tsa/Sunny first version): literal search core in the TSA subset.
// No fs/argv host API exists in TSA yet, so this is the pure search kernel
// plus a demo main over an embedded corpus. Semantics mirror grep -F:
// print lines containing the literal pattern; -n line numbers, -i ASCII
// case-insensitive, -c count only. Exit-code convention is returned by
// sagrepRun (0 match, 1 no match, 2 empty pattern).

export function foldCode(code: number): number {
  if (code >= 65 && code <= 90) return code + 32;
  return code;
}

// Boyer-Moore-Horspool search for pat in text[start..end); -1 if absent.
export function findIn(text: string, start: number, end: number, pat: string, fold: boolean): number {
  const m: number = pat.length;
  if (m === 0) return start;
  const skip: number[] = [];
  for (let i: number = 0; i < 256; i++) skip.push(m);
  for (let i: number = 0; i < m - 1; i++) {
    let c: number = pat.charCodeAt(i);
    if (fold) c = foldCode(c);
    if (c < 256) skip[c] = m - 1 - i;
  }
  let pos: number = start;
  const last: number = end - m;
  while (pos <= last) {
    let j: number = m - 1;
    while (j >= 0) {
      let tc: number = text.charCodeAt(pos + j);
      let pc: number = pat.charCodeAt(j);
      if (fold) { tc = foldCode(tc); pc = foldCode(pc); }
      if (tc !== pc) break;
      j = j - 1;
    }
    if (j < 0) return pos;
    let bc: number = text.charCodeAt(pos + m - 1);
    if (fold) bc = foldCode(bc);
    if (bc < 256) pos = pos + skip[bc];
    else pos = pos + 1;
  }
  return -1;
}

export function sagrepRun(text: string, pat: string, lineNumbers: boolean, fold: boolean, countOnly: boolean): number {
  if (pat.length === 0) return 2;
  let matches: number = 0;
  let lineNo: number = 1;
  let start: number = 0;
  const n: number = text.length;
  while (start < n) {
    let end: number = start;
    while (end < n && text.charCodeAt(end) !== 10) end = end + 1;
    if (findIn(text, start, end, pat, fold) >= 0) {
      matches = matches + 1;
      if (!countOnly) {
        const line: string = text.slice(start, end);
        if (lineNumbers) console.log(lineNo + ":" + line);
        else console.log(line);
      }
    }
    lineNo = lineNo + 1;
    start = end + 1;
  }
  if (countOnly) console.log(matches);
  if (matches > 0) return 0;
  return 1;
}

const corpus: string = "needle\nNeEdLe\nnot it\nneedle needle\n\nlast needle";
const rc: number = sagrepRun(corpus, "needle", true, false, false);
console.log("rc=" + rc);
