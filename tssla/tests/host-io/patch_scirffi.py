import sys
p=sys.argv[1]; s=open(p).read()
def rep(old,new,tag):
    global s
    assert s.count(old)==1,(tag,s.count(old))
    s=s.replace(old,new,1)

def block(L):
    return f"""L_GREPGO:
    !okfd2
    rn = call @read(fd, &readbuf, 262144)
    rfull = eq rn, 262144
    br rfull -> L_RFULL, L_RFAST
L_RFULL:
    !rfull
    !rn
    lsk = call @lseek(fd, 0, 0)
    !lsk
    isl = and flags, 8
    islv = ne isl, 0
    !isl
    br islv -> L_NOCOLON, L_COLON
L_NOCOLON:
    !islv
    sub = call @__ts_host_grep_fd(fd, disp, {L}, pat, disp, {L}, 0, flags, state, readbuf, 262144)
    jmp L_GREPDONE
L_COLON:
    !islv
    colonp = ptr_add disp, {L}
    colonb = trunc 58 as u8
    store colonp+0, colonb as u8
    !colonb
    !colonp
    preflen9 = add {L}, 1
    sub = call @__ts_host_grep_fd(fd, disp, {L}, pat, disp, preflen9, 0, flags, state, readbuf, 262144)
    !preflen9
    jmp L_GREPDONE
L_RFAST:
    !rfull
    rpos = sgt rn, 0
    br rpos -> L_RLEN, L_RZERO
L_RZERO:
    !rpos
    !rn
    rlen = add 0, 0
    jmp L_RPREF
L_RLEN:
    !rpos
    rlen = bitcast rn as u64
    !rn
    jmp L_RPREF
L_RPREF:
    isl2 = and flags, 8
    islv2 = ne isl2, 0
    !isl2
    br islv2 -> L_RNOCOLON, L_RCOLON
L_RNOCOLON:
    !islv2
    rpreflen = add {L}, 0
    jmp L_RDEFERCHK
L_RCOLON:
    !islv2
    rcolonp = ptr_add disp, {L}
    rcolonb = trunc 58 as u8
    store rcolonp+0, rcolonb as u8
    !rcolonb
    !rcolonp
    rpreflen = add {L}, 1
    jmp L_RDEFERCHK
L_RDEFERCHK:
    rcl = and flags, 10
    br rcl -> L_RCORE0, L_RDEFER
L_RCORE0:
    !rcl
    sub = call @__ts_host_grep_buf_core(readbuf, rlen, disp, {L}, pat, disp, rpreflen, 0, flags, state, 1, -1, 1)
    !rlen
    !rpreflen
    jmp L_GREPDONE
L_RDEFER:
    !rcl
    rsaved = load state+8 as u64
    rf3 = and flags, 3
    rplain = eq rf3, 0
    !rf3
    br rplain -> L_RF16, L_RPLAIN0
L_RF16:
    !rplain
    rflags = add flags, 16
    jmp L_RCORE
L_RPLAIN0:
    !rplain
    rflags = add flags, 0
    jmp L_RCORE
L_RCORE:
    rr = call @__ts_host_grep_buf_core(readbuf, rlen, disp, {L}, pat, disp, rpreflen, 0, rflags, state, 1, 0, 1)
    !rflags
    !rpreflen
    rrneg = slt rr, 0
    br rrneg -> L_RDEC, L_RPOSCHK
L_RPOSCHK:
    !rrneg
    rrcntpos = sgt rr, 0
    br rrcntpos -> L_RBINCHK, L_RDEFERDONE
L_RDEFERDONE:
    !rrcntpos
    !rsaved
    !rlen
    sub = add rr, 0
    !rr
    jmp L_GREPDONE
L_RBINCHK:
    !rrcntpos
    rnul = call @memchr(&readbuf, 0, rlen)
    !rlen
    risbin = ne rnul, 0
    !rnul
    br risbin -> L_RBINTRUNC, L_RBINOK
L_RBINOK:
    !risbin
    !rsaved
    sub = add rr, 0
    !rr
    jmp L_GREPDONE
L_RDEC:
    !rrneg
    !rlen
    rcnt = sub -1, rr
    !rr
    sub = add rcnt, 0
    !rcnt
    jmp L_RBINTRUNC2
L_RBINTRUNC:
    !risbin
    jmp L_RBINTRUNC2
L_RBINTRUNC2:
    store state+8, rsaved as u64
    !rsaved
    call @__ts_host_bin_notice(state, disp, {L})
    jmp L_GREPDONE
L_GREPDONE:"""

# walk_rec site (newlen, okfd2)
old1 = """L_GREPGO:
    !okfd2
    isl = and flags, 8
    islv = ne isl, 0
    !isl
    br islv -> L_NOCOLON, L_COLON
L_NOCOLON:
    !islv
    sub = call @__ts_host_grep_fd(fd, disp, newlen, pat, disp, newlen, 0, flags, state, readbuf, 262144)
    jmp L_GREPDONE
L_COLON:
    !islv
    colonp = ptr_add disp, newlen
    colonb = trunc 58 as u8
    store colonp+0, colonb as u8
    !colonb
    !colonp
    preflen9 = add newlen, 1
    sub = call @__ts_host_grep_fd(fd, disp, newlen, pat, disp, preflen9, 0, flags, state, readbuf, 262144)
    !preflen9
    jmp L_GREPDONE
L_GREPDONE:"""
rep(old1, block("newlen"), "walk_rec fastpath")

# par_worker file-shard site (slen, okfd) - rename okfd2->okfd in block
old2 = old1.replace("okfd2","okfd").replace("newlen","slen")
rep(old2, block("slen").replace("!okfd2","!okfd"), "par_worker fastpath")
rep("@extern fcntl(fd: i32, cmd: i32, arg: i64) -> i32",
    "@extern fcntl(fd: i32, cmd: i32, arg: i64) -> i32\n@extern lseek(fd: i32, off: i64, whence: i32) -> i64","lseek extern")
open(p,"w").write(s)
print("patched ok")
