import os, resource, statistics, subprocess, sys, time
os.chdir("/media/vdb/sunny/sagrep-missminflt")
SCI = "/media/vdb/beacon-work/sci/src"
def run(cmd, env_extra=None):
    e = dict(os.environ, LC_ALL="C")
    if env_extra: e.update(env_extra)
    r0 = resource.getrusage(resource.RUSAGE_CHILDREN)
    t = time.perf_counter()
    subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, env=e)
    wall = (time.perf_counter() - t) * 1e3
    r1 = resource.getrusage(resource.RUSAGE_CHILDREN)
    cpu = ((r1.ru_utime - r0.ru_utime) + (r1.ru_stime - r0.ru_stime)) * 1e3
    return wall, cpu, r1.ru_minflt - r0.ru_minflt
B = ["-F", "--no-config", "--no-unicode", "--color=never", "--no-heading"]
# label -> (sa args, bgrep args)
cells = {
 "sci-r-hit":  (["-F", "-r", "--", "allocator", SCI],
                B + ["--hidden", "--no-ignore", "--with-filename", "-j", "8", "--", "allocator", SCI]),
 "sci-r-miss": (["-F", "-r", "--", "needle-xyz", SCI],
                B + ["--hidden", "--no-ignore", "--with-filename", "-j", "8", "--", "needle-xyz", SCI]),
 "sci-r-l":    (["-F", "-l", "-r", "--", "allocator", SCI],
                B + ["--hidden", "--no-ignore", "-l", "-j", "8", "--", "allocator", SCI]),
 "--files":    (["-F", "--files", SCI],
                B + ["--hidden", "--no-ignore", "--files", SCI]),
 "low":        (["-F", "--", "needle-xyz", "low.txt"], B + ["--", "needle-xyz", "low.txt"]),
 "high":       (["-F", "--", "needle-xyz", "corpus/high.txt"], B + ["--", "needle-xyz", "corpus/high.txt"]),
 "empty":      (["-F", "--", "needle-xyz", "/dev/null"], B + ["--", "needle-xyz", "/dev/null"]),
}
names = sys.argv[1:] or ["base", "bgrep"]
for rnd in range(2):
    print(f"== round {rnd+1} load {[round(x,2) for x in os.getloadavg()]}", flush=True)
    for label, (sa_args, bg_args) in cells.items():
        data = {k: [] for k in names}
        for i in range(18):
            for k in names:
                cmd = ["./bgrep"] + bg_args if k == "bgrep" else [f"./sagrep-{k}"] + sa_args
                v = run(cmd)
                if i >= 3: data[k].append(v)
        for k, vs in data.items():
            med = [statistics.median([v[j] for v in vs]) for j in range(3)]
            mn = [min(v[j] for v in vs) for j in range(3)]
            q1 = sorted(v[1] for v in vs)[len(vs)//4]
            print(f"  {label:11s} {k:7s} wall med/min {med[0]:8.2f}/{mn[0]:8.2f} cpu med/q1/min {med[1]:8.2f}/{q1:8.2f}/{mn[1]:8.2f} minflt med {int(med[2])} min {int(mn[2])}", flush=True)
print("== nw scaling sci-r (SAGREP_THREADS, base only)")
for label in ["sci-r-hit", "sci-r-miss", "sci-r-l", "--files"]:
    args = cells[label][0]
    for nw in ["1", "2", "3", "4", "5", "6", "8"]:
        vs = []
        for i in range(13):
            v = run(["./sagrep-base"] + args, {"SAGREP_THREADS": nw})
            if i >= 3: vs.append(v)
        med = [statistics.median([v[j] for v in vs]) for j in range(3)]
        mn = [min(v[j] for v in vs) for j in range(3)]
        print(f"  {label:11s} nw={nw} wall med/min {med[0]:8.2f}/{mn[0]:8.2f} cpu med/min {med[1]:8.2f}/{mn[1]:8.2f} minflt med {int(med[2])}", flush=True)
print("PRICE_BENCH_DONE")
