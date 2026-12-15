#!/usr/bin/env python3
# ftest_fifo: sagrep fifo vs GNU grep -F exact (rc/stdout sorted/stderr norm).
import os, subprocess, threading, shutil, sys, time
SA = sys.argv[1] if len(sys.argv) > 1 else "./sagrep-stream"
ROOT = "/media/vdb/sunny/sagrep-stream/ftree"
shutil.rmtree(ROOT, ignore_errors=True)
os.makedirs(ROOT + "/sub")
open(ROOT + "/a.txt", "w").write("hello needle\nfoo\n")
open(ROOT + "/sub/b.txt", "w").write("needle here\nbar\n")
os.mkfifo(ROOT + "/pipe1")
os.mkfifo(ROOT + "/sub/pipe2")
PIPEX = "/media/vdb/sunny/sagrep-stream/pipeX"
try: os.unlink(PIPEX)
except FileNotFoundError: pass
os.mkfifo(PIPEX)
os.symlink(PIPEX, ROOT + "/linkpipe")
os.symlink("a.txt", ROOT + "/linkfile")
BIG = ("x needle y\n" * 30000)  # ~330KB > 256K readbuf

def writer(path, data, delay=0, rounds=1):
    def go():
        for _ in range(rounds):
            try:
                fd = os.open(path, os.O_WRONLY)
                if delay:
                    half = len(data) // 2
                    os.write(fd, data[:half].encode()); time.sleep(delay)
                    os.write(fd, data[half:].encode())
                else:
                    os.write(fd, data.encode())
                os.close(fd)
            except BrokenPipeError:
                pass
    return threading.Thread(target=go, daemon=True)

def run(exe_args, writers=(), timeout=8):
    ts = [writer(p, d, dl, r[0] if r else 1) for p, d, dl, *r in writers]
    [t.start() for t in ts]
    try:
        p = subprocess.run(exe_args, capture_output=True, text=True, timeout=timeout)
        r = (p.returncode, p.stdout, p.stderr)
    except subprocess.TimeoutExpired:
        r = ("TIMEOUT", "", "")
    [t.join(0.3) for t in ts]
    return r

def norm(err, exe):
    return err.replace(exe + ": ", "PROG: ").replace("grep: ", "PROG: ")

fails = []; total = 0
def check(label, args, writers=(), sort_out=True, timeout=8):
    global total; total += 1
    g = run(["grep", "-F"] + args, writers, timeout)
    s = run([SA] + args, writers, timeout)
    go = "\n".join(sorted(g[1].splitlines())) if sort_out else g[1]
    so = "\n".join(sorted(s[1].splitlines())) if sort_out else s[1]
    ok = g[0] == s[0] and go == so and norm(g[2], "grep") == norm(s[2], "sagrep")
    if not ok:
        fails.append(label)
        print(f"FAIL {label}: gnu rc={g[0]} out={g[1][:200]!r} err={g[2]!r}")
        print(f"     sa  rc={s[0]} out={s[1][:200]!r} err={s[2]!r}")
    else:
        print(f"ok {label} rc={g[0]}")

W1 = [(ROOT + "/pipe1", "pipe needle\nzzz\n", 0),
      (ROOT + "/sub/pipe2", "pipe2 needle\n", 0)]
# -R tree includes fifos (linkpipe = second open of pipe1: writer opens twice)
W1L = [(ROOT + "/pipe1", "pipe needle\nzzz\n", 0),
       (PIPEX, "pipe needle\nzzz\n", 0),
       (ROOT + "/sub/pipe2", "pipe2 needle\n", 0)]
for flags in [[], ["-c"], ["-l"], ["-n"], ["-i"], ["-n", "-i"]]:
    check(f"-R {' '.join(flags)}", ["-R"] + flags + ["needle", ROOT], W1L)
