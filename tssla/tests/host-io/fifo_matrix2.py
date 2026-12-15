import os, subprocess, threading
ROOT="/media/vdb/sunny/sagrep-fifo/tree"
def run(label, args, timeout=3):
    try:
        p=subprocess.run(args, capture_output=True, text=True, timeout=timeout)
        print(f"{label}: rc={p.returncode} out={p.stdout!r} err={p.stderr!r}")
    except subprocess.TimeoutExpired:
        print(f"{label}: TIMEOUT(>{timeout}s)")
def writer(path, data):
    fd=os.open(path, os.O_WRONLY); os.write(fd, data.encode()); os.close(fd)
def with_writers(label, args, pairs, timeout=5):
    ts=[threading.Thread(target=writer,args=p,daemon=True) for p in pairs]
    [t.start() for t in ts]; run(label,args,timeout); [t.join(0.5) for t in ts]
G=["grep","-F"]; S="/media/vdb/sunny/sagrep-rcorr/sagrep-rcorr"
both=[(ROOT+"/pipe1","pipe needle\n"),(ROOT+"/sub/pipe2","pipe2 needle\n")]
with_writers("gnu -R tree writers", G+["-R","needle",ROOT], both)
with_writers("gnu -R -c tree writers", G+["-Rc","needle",ROOT], both)
with_writers("gnu -R -l tree writers", G+["-Rl","needle",ROOT], both)
with_writers("gnu -R -n tree writers", G+["-Rn","needle",ROOT], both)
run("sagrep --files -R tree", [S,"--files","-R",ROOT])
run("sagrep -R -c tree", [S,"-Rc","needle",ROOT])
# symlink to fifo
try: os.symlink(ROOT+"/pipe1", ROOT+"/linkpipe")
except FileExistsError: pass
run("gnu -r tree with linkpipe", G+["-r","needle",ROOT])
with_writers("gnu -R tree linkpipe+writers", G+["-R","needle",ROOT],
  [(ROOT+"/pipe1","p1 needle\n"),(ROOT+"/sub/pipe2","p2 needle\n")], timeout=4)
run("gnu /dev/null operand", G+["needle","/dev/null"])
run("sagrep /dev/null operand", [S,"needle","/dev/null"])
run("gnu -r /dev/null operand", G+["-r","needle","/dev/null"])
run("sagrep -r /dev/null operand", [S,"-r","needle","/dev/null"])
