import pathlib
d = pathlib.Path(__file__).resolve().parent

# -n barrier single spawn: parallel range grep with -n (not -c)
# used to run two spawn rounds (phase0 NL/NUL count, phase1
# emit). Now one spawn round: worker phase0 -> pthread_barrier
# -> phase1. Barrier at shared+176 (32B), mutex shared+128.

repls = [
# 1. externs
("""@extern pthread_mutex_unlock(&m: ptr) -> i32
""",
 """@extern pthread_mutex_unlock(&m: ptr) -> i32
@extern pthread_barrier_init(&b: ptr, attr: ptr, count: u32) -> i32
@extern pthread_barrier_wait(&b: ptr) -> i32
@extern pthread_barrier_destroy(&b: ptr) -> i32
"""),
# 2. worker entry: phase field -> flags&3==1 needp0
("""    phase = load shared+64 as i64
    isphase0 = eq phase, 0
    br isphase0 -> L_PHASE0, L_PHASE1
L_PHASE0:
    !isphase0
    !phase
""",
 """    p0flags = load shared+48 as i64
    p0f3 = and p0flags, 3
    !p0flags
    needp0 = eq p0f3, 1
    !p0f3
    br needp0 -> L_PHASE0, L_PHASE1
L_PHASE0:
    !needp0
"""),
# 3. phase0 done: barrier wait, fall into phase1 (no release/return)
("""L_P0DONE:
    !seg
    !seglen
    !start
    !end
    !ep
    !results
    !data
    !wid
    !shared
    return 0
L_PHASE1:
    !isphase0
    !phase
""",
 """L_P0DONE:
    barrier = ptr_add shared, 176
    bw = call @pthread_barrier_wait(&barrier)
    !bw
    !barrier
    jmp L_PHASE1B
L_PHASE1:
    !needp0
    jmp L_PHASE1B
L_PHASE1B:
"""),
# 4. par: barrier init/destroy around single range_run
("""    cwp0 = and flags, 3
    cwp0run = eq cwp0, 1
    !cwp0
    br cwp0run -> L_CWP0RUN, L_CWP0SKIP
L_CWP0RUN:
    !cwp0run
    call @__ts_host_range_run(shared, nw)
    jmp L_CWP1
L_CWP0SKIP:
    !cwp0run
    jmp L_CWP1
L_CWP1:
    store shared+64, 1 as i64
    call @__ts_host_range_run(shared, nw)
""",
 """    cwp0 = and flags, 3
    cwp0run = eq cwp0, 1
    !cwp0
    br cwp0run -> L_BINIT, L_BSKIP
L_BINIT:
    !cwp0run
    barrier = ptr_add shared, 176
    nwu32 = trunc nw as u32
    bi = call @pthread_barrier_init(&barrier, 0, nwu32)
    !bi
    !nwu32
    !barrier
    jmp L_RUN1
L_BSKIP:
    !cwp0run
    jmp L_RUN1
L_RUN1:
    call @__ts_host_range_run(shared, nw)
    cwp1 = and flags, 3
    cwp1run = eq cwp1, 1
    !cwp1
    br cwp1run -> L_BDESTROY, L_BDONE
L_BDESTROY:
    !cwp1run
    barrier2 = ptr_add shared, 176
    bd = call @pthread_barrier_destroy(&barrier2)
    !bd
    !barrier2
    jmp L_BDONE2
L_BDONE:
    !cwp1run
    jmp L_BDONE2
L_BDONE2:
"""),
]

for name in ("host_prelude.sa", "translate.mjs"):
    p = d / name
    s = p.read_text()
    for old, new in repls:
        assert s.count(old) == 1, (name, old[:60], s.count(old))
        s = s.replace(old, new)
    p.write_text(s)
    print(name, "patched", len(s))
print("OK")
