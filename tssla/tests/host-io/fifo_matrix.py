import os, subprocess, shutil, sys
ROOT="/media/vdb/sunny/sagrep-fifo/tree"
shutil.rmtree(ROOT, ignore_errors=True)
os.makedirs(ROOT+"/sub")
open(ROOT+"/a.txt","w").write("hello needle\nfoo\n")
open(ROOT+"/sub/b.txt","w").write("needle here\n")
os.mkfifo(ROOT+"/pipe1")
os.mkfifo(ROOT+"/sub/pipe2")
def run(label, args, inp=None, timeout=3):
    try:
        p=subprocess.run(args, input=inp, capture_output=True, text=True, timeout=timeout)
        print(f"{label}: rc={p.returncode} out={p.stdout!r} err={p.stderr!r}")
    except subprocess.TimeoutExpired as e:
        print(f"{label}: TIMEOUT(>{timeout}s) out={e.stdout!r} err={e.stderr!r}")
G=["grep","-F"]
run("gnu -r tree", G+["-r","needle",ROOT])
run("gnu -R tree", G+["-R","needle",ROOT])
run("gnu -r -c tree", G+["-rc","needle",ROOT])
run("gnu -r -l tree", G+["-rl","needle",ROOT])
run("gnu -r --files-equiv -R -l ''", G+["-Rl","",ROOT])
run("gnu fifo operand no writer", G+["needle",ROOT+"/pipe1"])
run("gnu fifo operand -c", G+["-c","needle",ROOT+"/pipe1"])
run("gnu -r fifo operand", G+["-r","needle",ROOT+"/pipe1"])
# fifo with writer
import threading
def writer(path, data):
    fd=os.open(path, os.O_WRONLY); os.write(fd, data.encode()); os.close(fd)
for label,args,data in [
  ("gnu fifo operand writer", G+["needle",ROOT+"/pipe1"], "x needle y\nz\n"),
  ("gnu -r tree writer both", G+["-r","needle",ROOT], None),
]:
    if data:
        t=threading.Thread(target=writer,args=(ROOT+"/pipe1",data),daemon=True); t.start()
        run(label,args,timeout=5); t.join(1)
    else:
        t1=threading.Thread(target=writer,args=(ROOT+"/pipe1","pipe needle\n"),daemon=True)
        t2=threading.Thread(target=writer,args=(ROOT+"/sub/pipe2","pipe2 needle\n"),daemon=True)
        t1.start(); t2.start(); run(label,args,timeout=5); t1.join(1); t2.join(1)
# bgrep / sagrep current behavior
for name,exe in [("bgrep","/tmp/bgrep"),("sagrep-rcorr","/media/vdb/sunny/sagrep-rcorr/sagrep-rcorr")]:
    if os.path.exists(exe):
        run(f"{name} -r tree", [exe,"-r","needle",ROOT])
        run(f"{name} -R tree", [exe,"-R","needle",ROOT])
        run(f"{name} --files tree", [exe,"--files",ROOT])
        run(f"{name} fifo operand", [exe,"needle",ROOT+"/pipe1"])
    else:
        print(name,"missing",exe)
