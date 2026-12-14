import os,statistics,subprocess,time,sys
os.chdir("/media/vdb/sunny/sagrep-pread")
if not os.path.exists("tree5000"):
    for d in range(50):
        os.makedirs(f"tree5000/d{d:02d}",exist_ok=True)
        for f in range(100):
            hit=(f%10==0)
            lines=[b"needle-xyz here\n" if hit and i==0 else b"lorem ipsum dolor sit amet\n" for i in range(5)]
            open(f"tree5000/d{d:02d}/f{f:03d}.txt","wb").write(b"".join(lines))
def ab(label,cases,reps=15):
    ts={k:[] for k in cases}
    for i in range(reps+3):
        for k,cmd in cases.items():
            t=time.perf_counter(); subprocess.run(cmd,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,env=dict(os.environ,LC_ALL="C"))
            if i>=3: ts[k].append((time.perf_counter()-t)*1e3)
    print(label,"load",[round(x,2) for x in os.getloadavg()]," ".join(f"{k}={statistics.median(v):.2f}/{min(v):.2f}" for k,v in ts.items()),flush=True)
B=["/tmp/bgrep","-F","--no-config","--no-unicode","--color=never","--no-heading"]
SCI="/media/vdb/beacon-work/sci/src"
S=["./sagrep-pread128ca"]; BASE=["./sagrep-base"]
rounds=int(sys.argv[1]) if len(sys.argv)>1 else 2
for r in range(rounds):
    ab("low",{"sa":S+["-F","--","needle-xyz","low.txt"],"base":BASE+["-F","--","needle-xyz","low.txt"],"bg":B+["--","needle-xyz","low.txt"]},31)
    ab("high",{"sa":S+["-F","--","needle-xyz","high.txt"],"base":BASE+["-F","--","needle-xyz","high.txt"],"bg":B+["--","needle-xyz","high.txt"]})
    ab("-c",{"sa":S+["-F","-c","--","needle-xyz","high.txt"],"bg":B+["-c","--","needle-xyz","high.txt"]})
    ab("-i",{"sa":S+["-F","-i","--","NEEDLE-XYZ","high.txt"],"bg":B+["-i","--","NEEDLE-XYZ","high.txt"]})
    ab("sci-r",{"sa":S+["-F","-r","--","allocator",SCI],"bg":B+["--hidden","--no-ignore","--with-filename","-j","8","--","allocator",SCI]})
    ab("5000-r",{"sa":S+["-F","-r","--","needle-xyz","tree5000"],"bg":B+["--hidden","--no-ignore","--with-filename","-j","8","--","needle-xyz","tree5000"]},31)
    ab("-l",{"sa":S+["-F","-l","-r","--","allocator",SCI],"bg":B+["--hidden","--no-ignore","-l","-j","8","--","allocator",SCI]})
    ab("--files",{"sa":S+["-F","--files",SCI],"bg":B+["--hidden","--no-ignore","--files",SCI]})
