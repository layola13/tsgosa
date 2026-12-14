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
for r in range(2):
    ab("low",{"sa-base":["./sagrep-base","-F","--","needle-xyz","low.txt"],
      "bg":B+["--","needle-xyz","low.txt"],
      "C-mmapstat8":["./probe","mmapstat","2048","8","low.txt"],
      "C-mmapdyn2":["./probe","mmap","2048","8","low.txt"],
      "C-mmapdyn1":["./probe","mmap","1024","8","low.txt"],
      "C-pread2":["./probe","pread","2048","8","low.txt"],
      "C-pread1":["./probe","pread","1024","8","low.txt"],
      "C-pread512":["./probe","pread","512","8","low.txt"],
      "C-pread256":["./probe","pread","256","8","low.txt"],
      "C-pread128":["./probe","pread","128","8","low.txt"],
      "C-pread64":["./probe","pread","64","8","low.txt"],
      "C-pread96":["./probe","pread","96","8","low.txt"]})
