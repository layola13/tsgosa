import os, resource, statistics, subprocess, sys, time
os.chdir("/media/vdb/sunny/sagrep-lowresid")
P = "needle-xyz"
def run(cmd):
    e = dict(os.environ, LC_ALL="C")
    r0 = resource.getrusage(resource.RUSAGE_CHILDREN)
    t = time.perf_counter()
    subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, env=e)
    wall = (time.perf_counter() - t) * 1e3
    r1 = resource.getrusage(resource.RUSAGE_CHILDREN)
    cpu = ((r1.ru_utime - r0.ru_utime) + (r1.ru_stime - r0.ru_stime)) * 1e3
    return wall, cpu, r1.ru_minflt - r0.ru_minflt
cells = {
 "low":    ["-F", "--", P, "low.txt"],
 "lowmiss":["-F", "--", "needle-zzz-absent", "low.txt"],
 "high":   ["-F", "--", P, "corpus/high.txt"],
 "-i":     ["-i", "-F", "--", "NEEDLE-XYZ", "corpus/high.txt"],
 "-c":     ["-F", "-c", "--", P, "corpus/high.txt"],
 "-n":     ["-n", "-F", "--", P, "corpus/high.txt"],
 "empty":  ["-F", "--", P, "/dev/null"],
}
names = sys.argv[1:] or ["base", "bgrep"]
for rnd in range(2):
    print(f"== round {rnd+1} load {[round(x,2) for x in os.getloadavg()]}", flush=True)
    for label, args in cells.items():
        data = {k: [] for k in names}
        for i in range(18):
            for k in names:
                b = "./bgrep" if k == "bgrep" else f"./sagrep-{k}"
                v = run([b] + args)
                if i >= 3: data[k].append(v)
        for k, vs in data.items():
            med = [statistics.median([v[j] for v in vs]) for j in range(3)]
            mn = [min(v[j] for v in vs) for j in range(3)]
            q1 = sorted(v[1] for v in vs)[len(vs)//4]
            print(f"  {label:9s} {k:7s} wall med/min {med[0]:8.2f}/{mn[0]:8.2f} cpu med/q1/min {med[1]:8.2f}/{q1:8.2f}/{mn[1]:8.2f} minflt med {int(med[2])} min {int(mn[2])}", flush=True)
print("== taskset scaling low/lowmiss/high")
for label, args in [("low", cells["low"]), ("lowmiss", cells["lowmiss"]), ("high", cells["high"])]:
    for cpus in ["0", "0-1", "0-3", "0-5", "0-7"]:
        data = {k: [] for k in names}
        for i in range(13):
            for k in names:
                b = "./bgrep" if k == "bgrep" else f"./sagrep-{k}"
                v = run(["taskset", "-c", cpus, b] + args)
                if i >= 3: data[k].append(v)
        for k, vs in data.items():
            med = [statistics.median([v[j] for v in vs]) for j in range(3)]
            mn = [min(v[j] for v in vs) for j in range(3)]
            print(f"  {label:9s} cpus={cpus:4s} {k:7s} wall med/min {med[0]:8.2f}/{mn[0]:8.2f} cpu med/min {med[1]:8.2f}/{mn[1]:8.2f} minflt med {int(med[2])} min {int(mn[2])}", flush=True)
print("PRICE_BENCH_DONE")
