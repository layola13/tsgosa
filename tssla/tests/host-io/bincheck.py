import os, subprocess
os.chdir("/media/vdb/sunny/sagrep-stream")
ENV=dict(os.environ, LC_ALL="C")
files=["bin16-100.bin","bin16-98303.bin","bin16-98304.bin","bin16-150000.bin","bin16-1000000.bin","bin16-8000000.bin"]
def run(cmd,env=ENV):
    p=subprocess.run(cmd,capture_output=True,env=env,timeout=120); return p.returncode,p.stdout
ok=tot=0
for f in files:
    grc,gout=run(["grep","-F","--","needle-xyz",f"corpus/{f}"])
    for r in range(5):
        src,sout=run(["./sagrep-stream","-F","--","needle-xyz",f"corpus/{f}"])
        tot+=1; ok+= (src==grc and sout==gout)
print(f"bin repeats {ok}/{tot} exact")
ok=tot=0
for t in ("1","2","8"):
    env=dict(ENV,SAGREP_THREADS=t)
    for f in files:
        for flags,pat in (([],"needle-xyz"),(["-i"],"NEEDLE-XYZ")):
            grc,gout=run(["grep","-F"]+flags+["--",pat,f"corpus/{f}"])
            src,sout=run(["./sagrep-stream","-F"]+flags+["--",pat,f"corpus/{f}"],env)
            tot+=1; ok+=(src==grc and sout==gout)
print(f"threads 1/2/8 plain+i {ok}/{tot} exact")
