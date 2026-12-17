#!/usr/bin/env python3
import os, resource, statistics, subprocess, sys, time
os.chdir("/media/vdb/sunny/sagrep-scirserial")
SCI="/media/vdb/beacon-work/sci/src"
def run(argv):
    t0=time.perf_counter()
    subprocess.run(argv,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    wall=(time.perf_counter()-t0)*1000
    return wall,resource.getrusage(resource.RUSAGE_CHILDREN)
def bench(label,argv,reps=15):
    walls=[];cpus=[];flts=[];prev=None
    for i in range(reps+2):
        w,ru=run(argv)
        cpu=(ru.ru_utime+ru.ru_stime)*1000
        if prev is not None and i>=2:
            walls.append(w);cpus.append(cpu-prev[0]);flts.append(ru.ru_minflt-prev[1])
        prev=(cpu,ru.ru_minflt)
    print(f"  {label:22s} wall med/min {statistics.median(walls):8.2f}/{min(walls):8.2f} cpu med/q1/min {statistics.median(cpus):8.2f}/{sorted(cpus)[len(cpus)//4]:8.2f}/{min(cpus):8.2f} minflt med {int(statistics.median(flts))}",flush=True)
names=sys.argv[1:] or ["base","bgrep"]
for rnd in (1,2):
    print(f"== round {rnd} load {os.getloadavg()}",flush=True)
    for n in names:
        b="./sagrep-base" if n=="base" else "./bgrep" if n=="bgrep" else f"./sagrep-{n}"
        bench(f"sci-r {n} miss",[b,"-r","-F","needle-xyz",SCI])
        bench(f"sci-r {n} hit",[b,"-r","-F","pub fn",SCI])
    bench("files base",["./sagrep-base","--files",SCI])
    bench("files bgrep",["./bgrep","--files",SCI])
print("PRICE_BENCH_DONE")
