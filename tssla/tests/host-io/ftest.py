import subprocess,os,hashlib,sys
os.chdir("/media/vdb/sunny/sagrep-count")
NEW=sys.argv[1] if len(sys.argv)>1 else "./sagrep-count128"
BASE="./sagrep-base"
miss=b"x"*79+b"\n"
open("bigbin.txt","wb").write(miss*70000+b"needle bin\n"+b"\x00"+miss*1000+b"needle after\n")
open("bignobin.txt","wb").write(miss*70000+b"needle tail")
open("bigbound.txt","wb").write((miss*26214)+b"needle bound\n"+miss*70000)
open("bigempty.txt","wb").write(miss*70000)
open("biglong.txt","wb").write(miss*1000+b"y"*300000+b" needle longline\n"+miss*70000+b"needle afterlong\n")
open("biglong2.txt","wb").write(b"z"*5000000+b" needle hugeline\n"+miss*1000+b"needle tail2\n")
buf=bytearray(miss*140000)
for k in range(1,80):
    pos=k*131072-5
    buf[pos:pos+6]=b"needle"
open("bigedge.txt","wb").write(bytes(buf))
for name,size in [("exact4m.txt",4194304),("under4m.txt",4194303),("over4m.txt",4194305)]:
    data=bytearray(miss*((size//80)+1))
    data=data[:size-12]+b"needle end\n"
    open(name,"wb").write(bytes(data[:size]))
os.makedirs("bigtree/sub",exist_ok=True)
open("bigtree/big.txt","wb").write(miss*70000+b"needle intree\n")
open("bigtree/sub/small.txt","wb").write(b"needle small\n")
cases=[]
for f in ["low.txt","high.txt","bigbin.txt","bignobin.txt","bigbound.txt","bigempty.txt","biglong.txt","biglong2.txt","bigedge.txt","exact4m.txt","under4m.txt","over4m.txt"]:
    for flags in [[],["-n"],["-c"],["-l"],["-i"],["-n","-i"],["-i","-c"],["-c","-n"]]:
        cases.append(flags+["-F","--","needle-xyz" if f in("low.txt","high.txt") else "needle",f])
    cases.append(["-F","-c","--","zzqqxx",f])
    cases.append(["-F","--","zzqqxx",f])
    cases.append(["-F","-c","--","n",f])          # plen 1 generic fallback
    cases.append(["-F","-c","--","needle\nx",f])  # NL pattern generic fallback
cases.append(["-F","-r","--","needle","bigtree"])
cases.append(["-F","-r","-c","--","needle","bigtree"])
cases.append(["-F","-c","--","needle","biglong.txt","bigedge.txt"])
cases.append(["-F","-c","--","needle","low.txt","high.txt"])
cases.append(["-F","--","needle","biglong.txt","bigedge.txt"])
cases.append(["-F","--","needle","low.txt","high.txt"])
ok=0
for c in cases:
    a=subprocess.run([NEW]+c,capture_output=True,env=dict(os.environ,LC_ALL="C"))
    b=subprocess.run([BASE]+c,capture_output=True,env=dict(os.environ,LC_ALL="C"))
    same=(a.returncode==b.returncode and a.stdout==b.stdout and a.stderr==b.stderr)
    if not same: print(c,f"DIFF rc {a.returncode}/{b.returncode} out {a.stdout[:60]}/{b.stdout[:60]} err {a.stderr[:80]}/{b.stderr[:80]}")
    ok+=same
print(f"ftest {ok}/{len(cases)} exact stdout+stderr+rc")
for f,args in [("high.txt",["-F","-c","--","needle-xyz"]),("low.txt",["-F","-c","--","needle-xyz"]),("bigedge.txt",["-F","-c","--","needle"]),("high.txt",["-F","--","needle-xyz"])]:
    md5s=set()
    for i in range(10):
        out=subprocess.run([NEW]+args+[f],capture_output=True).stdout
        md5s.add(hashlib.md5(out).hexdigest())
    print(f,args[1],"md5 exact unique",len(md5s))
