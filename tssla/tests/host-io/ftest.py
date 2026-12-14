import subprocess,os,hashlib
os.chdir("/media/vdb/sunny/sagrep-lowrw")
NEW="./sagrep-2_segrw8"; BASE="./sagrep-base"
# big files >4MB to hit dynamic plain path
miss=b"x"*79+b"\n"
open("bigbin.txt","wb").write(miss*70000+b"needle bin\n"+b"\x00"+miss*1000+b"needle after\n")
open("bignobin.txt","wb").write(miss*70000+b"needle tail")  # no final NL
open("bigbound.txt","wb").write((miss*26214)+b"needle bound\n"+miss*70000)  # near 2MB shard edge
open("bigempty.txt","wb").write(miss*70000)
cases=[]
for f in ["low.txt","high.txt","bigbin.txt","bignobin.txt","bigbound.txt","bigempty.txt"]:
    for flags in [[],["-n"],["-c"],["-l"],["-i"],["-n","-i"],["-i","-c"]]:
        cases.append(flags+["-F","--","needle-xyz" if f in("low.txt","high.txt") else "needle",f])
    cases.append(["-F","--","zzqqxx",f])
ok=0
for c in cases:
    a=subprocess.run([NEW]+c,capture_output=True,env=dict(os.environ,LC_ALL="C"))
    b=subprocess.run([BASE]+c,capture_output=True,env=dict(os.environ,LC_ALL="C"))
    same=(a.returncode==b.returncode and a.stdout==b.stdout and a.stderr==b.stderr)
    if not same: print(c,f"DIFF rc {a.returncode}/{b.returncode} out {len(a.stdout)}/{len(b.stdout)} err {a.stderr[:80]}/{b.stderr[:80]}")
    ok+=same
print(f"ftest {ok}/{len(cases)} exact stdout+stderr+rc")
for f in ["low.txt","high.txt"]:
    md5s=set()
    for i in range(10):
        out=subprocess.run([NEW,"-F","--","needle-xyz",f],capture_output=True).stdout
        md5s.add(hashlib.md5(out).hexdigest())
    print(f,"md5 exact unique",len(md5s))
