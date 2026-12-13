import sys
p=sys.argv[1]; s=open(p).read()
# 1. worker single-block malloc
old="""    disp = call @malloc(65536)
    state = alloc 40
    obuf = call @malloc(262144)"""
assert s.count(old)==1,('blk1',s.count(old))
s=s.replace(old,"""    blk = call @malloc(589824)
    disp = ptr_add blk, 0
    state = alloc 40
    obuf = ptr_add blk, 65536""",1)
old="""    store state+32, 1 as u64
    readbuf = call @malloc(262144)"""
assert s.count(old)==1,('blk2',s.count(old))
s=s.replace(old,"""    store state+32, 1 as u64
    readbuf = ptr_add blk, 327680
    !blk""",1)
# 2. inline maybe_flush in walk_rec L_ADD
old="""L_ADD:
    call @__ts_host_out_maybe_flush(state)
    total = load total_slot+0 as i64"""
assert s.count(old)==1,('flush',s.count(old))
s=s.replace(old,"""L_ADD:
    oflen = load state+8 as u64
    ofbig = ugt oflen, 65536
    !oflen
    br ofbig -> L_DOFLUSH, L_NOFLUSH
L_DOFLUSH:
    !ofbig
    call @__ts_host_out_flush(state)
    jmp L_FLUSHDONE
L_NOFLUSH:
    !ofbig
    jmp L_FLUSHDONE
L_FLUSHDONE:
    total = load total_slot+0 as i64""",1)
# 3. O_NOATIME with plain fallback in walk_rec file open
old="""L_GREP:
    !isfiles
    fd = call @openat(dfd, &name, 0)
    !name
    !nlen
    !ent
    okfd2 = sge fd, 0
    br okfd2 -> L_GREPGO, L_GREPERR"""
assert s.count(old)==1,('noatime',s.count(old))
s=s.replace(old,"""L_GREP:
    !isfiles
    fd0 = call @openat(dfd, &name, 262144)
    okfd0 = sge fd0, 0
    br okfd0 -> L_FDOK, L_FDRETRY
L_FDRETRY:
    !okfd0
    !fd0
    fd = call @openat(dfd, &name, 0)
    jmp L_FDDONE2
L_FDOK:
    !okfd0
    fd = add fd0, 0
    !fd0
    jmp L_FDDONE2
L_FDDONE2:
    !name
    !nlen
    !ent
    okfd2 = sge fd, 0
    br okfd2 -> L_GREPGO, L_GREPERR""",1)
open(p,'w').write(s); print('combo patched',p)
