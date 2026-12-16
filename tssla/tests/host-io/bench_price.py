import os, resource, statistics, subprocess
os.chdir("/media/vdb/sunny/sagrep-itoalow")
P = "needle-xyz"
def run(cmd, env_extra=None):
    e = dict(os.environ, LC_ALL="C")
    if env_extra: e.update(env_extra)
    r0 = resource.getrusage(resource.RUSAGE_CHILDREN)
    import time; t = time.perf_counter()
    subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, env=e)
    wall = (time.perf_counter() - t) * 1e3
    r1 = resource.getrusage(resource.RUSAGE_CHILDREN)
    cpu = ((r1.ru_utime - r0.ru_utime) + (r1.ru_stime - r0.ru_stime)) * 1e3
    return wall, cpu, r1.ru_minflt - r0.ru_minflt
# label -> (cmd, env)
cells = {
 "low base":      (["./sagrep-base", "-F", "--", P, "low.txt"], None),
 "low bgrep":     (["./bgrep", "-F", "--", P, "low.txt"], None),
 "low base -c":   (["./sagrep-base", "-F", "-c", "--", P, "low.txt"], None),
 "low base miss": (["./sagrep-base", "-F", "--", "qqq-absent-zzz", "low.txt"], None),
 "low base t1":   (["./sagrep-base", "-F", "--", P, "low.txt"], {"SAGREP_THREADS": "1"}),
 "low base t4":   (["./sagrep-base", "-F", "--", P, "low.txt"], {"SAGREP_THREADS": "4"}),
 "-n base":       (["./sagrep-base", "-n", "-F", "--", P, "corpus/high.txt"], None),
 "-n bgrep":      (["./bgrep", "-n", "-F", "--", P, "corpus/high.txt"], None),
 "plain base":    (["./sagrep-base", "-F", "--", P, "corpus/high.txt"], None),
 "-c base":       (["./sagrep-base", "-F", "-c", "--", P, "corpus/high.txt"], None),
 "-n base t1":    (["./sagrep-base", "-n", "-F", "--", P, "corpus/high.txt"], {"SAGREP_THREADS": "1"}),
}
for rnd in range(2):
    print(f"== round {rnd+1} load {[round(x,2) for x in os.getloadavg()]}", flush=True)
    data = {k: [] for k in cells}
    keys = list(cells)
    for i in range(18):
        # rotate order each rep to spread contention drift
        order = keys[i % len(keys):] + keys[:i % len(keys)]
        for k in order:
            cmd, env = cells[k]
            v = run(cmd, env)
            if i >= 3: data[k].append(v)
    for k, vs in data.items():
        med = [statistics.median([v[j] for v in vs]) for j in range(3)]
        mn = [min(v[j] for v in vs) for j in range(3)]
        print(f"  {k:16s} wall med/min {med[0]:8.2f}/{mn[0]:8.2f} cpu med/min {med[1]:8.2f}/{mn[1]:8.2f} minflt med {int(med[2])} min {int(mn[2])}", flush=True)
print("PRICE_BENCH_DONE")
