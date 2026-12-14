import subprocess,os,hashlib,shutil,sys
NEW="/media/vdb/sunny/sagrep-5000r/sagrep-A2B"; BASE="/media/vdb/sunny/sagrep-5000r/sagrep"
root="/media/vdb/sunny/sagrep-5000r/ftree"
shutil.rmtree(root,ignore_errors=True); os.makedirs(root+"/sub/deep")
open(root+"/small.txt","wb").write(b"needle here\nno\nNEEDLE\n")
open(root+"/bin.txt","wb").write(b"needle\x00x\nneedle\n")
open(root+"/binmiss.txt","wb").write(b"data\x00\n")
open(root+"/empty.txt","wb").write(b"")
open(root+"/exact.txt","wb").write(b"a"*262130+b"needle\n"+b"b"*7)
open(root+"/big.txt","wb").write((b"x"*79+b"\n")*5000+b"needle tail\n")
open(root+"/bigbin.txt","wb").write((b"y"*79+b"\n")*5000+b"\x00needle\n")
open(root+"/sub/deep/n.txt","wb").write(b"needle deep\n"*100)
open(root+"/nonl.txt","wb").write(b"tail needle")
open(root+"/many.txt","wb").write(b"needle a needle b\n"*50)
for i in range(200):
    d=f"{root}/many{i%7}"; os.makedirs(d,exist_ok=True)
    open(f"{d}/f{i}.txt","wb").write(b"needle x\n"*3 if i%3==0 else b"none\n")
cases=[]
for flags in [[],["-n"],["-c"],["-l"],["-i"],["-i","-c"],["-n","-i"]]:
    cases.append(flags+["-F","-r","--","needle",root])
    cases.append(flags+["-F","-r","--","NEEDLE",root])
cases.append(["-F","-r","--","zzqq",root])
cases.append(["-F","--files",root])
cases.append(["-F","-r","--","needle\nno",root])
ok=0
for c in cases:
    a=subprocess.run([NEW]+c,capture_output=True,env=dict(os.environ,LC_ALL="C"))
    b=subprocess.run([BASE]+c,capture_output=True,env=dict(os.environ,LC_ALL="C"))
    same=(a.returncode==b.returncode and sorted(a.stdout.splitlines())==sorted(b.stdout.splitlines()) and sorted(a.stderr.splitlines())==sorted(b.stderr.splitlines()))
    print(c,"OK" if same else f"DIFF rc {a.returncode}/{b.returncode} out {len(a.stdout)}/{len(b.stdout)} err {a.stderr[:80]}/{b.stderr[:80]}")
    ok+=same
print(f"{ok}/{len(cases)}")
md5s=set()
for i in range(10):
    out=subprocess.run([NEW,"-F","-r","--","needle-xyz","tree5000"],cwd="/media/vdb/sunny/sagrep-5000r",capture_output=True).stdout
    md5s.add(hashlib.md5(b"\n".join(sorted(out.splitlines()))).hexdigest())
print("md5 unique",len(md5s),md5s)
