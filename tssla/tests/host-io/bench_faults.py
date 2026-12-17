import os, resource, statistics, subprocess, sys, time
os.chdir("/media/vdb/sunny/sagrep-missminflt")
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
SCI = "/media/vdb/beacon-work/sci/src"
B = ["-F", "--no-config", "--no-unicode", "--color=never", "--no-heading"]
cells = {
 "sci-r-hit": (["-F", "-r", "--", "allocator", SCI], B + ["--hidden", "--no-ignore", "--with-filename", "-j", "8", "--", "allocator", SCI]),
 "sci-r-miss": (["-F", "-r", "--", "needle-xyz", SCI], B + ["--hidden", "--no-ignore", "--with-filename", "-j", "8", "--", "needle-xyz", SCI]),
 "sci-r-l": (["-F", "-l", "-r", "--", "allocator", SCI], B + ["--hidden", "--no-ignore", "-l", "-j", "8", "--", "allocator", SCI]),
 "low":  (["-F", "--", P, "low.txt"], B + ["--", P, "low.txt"]),
 "high": (["-F", "--", P, "corpus/high.txt"], B + ["--", P, "corpus/high.txt"]),
 "-i":   (["-i", "-F", "--", "NEEDLE-XYZ", "corpus/high.txt"], B + ["-i", "--", "NEEDLE-XYZ", "corpus/high.txt"]),
 "-c":   (["-F", "-c", "--", P, "corpus/high.txt"], B + ["-c", "--", P, "corpus/high.txt"]),
 "-n":   (["-n", "-F", "--", P, "corpus/high.txt"], B + ["-n", "--", P, "corpus/high.txt"]),
}
names = sys.argv[1:] or ["base", "missminflt", "bgrep"]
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
            print(f"  {label:5s} {k:7s} wall med/min {med[0]:8.2f}/{mn[0]:8.2f} cpu med/min {med[1]:8.2f}/{mn[1]:8.2f} minflt med {int(med[2])} min {int(mn[2])}", flush=True)
print("FAULTS_BENCH_DONE")
