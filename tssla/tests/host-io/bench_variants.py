import os, resource, statistics, subprocess, time
os.chdir("/media/vdb/sunny/sagrep-itoalow")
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
cells = {}
for k in ("base", "v1", "v2", "v3", "v4"):
    cells[f"-n {k}"] = [f"./sagrep-{k}", "-n", "-F", "--", P, "corpus/high.txt"]
cells["-n bgrep"] = ["./bgrep", "-n", "-F", "--", P, "corpus/high.txt"]
for k in ("base", "v2", "v3", "v4"):
    cells[f"low {k}"] = [f"./sagrep-{k}", "-F", "--", P, "low.txt"]
cells["low bgrep"] = ["./bgrep", "-F", "--", P, "low.txt"]
for k in ("base", "v4"):
    cells[f"plain {k}"] = [f"./sagrep-{k}", "-F", "--", P, "corpus/high.txt"]
    cells[f"-i {k}"] = [f"./sagrep-{k}", "-i", "-F", "--", "NEEDLE-XYZ", "corpus/high.txt"]
for rnd in range(2):
    print(f"== round {rnd+1} load {[round(x,2) for x in os.getloadavg()]}", flush=True)
    data = {k: [] for k in cells}
    keys = list(cells)
    for i in range(18):
        order = keys[i % len(keys):] + keys[:i % len(keys)]
        for k in order:
            v = run(cells[k])
            if i >= 3: data[k].append(v)
    for k, vs in data.items():
        med = [statistics.median([v[j] for v in vs]) for j in range(3)]
        mn = [min(v[j] for v in vs) for j in range(3)]
        print(f"  {k:12s} wall med/min {med[0]:8.2f}/{mn[0]:8.2f} cpu med/min {med[1]:8.2f}/{mn[1]:8.2f} minflt med {int(med[2])} min {int(mn[2])}", flush=True)
print("VARIANTS_BENCH_DONE")
