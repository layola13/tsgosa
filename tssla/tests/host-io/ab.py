import os,statistics,subprocess,sys,time
os.chdir("/media/vdb/sunny/sagrep-pread")
def ab(label,cases,reps=31):
    ts={k:[] for k in cases}
    for i in range(reps+3):
        for k,cmd in cases.items():
            t=time.perf_counter(); subprocess.run(cmd,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,env=dict(os.environ,LC_ALL="C"))
            if i>=3: ts[k].append((time.perf_counter()-t)*1e3)
    print(label,"load",[round(x,2) for x in os.getloadavg()]," ".join(f"{k}={statistics.median(v):.2f}/{min(v):.2f}" for k,v in ts.items()),flush=True)
B=["/tmp/bgrep","-F","--no-config","--no-unicode","--color=never","--no-heading"]
variants=sys.argv[1:] or ["base","nomfix","nomfix1","pread512","pread256","pread128"]
for r in range(2):
    cases={v:[f"./sagrep-{v}","-F","--","needle-xyz","low.txt"] for v in variants}
    cases["bg"]=B+["--","needle-xyz","low.txt"]
    ab("low",cases)
    cases={v:[f"./sagrep-{v}","-F","--","needle-xyz","high.txt"] for v in variants}
    cases["bg"]=B+["--","needle-xyz","high.txt"]
    ab("high",cases,15)
