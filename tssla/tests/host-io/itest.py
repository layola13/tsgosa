import subprocess,os,hashlib
NEW='/media/vdb/sunny/sagrep-iwall/sagrep'; BASE='/media/vdb/sunny/sagrep-iwall/sagrep-base'
os.makedirs('/tmp/itest/tree/sub',exist_ok=True)
# large file >16K, dense mixed-case hits + adversarial near-misses
lines=[]
for i in range(4000):
    lines.append(b'xx NeEdLe-XyZ yy\n')
    lines.append(b'xx needle-xyz yy\n')
    lines.append(b'xx NEEDLE-XYZ yy\n')
    lines.append(b'xx needlf-xyz yy\n')
    lines.append(b'a[b{c@d`e[f{g\n')
    lines.append(b'A[B{C@D`E[F{G\n')
    lines.append(b'a{b[c`d@e{g[f\n')
open('/tmp/itest/big.txt','wb').write(b''.join(lines))
open('/tmp/itest/tree/a.txt','wb').write(b'Allocator ALLOCATOR allocator\n'*2000)
open('/tmp/itest/tree/sub/b.txt','wb').write(b'nothing\n'*2000+b'ALLOcator\n\x00bin allocator\n')
cases=[
 (['-i','--','NEEDLE-XYZ','/tmp/itest/big.txt'],None),
 (['-i','--','needle-xyz','/tmp/itest/big.txt'],None),
 (['-i','-c','--','NEEDLE-XYZ','/tmp/itest/big.txt'],None),
 (['-i','-n','--','NEEDLE-XYZ','/tmp/itest/big.txt'],None),
 (['-i','--','a[b{c@d`e','/tmp/itest/big.txt'],None),
 (['-i','--','A[B{C@D`E','/tmp/itest/big.txt'],None),
 (['-i','--','a{b[c`d@e','/tmp/itest/big.txt'],None),
 (['-i','--','[b{c@','/tmp/itest/big.txt'],None),
 (['-i','--','NE','/tmp/itest/big.txt'],None),
 (['-i','--','n','/tmp/itest/big.txt'],None),
 (['-ri','--','ALLOCATOR','/tmp/itest/tree'],None),
 (['-ri','--','allocator','/media/vdb/beacon-work/sci/src'],None),
 (['-r','--','allocator','/media/vdb/beacon-work/sci/src'],None),
 (['-rl','--','allocator','/media/vdb/beacon-work/sci/src'],None),
 (['-rc','--','allocator','/tmp/itest/tree'],None),
 (['--','zzzznope','/tmp/itest/big.txt'],None),
 (['-i','--','ZZZZNOPE','/tmp/itest/big.txt'],None),
]
fails=0
for args,inp in cases:
    r=[]
    for b in (NEW,BASE):
        p=subprocess.run([b,'-F']+args,input=inp,capture_output=True)
        out=p.stdout
        if any(a.startswith('-r') for a in args): out=b'\n'.join(sorted(out.split(b'\n')))
        r.append((p.returncode,out,p.stderr))
    if r[0]!=r[1]:
        fails+=1; print('FAIL',args,r[0][0],r[1][0],len(r[0][1]),len(r[1][1]))
print('itest fails=',fails,'/',len(cases))
md=set()
for i in range(10):
    p=subprocess.run([NEW,'-F','-r','--','allocator','/media/vdb/beacon-work/sci/src'],capture_output=True)
    md.add(hashlib.md5(b'\n'.join(sorted(p.stdout.split(b'\n')))).hexdigest())
print('md5 unique sorted=',len(md))
