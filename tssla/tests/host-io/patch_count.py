import sys
# usage: patch_count.py <count_shard_kb> <out>   (reads translate-base.mjs)
shard_kb = int(sys.argv[1])
out = sys.argv[2]
s = open("translate-base.mjs").read()

def rep(old, new, cnt=1):
    global s
    assert s.count(old) == cnt, (old[:90], s.count(old))
    s = s.replace(old, new, cnt)

# gate site 1 (grep_fd direct fstat path): plain(0) or pure -c(2)
rep("""    pdplain = and flags, 15
    br pdplain -> L_FDMMAPGO0, L_FDPREADCHK
L_FDPREADCHK:
    !pdplain""",
"""    pdplain = and flags, 15
    pdok0 = eq pdplain, 0
    br pdok0 -> L_FDPDOK0, L_FDPDCHK2
L_FDPDOK0:
    !pdok0
    jmp L_FDPREADCHK
L_FDPDCHK2:
    !pdok0
    pdok2 = eq pdplain, 2
    br pdok2 -> L_FDPDOK2, L_FDMMAPGO0
L_FDPDOK2:
    !pdok2
    jmp L_FDPREADCHK
L_FDPREADCHK:
    !pdplain""")

# gate site 2 (grep_fd read-full path)
rep("""    pdplain2 = and flags, 15
    br pdplain2 -> L_MMAPGO0, L_MPREADCHK
L_MPREADCHK:
    !pdplain2""",
"""    pdplain2 = and flags, 15
    pdok20 = eq pdplain2, 0
    br pdok20 -> L_MPDOK0, L_MPDCHK2
L_MPDOK0:
    !pdok20
    jmp L_MPREADCHK
L_MPDCHK2:
    !pdok20
    pdok22 = eq pdplain2, 2
    br pdok22 -> L_MPDOK2, L_MMAPGO0
L_MPDOK2:
    !pdok22
    jmp L_MPREADCHK
L_MPREADCHK:
    !pdplain2""")

# count shard divisor in grep_fd_pread_par (plain stays 128K)
rep("""L_NSDONE0:
    ns0 = udiv dlen, 131072""",
"""L_NSDONE0:
    cntf = and flags, 2
    br cntf -> L_NSCNT, L_NSPLAIN
L_NSPLAIN:
    !cntf
    ns0 = udiv dlen, 131072
    jmp L_NSDONE1
L_NSCNT:
    !cntf
    ns0 = udiv dlen, %d
    jmp L_NSDONE1
L_NSDONE1:""" % (shard_kb * 1024))

# final emit in grep_fd_pread_par: -c emits pref[:count], no bin notice
# (replicates grep_buf_par final semantics)
rep("""L_SPFLUSH:
    call @__ts_host_out_maybe_flush(state)
    total = load tot_slot+0 as i64
    isbin = load bin_slot+0 as i64""",
"""L_SPFLUSH:
    call @__ts_host_out_maybe_flush(state)
    total = load tot_slot+0 as i64
    iscount = and flags, 2
    br iscount -> L_EMITC, L_CHKBIN
L_EMITC:
    !iscount
    call @__ts_host_out(state, prefbody, preflen)
    pc = ne prefcolon, 0
    br pc -> L_EMITCCOL, L_EMITCNOCOL
L_EMITCCOL:
    !pc
    call @__ts_host_out(state, &TSC_COLON, 1)
    jmp L_EMITCNUM
L_EMITCNOCOL:
    !pc
    jmp L_EMITCNUM
L_EMITCNUM:
    totu = bitcast total as u64
    call @__ts_host_out_num(state, totu)
    !totu
    call @__ts_host_out(state, &TSC_NL, 1)
    jmp L_RET
L_CHKBIN:
    !iscount
    isbin = load bin_slot+0 as i64""")

open(out, "w").write(s)
print("patched count%dk" % shard_kb, len(s))
