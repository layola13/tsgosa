#!/usr/bin/env python3
# lowrl targeted: chunk-window boundaries vs base.
import subprocess, hashlib
from pathlib import Path
d = Path(__file__).resolve().parent
new, base = d/"sagrep", d/"sagrep-base"
work = d/"ttest-work"; work.mkdir(exist_ok=True)
miss = b"0123456789 lorem ipsum dolor sit amet, consectetur adipiscing elit. 1234567890"[:79].ljust(79)+b"\n"
hit = b"needle-xyz"+miss[10:]
def make(name, data):
    p=work/name; p.write_bytes(data); return p
cases=[]
# 20MB plain, hit straddling 256K chunk boundary in seg0
buf=bytearray(miss*250000)
for off in (262144-5, 262144+3, 524288-10, 1048576-1):
    buf[off:off+10]=b"needle-xyz"
cases.append(("chunk-hit.bin",bytes(buf),["--","needle-xyz"]))
# NUL in overlap zone / after chunk, hits elsewhere
buf=bytearray((hit+miss*9999)*25); buf[262144+5]=0
cases.append(("chunk-nul-overlap.bin",bytes(buf),["--","needle-xyz"]))
buf=bytearray((hit+miss*9999)*25); buf[-50]=0
cases.append(("chunk-nul-late.bin",bytes(buf),["--","needle-xyz"]))
buf=bytearray(miss*250000); buf[300000]=0
cases.append(("chunk-nul-nohit.bin",bytes(buf),["--","needle-xyz"]))
# long line crossing many chunks with hit at end
buf=b"x"*(262144*3)+b"needle-xyz\n"+miss*200000
cases.append(("chunk-longline.bin",buf,["--","needle-xyz"]))
# dense hits plain (window advance per line)
cases.append(("dense.bin",(hit+miss)*200000,["--","needle-xyz"]))
# -n / -i / -c shapes on 20MB
cases.append(("shapes.bin",(hit+miss*999)*250,["-n","--","needle-xyz"]))
cases.append(("shapes2.bin",(hit+miss*999)*250,["-i","--","NEEDLE-XYZ"]))
cases.append(("shapes3.bin",(hit+miss)*200000,["-c","--","needle-xyz"]))
# walk tree with binary + text
tree=work/"tree"; tree.mkdir(exist_ok=True)
(tree/"a.txt").write_bytes(b"allocator here\n"*100)
(tree/"b.bin").write_bytes(b"allocator\x00x\n"*100)
(tree/"c.txt").write_bytes(miss*1000)
fails=0; total=0
def cmp(args,cwd=None):
    global fails,total; total+=1
    r1=subprocess.run([str(new)]+args,capture_output=True,cwd=cwd)
    r2=subprocess.run([str(base)]+args,capture_output=True,cwd=cwd)
    if (r1.returncode,r1.stdout,r1.stderr)!=(r2.returncode,r2.stdout,r2.stderr):
        fails+=1; print("FAIL",args,r1.returncode,r2.returncode,len(r1.stdout),len(r2.stdout),r1.stderr[:100],r2.stderr[:100])
for name,data,args in cases:
    p=make(name,data); cmp(args+[str(p)])
for opts in (["-r"],["-rl"],["-rc"],["-rn"],["-ri"]):
    cmp(opts+["--","allocator","tree"],cwd=str(work))
# 10x md5 unique on low
low=make("low.txt",(hit+miss*9999)*125)
md5s=set()
for _ in range(10):
    r=subprocess.run([str(new),"--","needle-xyz",str(low)],capture_output=True)
    md5s.add(hashlib.md5(r.stdout).hexdigest())
print(f"ttest cases={total} fails={fails} md5unique={len(md5s)}")
