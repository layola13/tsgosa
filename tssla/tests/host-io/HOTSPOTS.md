# HOTSPOTS sagrep pread plain fault layer (Sunny, 2026-12-14, muse 53265)
Base task-lowrw 7e7511c9 binary, sala 481cfd71. Hotspots relay 53279,
JEV relay 53280: B_mmap_nominal_fix 0.54 (conf 0.39; A_pread 0.30,
C_both 0.16); shipped pread by measurement, B as control.
25027 load~2, low reps31 median/min: sa-base 13.0/11.2-11.7 vs bg
10.4/9.1-9.4. C probe (rare+NUL memchr, nw8): mmap static8
13.0/10.8, mmap dyn true 2MB 10.7/9.3, 1MB 10.7/9.3; pread dyn
2MB 16.2/11.7, 1MB 11.6/9.6, 512K 9.9/6.3, 256K 8.8/6.5,
128K 6.9/5.2, 96K 6.5/4.8, 64K 7.3/5.7. Finding: lowrw dyn
ranges nominal=dlen*i/nw not /ns, shards past nw empty; dyn was
effectively nw static shards (gain from nw8+reuse).
Layer: mmap fault path + static-shard tail; pread small shards
remove both. SA risks: per-shard core overhead, emit handover
malloc churn (high), align-window copy volume.
