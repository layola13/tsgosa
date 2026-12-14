import os,statistics,subprocess,time
os.chdir("/media/vdb/sunny/sagrep-count")
def ab(label,cases,reps=31):
    ts={k:[] for k in cases}
    for i in range(reps+3):
        for k,cmd in cases.items():
            t=time.perf_counter(); subprocess.run(cmd,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,env=dict(os.environ,LC_ALL="C"))
            if i>=3: ts[k].append((time.perf_counter()-t)*1e3)
    print(label,"load",[round(x,2) for x in os.getloadavg()]," ".join(f"{k}={statistics.median(v):.2f}/{min(v):.2f}" for k,v in ts.items()),flush=True)
B=["/tmp/bgrep","-F","--no-config","--no-unicode","--color=never","--no-heading"]
for r in range(2):
    cases={f"c{k}":[f"./sagrep-count{k}","-F","-c","--","needle-xyz","high.txt"] for k in (64,128,192,256,384,512)}
    cases["base"]=["./sagrep-base","-F","-c","--","needle-xyz","high.txt"]
    cases["bg"]=B+["-c","--","needle-xyz","high.txt"]
    ab("-c",cases)
    cases={f"c{k}":[f"./sagrep-count{k}","-F","-c","--","zzqqxx","high.txt"] for k in (128,256)}
    cases["base"]=["./sagrep-base","-F","-c","--","zzqqxx","high.txt"]
    cases["bg"]=B+["-c","--","zzqqxx","high.txt"]
    ab("-cmiss",cases)
    cases={f"c{k}":[f"./sagrep-count{k}","-F","-c","--","needle-xyz","low.txt"] for k in (128,256)}
    cases["base"]=["./sagrep-base","-F","-c","--","needle-xyz","low.txt"]
    cases["bg"]=B+["-c","--","needle-xyz","low.txt"]
    ab("low-c",cases)
