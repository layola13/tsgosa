import os,statistics,subprocess,sys,time
os.chdir("/content/sunny-s256/bench")
def ab(label,cases,reps=15):
    ts={k:[] for k in cases}
    for i in range(reps+3):
        for k,cmd in cases.items():
            t=time.perf_counter(); subprocess.run(cmd,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,env=dict(os.environ,LC_ALL="C"))
            if i>=3: ts[k].append((time.perf_counter()-t)*1e3)
    print(label,"load",[round(x,2) for x in os.getloadavg()]," ".join(f"{k}={statistics.median(v):.2f}/{min(v):.2f}" for k,v in ts.items()),flush=True)
B=["/content/sunny-lowfinal4/bgrep","-F","--no-config","--no-unicode","--color=never","--no-heading"]
R=["rg","-F","--no-config","--color=never","--no-heading"]
SCI="/content/sunny-lowfinal4/sci-own/src"
S=["./sagrep"]
rounds=int(sys.argv[1]) if len(sys.argv)>1 else 2
for r in range(rounds):
    print(f"== round {r+1} load {[round(x,2) for x in os.getloadavg()]}",flush=True)
    ab("high",{"sa":S+["-F","--","needle-xyz","high.txt"],"bg":B+["--","needle-xyz","high.txt"],"rg":R+["-j","8","--","needle-xyz","high.txt"]},31)
    ab("-i",{"sa":S+["-F","-i","--","NEEDLE-XYZ","high.txt"],"bg":B+["-i","--","NEEDLE-XYZ","high.txt"],"rg":R+["-j","8","-i","--","NEEDLE-XYZ","high.txt"]},31)
    ab("low",{"sa":S+["-F","--","needle-xyz","low.txt"],"bg":B+["--","needle-xyz","low.txt"],"rg":R+["-j","8","--","needle-xyz","low.txt"]},31)
    ab("-c",{"sa":S+["-F","-c","--","needle-xyz","high.txt"],"bg":B+["-c","--","needle-xyz","high.txt"],"rg":R+["-j","8","-c","--","needle-xyz","high.txt"]},31)
    ab("sci-r",{"sa":S+["-F","-r","--","allocator",SCI],"bg":B+["--hidden","--no-ignore","--with-filename","-j","8","--","allocator",SCI],"rg":R+["--hidden","--no-ignore","-j","8","--","allocator",SCI]})
    ab("5000-r",{"sa":S+["-F","-r","--","needle-xyz","tree5000"],"bg":B+["--hidden","--no-ignore","--with-filename","-j","8","--","needle-xyz","tree5000"],"rg":R+["--hidden","--no-ignore","-j","8","--","needle-xyz","tree5000"]},31)
    ab("-l",{"sa":S+["-F","-l","-r","--","allocator",SCI],"bg":B+["--hidden","--no-ignore","-l","-j","8","--","allocator",SCI],"rg":R+["--hidden","--no-ignore","-l","-j","8","--","allocator",SCI]})
    ab("--files",{"sa":S+["-F","--files",SCI],"bg":B+["--hidden","--no-ignore","--files",SCI],"rg":R+["--hidden","--no-ignore","--files",SCI]})