check("-R absent", ["-R", "absentpat", ROOT], W1L)
check("-r tree skips fifo", ["-r", "needle", ROOT])
check("-r -c tree", ["-rc", "needle", ROOT])
check("-R slow writer", ["-R", "needle", ROOT],
      [(ROOT + "/pipe1", "slow needle\nmore needle\n", 0.6),
       (PIPEX, "slow needle\nmore needle\n", 0.6),
       (ROOT + "/sub/pipe2", "pipe2 needle\n", 0)], timeout=10)
check("-R big fifo >256K", ["-R", "-c", "needle", ROOT],
      [(ROOT + "/pipe1", BIG, 0),
       (PIPEX, BIG, 0),
       (ROOT + "/sub/pipe2", "pipe2 needle\n", 0)], timeout=15)
check("fifo operand", ["needle", ROOT + "/pipe1"],
      [(ROOT + "/pipe1", "op needle\n", 0)], sort_out=False)
check("fifo operand -c", ["-c", "needle", ROOT + "/pipe1"],
      [(ROOT + "/pipe1", "op needle\nop needle\n", 0)], sort_out=False)
check("fifo operand slow", ["needle", ROOT + "/pipe1"],
      [(ROOT + "/pipe1", "a needle\nb needle\n", 0.6)], sort_out=False, timeout=10)
check("fifo operand big -c", ["-c", "needle", ROOT + "/pipe1"],
      [(ROOT + "/pipe1", BIG, 0)], sort_out=False, timeout=15)
check("-r fifo operand", ["-r", "needle", ROOT + "/pipe1"],
      [(ROOT + "/pipe1", "op needle\n", 0)], sort_out=False)
check("-R fifo operand", ["-R", "needle", ROOT + "/pipe1"],
      [(ROOT + "/pipe1", "op needle\n", 0)], sort_out=False)
# no-writer blocking parity (both timeout)
for label, args in [("-R no writer blocks", ["-R", "needle", ROOT]),
                    ("fifo operand no writer blocks", ["needle", ROOT + "/pipe1"])]:
    total += 1
    g = run(["grep", "-F"] + args, (), timeout=2)
    s = run([SA] + args, (), timeout=2)
    if g[0] == "TIMEOUT" and s[0] == "TIMEOUT":
        print(f"ok {label} both block")
    else:
        fails.append(label); print(f"FAIL {label}: gnu={g[0]} sa={s[0]}")
# --files -R lists fifo (SA spec; GNU equiv -R -l '' blocks, compare set vs expected)
total += 1
s = run([SA, "-R", "--files", ROOT], (), timeout=5)
listed = sorted(s[1].splitlines())
expect = sorted([ROOT + "/a.txt", ROOT + "/sub/b.txt", ROOT + "/pipe1",
                 ROOT + "/sub/pipe2", ROOT + "/linkpipe", ROOT + "/linkfile"])
if s[0] == 0 and listed == expect:
    print("ok --files -R lists fifo+links")
else:
    fails.append("--files -R"); print(f"FAIL --files -R rc={s[0]} out={s[1]!r} expect={expect}")
total += 1
s = run([SA, "--files", "-R", ROOT], (), timeout=5)
if s[0] == 0 and sorted(s[1].splitlines()) == expect:
    print("ok --files -R order")
else:
    fails.append("--files -R order"); print(f"FAIL --files -R order rc={s[0]} out={s[1]!r}")
total += 1
s = run([SA, "--files", ROOT], (), timeout=5)
exp2 = sorted([ROOT + "/a.txt", ROOT + "/sub/b.txt"])
if s[0] == 0 and sorted(s[1].splitlines()) == exp2:
    print("ok --files plain regular only")
else:
    fails.append("--files plain"); print(f"FAIL --files plain rc={s[0]} out={s[1]!r}")

print(f"ftest_fifo {total - len(fails)}/{total}" + (f" FAILS={fails}" if fails else ""))
sys.exit(1 if fails else 0)
