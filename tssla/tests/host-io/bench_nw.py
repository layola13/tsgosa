import os, resource, statistics, subprocess
os.chdir("/media/vdb/sunny/sagrep-lowresid")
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
cells = {
 "low":    ["-F", "--", P, "low.txt"],
 "lowmiss":["-F", "--", "needle-zzz-absent", "low.txt"],
 "high":   ["-F", "--", P, "corpus/high.txt"],
 "-i":     ["-i", "-F", "--", "NEEDLE-XYZ", "corpus/high.txt"],
}
for rnd in range(2):
    print(f"== round {rnd+1} load {[round(x,2) for x in os.getloadavg()]}", flush=True)
    for label, args in cells.items():
        for nw in ["1", "2", "4", "6", "7", "8"]:
            vs = []
            for i in range(13):
                v = run(["./sagrep-base"] + args, {"SAGREP_THREADS": nw})
                if i >= 3: vs.append(v)
            med = [statistics.median([v[j] for v in vs]) for j in range(3)]
            mn = [min(v[j] for v in vs) for j in range(3)]
            print(f"  {label:9s} nw={nw} wall med/min {med[0]:8.2f}/{mn[0]:8.2f} cpu med/min {med[1]:8.2f}/{mn[1]:8.2f} minflt med {int(med[2])} min {int(mn[2])}", flush=True)
print("NW_BENCH_DONE")
