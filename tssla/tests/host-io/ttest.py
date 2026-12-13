import subprocess,os,hashlib
NEW='/root/sunny-tie/sagrep-v9'; BASE='/root/sunny-icase/sagrep'
os.makedirs('/tmp/ttest/tree/sub',exist_ok=True)
low='/root/sunny-tie/low.txt'; high='/root/sunny-tie/high.txt'
open('/tmp/ttest/tree/a.txt','wb').write(b'needle-xyz\n'*5000)
open('/tmp/ttest/tree/sub/b.txt','wb').write(b'nothing\n'*5000+b'needle-xyz\n\x00bin needle-xyz\n')
cases=[(['--','needle-xyz',low],None),(['-n','--','needle-xyz',low],None),(['-c','--','needle-xyz',high],None),(['-i','--','NEEDLE-XYZ',high],None),(['-l','--','needle-xyz',low],None),(['--','zzzznope',low],None),(['-r','--','allocator','/root/sunny-icase/sci/src'],None),(['-rl','--','allocator','/root/sunny-icase/sci/src'],None),(['-rc','--','allocator','/root/sunny-icase/sci/src'],None),(['-rn','--','allocator','/tmp/ttest/tree'],None),(['-r','--','needle-xyz','/tmp/ttest/tree'],None),(['--files','--','/root/sunny-icase/sci/src'],None)]
fails=0
for args,inp in cases:
    r=[]
    for b in (NEW,BASE):
        p=subprocess.run([b,'-F']+args,input=inp,capture_output=True)
        out=p.stdout
        if any(a.startswith('-r') or a=='--files' for a in args): out=b'\n'.join(sorted(out.split(b'\n')))
        r.append((p.returncode,out,p.stderr))
    if r[0]!=r[1]:
        fails+=1; print('FAIL',args,r[0][0],r[1][0],len(r[0][1]),len(r[1][1]))
print('ttest fails=',fails,'/',len(cases))
md=set()
for i in range(10):
    p=subprocess.run([NEW,'-F','-r','--','allocator','/root/sunny-icase/sci/src'],capture_output=True)
    md.add(hashlib.md5(b'\n'.join(sorted(p.stdout.split(b'\n')))).hexdigest())
print('md5 unique sorted=',len(md))
