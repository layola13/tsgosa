import subprocess,os,sys
NEW='/content/sunny/icase/sagrep'; BASE='/content/sunny/icase/sagrep-base'
os.makedirs('/tmp/itest',exist_ok=True)
cases=[]
def w(name,data):
    p=f'/tmp/itest/{name}'; open(p,'wb').write(data); return p
big=w('big.txt',(b'lorem ipsum dolor sit amet consectetur adipiscing elit 0123456789\n'*2000)+b'xxNeEdLe-XyZyy\n'+(b'no hits here at all just text\n'*2000))
cases += [(['-i','--','NEEDLE-XYZ',big],None),(['-in','--','needle-xyz',big],None),(['-ic','--','NEEDLE-XYZ',big],None),(['-i','--','NEEDLE-QQQ',big],None),(['-i','--','X',big],None),(['-i','--','XY',big],None)]
binf=w('bin.dat',b'a'*50000+b'\x00'+b'NEEDLE-XYZ\n'*100)
cases += [(['-i','--','needle-xyz',binf],None),(['-ic','--','needle-xyz',binf],None)]
cases += [(['-i','--','NEEDLE-XYZ','-'],b'xxneedle-xyz\nno\n'),(['-i','--','a',big],None),(['-i','--','E',big],None),(['-i','--','-xyz',big],None),(['-i','--','12345',big],None)]
os.makedirs('/tmp/itest/tree/sub',exist_ok=True)
open('/tmp/itest/tree/a.txt','wb').write(b'NEEDLE-XYZ\n'*5000)
open('/tmp/itest/tree/sub/b.txt','wb').write(b'nothing\n'*5000+b'needle-xyz\n')
cases += [(['-ri','--','needle-xyz','/tmp/itest/tree'],None),(['-ril','--','needle-xyz','/tmp/itest/tree'],None),(['-ric','--','needle-xyz','/tmp/itest/tree'],None)]
fails=0
for args,inp in cases:
    r=[]
    for b in (NEW,BASE):
        p=subprocess.run([b]+args,input=inp,capture_output=True)
        out=p.stdout
        if '-r' in args[0]: out=b'\n'.join(sorted(out.split(b'\n')))
        r.append((p.returncode,out,p.stderr))
    if r[0]!=r[1]:
        fails+=1; print('FAIL',args,r[0][0],r[1][0],len(r[0][1]),len(r[1][1]))
print('itest fails=',fails,'/',len(cases))
