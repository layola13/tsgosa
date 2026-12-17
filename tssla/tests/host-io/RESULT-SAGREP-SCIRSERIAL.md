# sagrep sci-r 串行段定价与实施（基线 main 673429fa lowfutex）

## 定价（25027，load ~3 低争用，cpu-min/minflt 同窗 interleaved reps15）

sci/src：507 文件、9.1MB。sci-r 八格 s256 时 1.03/0.98、lowfinal4 0.91/0.86（sa/bgrep wall）。

| 格 | wall med/min | cpu med/q1/min | minflt |
|---|---|---|---|
| sci-r base miss | 7.71/6.32、9.36/6.03 | 17.08/15.48/14.35、17.26/15.24/14.75 | 734/737 |
| sci-r bgrep miss | 12.11/7.79、10.31/7.89 | 17.96/16.35/15.08、17.53/16.16/15.35 | 492/499 |
| sci-r base hit(pub fn) | 9.02/6.82、8.48/6.99 | 18.50/17.75/16.40、17.90/17.34/15.53 | 824/831 |
| sci-r bgrep hit | 13.51/9.61、12.13/7.86 | 20.10/19.28/18.13、19.94/18.94/18.05 | 579/572 |
| --files base | 2.74/2.29 | 2.38/2.17/2.05 | 148 |
| --files bgrep | 4.21/3.88 | 6.33/5.93/5.66 | 300 |
| empty /dev/null base | 1.92/1.61 | 1.61/1.53/1.38 | 135 |

分层：启动 cpu-min 1.38/minflt 135；walk collect 串行 ≈ --files−启动 ≈ 0.7ms cpu、+14 faults（getdents 78、openat 555 总、fstat 42 vs bgrep 515）；sci-r miss t1 cpu-min 8.96/minflt 199、t2 11.10/323、t3 11.30/413、t4 11.97/503、t5 13.60/754、t8 13.85/721、default(nw cap7) 13.92/722。**串行 collect 本身小（~0.7ms）；残差是并行固定层**：每 worker blk malloc 576K（obuf+readbuf 256K）首触页 ~65 faults/worker，t1→default cpu-min +5.0、faults +523。wall min t5 5.32 最优、t4 5.63、t1 9.29；cpu/faults 随 nw 单调涨。base 已胜 bgrep（wall/cpu-min），faults 输（734 vs 492）。

现有 nw 逻辑：count∈[256,512) cap7（-l cap5），count≥512 nw=ncpu。sci count=507 落 cap7 区。

## JEV 与变体实测

JEV jev-1.14.0 **A_cap4_only confidence 0.49**（A 0.62 / C cap4+lazy 0.20 / B lazy 0.16 / D cap5 0.02）。反馈 DM muse relay 58229。

- v1（ship）：count∈[256,512) nw cap 7→4、-l 5→4。sagrep.ts 不动，patch_scirserial.py 可再生。
- v2（测证据）：v1 + par_worker blk malloc→mmap NORESERVE。

同窗 interleaved（load ~4.5）：sci-r miss base minflt 730/727 → v1 502/495 → v2 493/500（lazy 无额外收益，JEV 验证）；v1 cpu q1 14.23/16.71 vs base 15.85/15.82，wall min 6.72/7.25 vs base 8.99/6.71 约平；hit minflt 812/841→593/584。md5 六格对 base 全等。二进制 727728 B 不变。

## 全门（25027，sa fifo-land/sci-own sci a09b0e8e，nameset/oracle PAR4，load 3–13 披露）

- nameset 66=63+3 同码；gate0 F1/F3/F4 OK、F4-async REJECT；negatives 9/9；prim sha ab8da104…f094281。
- oracle 169 对 lowfutex（673429fa）：missing []/[]，verdict 61/93/15，**changes 0/0、NEW FAILURES []**（大项无超时）。
- ftest nf 115/115、stream 59/61（2 stdin 登记项）、fifo 22/22、rcorr 151/151、symlink 61/61、residual 38/38、highi 100/100、bin 30/30、threads 36/36、verify rc0、md5 全等。
- faults 同窗 reps15×2 minflt med：low 1270/1272→1273/1272、high 4025/4158→4225/4127、-i 4126/4162→4159/4060、-c 1078→1078/1077、-n 4249/4038→4147/4138——噪声内平（cap 只影响 -r count<512 路径）。
- 八格：25024 仍不通，C+itoa+lowfutex+sci-r 合并待补。

（落地头待补）
