#!/usr/bin/env python3
# scir targeted vs base: emit shapes + walk trees.
import subprocess, hashlib, os, re
from pathlib import Path
d = Path(__file__).resolve().parent
new, base = d/"sagrep", d/"sagrep-base"
work = d/"stest-work"; work.mkdir(exist_ok=True)
miss = b"0123456789 lorem ipsum dolor sit amet, consectetur adipiscing elit. 1234567890"[:79].ljust(79)+b"\n"
hit = b"needle-xyz"+miss[10:]
def make(name, data):
    p=work/name; p.write_bytes(data); return p
cases=[]
cases.append(("dense.bin",(hit+miss)*200000,["--","needle-xyz"]))
cases.append(("dense-n.bin",(hit+miss*99)*2000,["-n","--","needle-xyz"]))
cases.append(("nonl.bin",miss*1000+b"needle-xyz",["--","needle-xyz"]))
cases.append(("nonl1.bin",b"needle-xyz",["--","needle-xyz"]))
cases.append(("emptyline.bin",b"needle-xyz\n\nneedle-xyz\n",["--","needle-xyz"]))
cases.append(("bin.bin",b"needle-xyz\x00x\nneedle-xyz\n"*1000,["--","needle-xyz"]))
cases.append(("longline.bin",b"x"*300000+b"needle-xyz\n"+miss*1000,["--","needle-xyz"]))
cases.append(("shapes.bin",(hit+miss*999)*250,["-i","--","NEEDLE-XYZ"]))
cases.append(("shapes-c.bin",(hit+miss)*200000,["-c","--","needle-xyz"]))
# deep tree: 3 levels, many dirs (expand2 path), binary+text
tree=work/"tree"
for a in range(12):
    for b in range(8):
        p=tree/f"d{a}"/f"s{b}"; p.mkdir(parents=True,exist_ok=True)
        (p/"a.txt").write_bytes(b"allocator here\n"*50)
        (p/"b.bin").write_bytes(b"allocator\x00x\n"*20)
        (p/"c.txt").write_bytes(miss*100)
(tree/"top.txt").write_bytes(b"allocator top\n"*10)
fails=0; total=0
def cmp(args,cwd=None,sort=False):
    global fails,total; total+=1
    r1=subprocess.run([str(new)]+args,capture_output=True,cwd=cwd)
    r2=subprocess.run([str(base)]+args,capture_output=True,cwd=cwd)
    o1,o2=r1.stdout,r2.stdout
    e1,e2=r1.stderr,r2.stderr
    if sort:
        o1=b"\n".join(sorted(o1.split(b"\n"))); o2=b"\n".join(sorted(o2.split(b"\n")))
        # base stderr notices interleave (pre-existing); new must be intact lines.
        # compare binary-notice filename multisets extracted from both.
        e1=b"\n".join(sorted(re.findall(rb"Binary file (\S+) matches",e1)))
        e2=b"\n".join(sorted(re.findall(rb"((?:tree|\.)/\S+?\.bin)",e2))) if b"Binary" in e2 else e2
        if b"Binary" in r1.stderr:
            intact=len(re.findall(rb"^Binary file \S+ matches$",r1.stderr,re.M))
            assert intact==len(re.findall(rb"Binary file",r1.stderr)), ("notice interleave",intact)
    if (r1.returncode,o1,e1)!=(r2.returncode,o2,e2):
        fails+=1; print("FAIL",args,r1.returncode,r2.returncode,len(r1.stdout),len(r2.stdout),r1.stderr[:100],r2.stderr[:100])
for name,data,args in cases:
    p=make(name,data); cmp(args+[str(p)])
for opts in (["-r"],["-rl"],["-rc"],["-rn"],["-ri"],["--files"]):
    cmp(opts+["--","allocator","tree"] if opts!=["--files"] else ["--files","--","tree"],cwd=str(work),sort=True)
# sci tree sorted compare
sci="/media/vdb/beacon-work/sci/src"
for opts in (["-r"],["-rl"],["-rc"],["-rn"]):
    cmp(opts+["--","allocator","."],cwd=sci,sort=True)
md5s=set()
for _ in range(10):
    r=subprocess.run([str(new),"-r","--","allocator","."],capture_output=True,cwd=sci)
    md5s.add(hashlib.md5(b"\n".join(sorted(r.stdout.split(b"\n")))).hexdigest())
print(f"stest cases={total} fails={fails} md5unique={len(md5s)}")
