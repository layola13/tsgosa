import os, resource, statistics, subprocess, sys, time
os.chdir("/media/vdb/sunny/sagrep-lowfutex")
P = "needle-xyz"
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
# argv: binaries to compare on low t8, e.g. base v1 v2 v3 v4 bgrep
bins = sys.argv[1:] or ["base", "bgrep"]
cells = {}
for b in bins:
    exe = "./bgrep" if b == "bgrep" else f"./sagrep-{b}"
    cells[f"low {b}"] = ([exe, "-F", "--", P, "low.txt"], None)
cells["low base t1"] = (["./sagrep-base", "-F", "--", P, "low.txt"], {"SAGREP_THREADS": "1"})
cells["low base t4"] = (["./sagrep-base", "-F", "--", P, "low.txt"], {"SAGREP_THREADS": "4"})
cells["low base miss"] = (["./sagrep-base", "-F", "--", "qqq-absent-zzz", "low.txt"], None)
for rnd in range(2):
    print(f"== round {rnd+1} load {[round(x,2) for x in os.getloadavg()]}", flush=True)
    data = {k: [] for k in cells}
    keys = list(cells)
    for i in range(18):
        order = keys[i % len(keys):] + keys[:i % len(keys)]
        for k in order:
            cmd, env = cells[k]
            v = run(cmd, env)
            if i >= 3: data[k].append(v)
    for k, vs in data.items():
        med = [statistics.median([v[j] for v in vs]) for j in range(3)]
        mn = [min(v[j] for v in vs) for j in range(3)]
        q1 = [sorted(v[j] for v in vs)[len(vs)//4] for j in range(3)]
        print(f"  {k:16s} wall med/min {med[0]:8.2f}/{mn[0]:8.2f} cpu med/q1/min {med[1]:8.2f}/{q1[1]:8.2f}/{mn[1]:8.2f} minflt med {int(med[2])}", flush=True)
print("PRICE_BENCH_DONE")
