import os,statistics,subprocess,time
os.chdir("/media/vdb/sunny/sagrep-5000r")
def ab(label,cases,reps=31):
    ts={k:[] for k in cases}
    for i in range(reps+3):
        for k,cmd in cases.items():
            t=time.perf_counter(); subprocess.run(cmd,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,env=dict(os.environ,LC_ALL="C"))
            if i>=3: ts[k].append((time.perf_counter()-t)*1e3)
    print(label,"load",[round(x,2) for x in os.getloadavg()]," ".join(f"{k}={statistics.median(v):.2f}/{min(v):.2f}" for k,v in ts.items()),flush=True)
B=["/tmp/bgrep","-F","--no-config","--no-unicode","--color=never","--no-heading","--hidden","--no-ignore","--with-filename","-j","8","--"]
for r in range(3):
    ab("5000hit",{v:[f"./sagrep-{v}","-F","-r","--","needle-xyz","tree5000"] for v in ["base","A","B","AB"]} | {"ship":["./sagrep","-F","-r","--","needle-xyz","tree5000"],"bg":B+["needle-xyz","tree5000"]})
    ab("5000miss",{v:[f"./sagrep-{v}","-F","-r","--","zzzz-absent","tree5000"] for v in ["base","AB"]} | {"bg":B+["zzzz-absent","tree5000"]})
    ab("sci-r",{v:[f"./sagrep-{v}","-F","-r","--","allocator","/media/vdb/beacon-work/sci/src"] for v in ["base","AB"]} | {"bg":B+["allocator","/media/vdb/beacon-work/sci/src"]})
