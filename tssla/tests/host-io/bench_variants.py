import os, resource, statistics, subprocess, time
os.chdir("/media/vdb/sunny/sagrep-cshard")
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

def ab(label, cases, reps=31):
    data = {k: [] for k in cases}
    for i in range(reps + 3):
        for k, cmd in cases.items():
            v = run(cmd)
            if i >= 3:
                data[k].append(v)
    print(label, "load", [round(x, 2) for x in os.getloadavg()], flush=True)
    for k, vs in data.items():
        w = sorted(v[0] for v in vs); c = sorted(v[1] for v in vs)
        flt = int(statistics.median([v[2] for v in vs]))
        print(f"  {k:12s} wall med {w[len(w)//2]:8.2f} min {w[0]:8.2f} p25 {w[len(w)//4]:8.2f} "
              f"cpu med {c[len(c)//2]:8.2f} min {c[0]:8.2f} minflt {flt}", flush=True)

BINS = ["s256", "v1", "v2", "v3", "v4"]
for r in range(2):
    print(f"== round {r+1} load {[round(x,2) for x in os.getloadavg()]}", flush=True)
    ab("low-hit", {n: [f"./sagrep-{n}", "-F", "--", P, "low.txt"] for n in BINS})
    ab("high-hit", {n: [f"./sagrep-{n}", "-F", "--", P, "corpus/high.txt"] for n in BINS}, 15)
    ab("low-c", {n: [f"./sagrep-{n}", "-F", "-c", "--", P, "low.txt"] for n in BINS})
print("BENCH_VARIANTS_DONE")
