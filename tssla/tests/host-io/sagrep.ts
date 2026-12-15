// sagrep (tsa): grep -F literal search CLI.
// Host IO surface: hostArgc/hostArgv/hostIsDir/hostListDir/hostGrep/
// hostGrepStdin/hostEprint/hostExit (translator intrinsics, SA prelude
// over sa_std env/fs/io). Kernel: memchr line split + memchr/memcmp
// literal match (case-fold variant for -i), buffered stdout.
declare function hostArgc(): number;
declare function hostArgv(i: number): string;
declare function hostCmdline(): string;
declare function hostIsDir(path: string): boolean;
declare function hostListDir(path: string): string;
declare function hostGrep(path: string, pat: string, prefix: string, flags: number): number;
declare function hostGrepStdin(pat: string, prefix: string, flags: number): number;
declare function hostEprint(s: string): void;
declare function hostExit(code: number): void;
declare function hostWalk(path: string, display: string, pat: string, flags: number, mode: number): number;

let optN = false;
let optC = false;
let optI = false;
let optL = false;
let optR = false;
let optFollow = false;
let optFiles = false;
let pattern = "";
let havePattern = false;
let paths: string[] = [];
let anyMatch = false;
let anyError = false;
let filesOut = "";

function flags(): number {
  let f = 0;
  if (optN) f += 1;
  if (optC) f += 2;
  if (optI) f += 4;
  if (optL) f += 8;
  return f;
}

function grepFile(path: string, prefix: string): void {
  const r = hostGrep(path, pattern, prefix, flags());
  if (r < 0) {
    hostEprint("sagrep: " + path + ": No such file or directory\n");
    anyError = true;
  } else if (r > 0) {
    anyMatch = true;
  }
}

function walk(path: string, display: string): void {
  const r = hostWalk(path, display, pattern, flags(), (optFiles ? 1 : 0) + (optFollow ? 2 : 0));
  if (r < 0) {
    if (r < -100000000) { anyError = true; if (r + 1000000000 > 0) anyMatch = true; }
    else anyError = true;
  } else if (r > 0 && !optFiles) {
    anyMatch = true;
  }
}


// argv from one /proc/self/cmdline read: hostCmdline escapes
// 0x00 -> 01 01 (arg separator) and 0x01 -> 01 02.
function parseArgs(): string[] {
  const raw = hostCmdline();
  const args: string[] = [];
  let cur = "";
  for (let i = 0; i < raw.length; i++) {
    const ch = raw.charAt(i);
    if (ch === "\x01") {
      const nx = raw.charAt(i + 1);
      i++;
      if (nx === "\x01") { args.push(cur); cur = ""; }
      else { cur += "\x01"; }
    } else {
      cur += ch;
    }
  }
  return args;
}

function main(): void {
  const argv = parseArgs();
  const argc = argv.length;
  let i = 1;
  let noMoreOpts = false;
  while (i < argc) {
    const arg = argv[i];
    if (!noMoreOpts && arg === "--") {
      noMoreOpts = true;
    } else if (!noMoreOpts && !havePattern && !optFiles && arg.length > 1 && arg.charAt(0) === "-") {
      if (arg === "--files") {
        optFiles = true;
      } else {
        for (let j = 1; j < arg.length; j++) {
          const ch = arg.charAt(j);
          if (ch === "F") { /* literal is the only mode */ }
          else if (ch === "n") optN = true;
          else if (ch === "c") optC = true;
          else if (ch === "i") optI = true;
          else if (ch === "l") optL = true;
          else if (ch === "r") optR = true;
          // GNU -R: follow all symlinks; sticky (-r does not unset).
          else if (ch === "R") { optR = true; optFollow = true; }
          else {
            hostEprint("sagrep: unsupported option -- '" + ch + "'\n");
            hostExit(2);
          }
        }
      }
    } else if (!havePattern && !optFiles) {
      pattern = arg;
      havePattern = true;
    } else {
      paths.push(arg);
    }
    i += 1;
  }
  if (optFiles) {
    if (paths.length === 0) paths.push(".");
    for (let k = 0; k < paths.length; k++) {
      const p = paths[k];
      if (hostIsDir(p)) walk(p, p);
      else filesOut += p + "\n";
    }
    if (filesOut.length > 0) console.log(filesOut.slice(0, filesOut.length - 1));
    hostExit(anyError ? 2 : 0);
  }
  if (havePattern && pattern === "") {
    hostEprint("sagrep: empty pattern\n");
    hostExit(2);
  }
  if (!havePattern) {
    hostEprint("usage: sagrep [-F] [-n] [-c] [-i] [-l] [-r] [-R] PATTERN [FILE...]\n");
    hostExit(2);
  }
  if (paths.length === 0) {
    // GNU: -r/-R with no operand searches cwd, relative paths.
    if (optR) {
      walk(".", "");
      if (anyError) hostExit(2);
      hostExit(anyMatch ? 0 : 1);
    }
    const r = hostGrepStdin(pattern, "", flags());
    hostExit(r > 0 ? 0 : 1);
  }
  // GNU: filename prefix iff >1 operand; -r single file/stdin
  // operand gets no prefix (walked dir files prefix in hostWalk).
  const multi = paths.length > 1;
  for (let k = 0; k < paths.length; k++) {
    const p = paths[k];
    if (hostIsDir(p)) {
      if (optR) {
        walk(p, p);
      } else {
        hostEprint("sagrep: " + p + ": Is a directory\n");
        anyError = true;
      }
    } else if (p === "-") {
      const r = hostGrepStdin(pattern, optL ? "(standard input)" : multi ? "(standard input):" : "", flags());
      if (r > 0) anyMatch = true;
    } else {
      grepFile(p, optL ? p : multi ? p + ":" : "");
    }
  }
  if (anyError) hostExit(2);
  hostExit(anyMatch ? 0 : 1);
}

main();
