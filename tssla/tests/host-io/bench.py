#!/usr/bin/env python3
# Interleaved A/B: wall median/min + minor faults (wait4 rusage) per run.
import os, statistics, subprocess, sys, time
os.chdir(os.path.dirname(os.path.abspath(__file__)))
ENV = dict(os.environ, LC_ALL="C")

def run_once(cmd):
    t = time.perf_counter()
    p = subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, env=ENV)
    _, status, ru = os.wait4(p.pid, 0)
    return (time.perf_counter() - t) * 1e3, ru.ru_minflt

def ab(label, cases, reps=15):
    ts = {k: [] for k in cases}
    fs = {k: [] for k in cases}
    for i in range(reps + 3):
        for k, cmd in cases.items():
            ms, flt = run_once(cmd)
            if i >= 3:
                ts[k].append(ms); fs[k].append(flt)
    print(label, "load", [round(x, 2) for x in os.getloadavg()],
          " ".join(f"{k}={statistics.median(v):.2f}/{min(v):.2f}ms flt{int(statistics.median(fs[k]))}"
                   for k, v in ts.items()), flush=True)

B = {"base": "./sagrep-base", "stream": "./sagrep-stream"}
rounds = int(sys.argv[1]) if len(sys.argv) > 1 else 2
for r in range(rounds):
    ab("high", {k: [v, "-F", "--", "needle-xyz", "corpus/high.txt"] for k, v in B.items()}, 15)
    ab("-i", {k: [v, "-F", "-i", "--", "NEEDLE-XYZ", "corpus/high.txt"] for k, v in B.items()}, 15)
    ab("-c", {k: [v, "-F", "-c", "--", "needle-xyz", "corpus/high.txt"] for k, v in B.items()}, 15)
    ab("bin50m", {k: [v, "-F", "--", "needle-xyz", "corpus/bin100-50m.bin"] for k, v in B.items()}, 15)
    ab("-n", {k: [v, "-F", "-n", "--", "needle-xyz", "corpus/high.txt"] for k, v in B.items()}, 15)
