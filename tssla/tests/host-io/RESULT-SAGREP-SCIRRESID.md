# sagrep sci-r 最近格残差定价与实施（基线 main f78499cc lowresid）

muse DM 58700：sci-r 最近格 0.97 定价 JEV 实施，全门 FF，另一台机复测八格。
八格合并（25024 ff543d5bac46，load1 1.03–2.00）sci-r sa 6.15/6.35 med、
5.79/5.59 min vs bgrep 6.35/6.58、5.78/5.91，ratio 0.97/0.97，R1 min 输
0.01ms；其余七格 margin ≥0.91。bgrep 跨轮方差披露在案。

## 定价（25027，load ~6.0/4.6 争用披露，interleaved reps15×2，wall 争用口径）

sci/src 507 文件 9.1MB，pattern allocator 10833 hits（sa=bgrep 行数核）。
count=507 落 walk cap 带 [256,512) → nw=4（cap4 段 421edbd3 落地）。

| 格 | base wall med/min | base cpu med/q1/min | base minflt | bgrep wall med/min | bgrep cpu med/q1/min | bgrep minflt |
|---|---|---|---|---|---|---|
| sci-r-hit | 9.07/6.58、8.74/6.13 | 15.65/14.62/13.38、15.77/14.11/13.77 | 683/673 | 13.33/7.87、10.02/7.05 | 17.51/16.69/15.62、16.42/16.12/14.93 | 599/581 |
| sci-r-miss | 9.46/6.67、8.52/6.57 | 13.74/12.29/11.48、13.45/12.60/11.77 | 504/505 | 13.18/6.89、11.81/7.72 | 15.88/14.00/13.18、15.51/14.63/13.10 | 512/503 |
| sci-r-l | 7.46/5.28、9.77/6.34 | 11.90/11.41/10.75、13.26/11.94/11.23 | 505/509 | 8.57/6.51、10.48/8.23 | 14.85/13.80/12.43、15.08/14.88/12.95 | 453/436 |
| --files | 3.14/2.49、3.30/2.45 | 2.66/2.31/2.17、2.72/2.59/2.01 | 149/150 | 4.58/3.70、5.83/3.79 | 5.75/5.26/4.46、6.94/6.23/5.27 | 295/299 |
| empty | 2.08/1.72、2.15/1.57 | 1.73/1.53/1.41、1.71/1.59/1.32 | 135 | 2.93/2.20、2.80/2.29 | 2.27/2.18/1.97、2.47/2.31/2.05 | 197/196 |

base wall/cpu 已胜 bgrep（争用口径）；faults hit 输 +84/+92、-l 输 +52/+73、
miss 平。启动 cpu-min ~1.35/minflt 135；walk collect 串行 ≈ --files−启动
≈ 0.8ms cpu、+15 faults。

nw 分解（SAGREP_THREADS，cap4 带内 nw≥4 被 dispatch cap 截断，faults 平证）：
- hit：nw1 wall 14.49/12.25 cpu 11.54 minflt 217；nw2 10.43/7.92、14.35、482；
  nw3 10.94/7.33、14.11、642；nw4 7.13/6.20、14.46、683。
- miss：nw1 10.16/8.74、9.33、198；nw2 8.22/6.51、11.05、322；
  nw4 8.53/6.80、14.08、500。
- -l：nw1 12.23/10.45、10.16、203；nw4 9.38/7.67、12.54、513。
- 每 worker 固定层 minflt +~95–160（blk malloc 589824 = disp 64K + obuf
  256K@65536 + readbuf 256K@327680 首触；hit 比 miss 多 ~180 faults =
  obuf 输出累积首触 ~45 页/worker）。cpu 随 nw 涨（nw1 11.54 → nw4 14.46
  hit），wall 随 nw 降。串行段（启动+collect）wall 地板 ~2.5ms（--files
  min 2.45），并行段 cpu ~11ms/4 worker。

strace sci-r-hit：base read 511、openat 555、close 551、getdents64 78、
mmap 33、clone3 3、futex 7、fstat 42、write 13；bgrep futex 77、openat 549、
read 517、close 549、fstat 510、write 60、clone3 7（nw8）。base 系统调用
面已瘦于 bgrep；残差 = nw4 并行度上限（wall）+ blk 首触（faults）+
串行 collect/startup 地板。

代码事实：walk dispatch count∈[256,512) nw cap4（-l 同 4），count≥512
nw=ncpu，count<8 串行、--files thr256；par_worker claim 每文件一次 mutex
lock（futex 仅 7，未争用）；blk 576K/worker 一次 malloc；obuf cap 262144
满 flush（write 13 次）；readbuf 262144 整文件读（avg 18K）。

## JEV 与变体实测

JEV jev-1.14.0 **A_cap6_walk confidence 0.35**（A 0.44 / G_stop 0.30 /
C_blk_trim 0.15 / D 0.07 / E 0.02 / B/F 0.01）。反馈 DM muse relay 58720。

变体同窗 interleaved（load ~6.4/6.1 争用，wall med/min、cpu med、minflt med）：
- base nw4：hit 7.73/6.20、7.07/5.87，cpu 15.17/14.10，minflt 688/679；
  miss 7.14/5.59、6.98/5.41，cpu 13.59/12.69，minflt 501/503；
  -l 7.15/5.46、6.61/5.16，cpu 12.67/11.66，minflt 510/509。
- **v1 cap6（ship，JEV A）**：hit 7.77/6.03、7.19/5.61，cpu 16.75/16.81，
  minflt 880/869；miss 7.60/5.49、6.62/4.91，cpu 15.32/14.08，minflt
  676/678；-l 7.14/5.96、6.72/5.65，cpu 14.10/13.18，minflt 691/676。
  wall min 改善、med 争用口径平，cpu +1.5~2.7、minflt +190（+2 worker
  blk 首触，如定价预测），披露。低载 wall 收益待八格复测裁决。
- v2 cap8：hit wall med 8.67/7.66 更差，minflt 1075/1060，未 ship。
- v3 blk_trim（576K→256K）：hit minflt 841/836 **反升**于 base（预期降），
  cpu 17.23/16.02 升；miss/-l minflt 微降 482/491。blk_trim 预期证伪，未
  ship（obuf 64K flush 频次代价 > 首触节省，hit 格）。
- v4 cap6+trim：hit wall min 5.70/5.60 最优但 med 8.14/8.27、minflt
  1065/1048、cpu 18.49/17.89，未 ship。
- low/high/--files/empty 各变体噪声内平（cap 只影响 walk 带 [256,512)）。
  md5 十格四变体对 base 全等。二进制 727792 B libc-only。

实施 v1：walk dispatch count∈[256,512) nw cap 4→6（plain 与 -l 两处
store），sagrep.ts 不动，patch_scirresid.py 可再生。5000-r（count≥512
nw=ncpu）、low/high/-i/-c/-n 路径未动。风险披露：sci-r faults/cpu 回退
（minflt ~880 vs bgrep ~610、cpu ~16.8 vs bgrep ~17.7 仍胜 cpu），
换 wall margin；八格复测若 sci-r wall 无改善，登记回退候选。

## 全门（25027，sa fifo-land/sci-own sci a09b0e8e，nameset/oracle PAR4，load 6.7–16 披露）

- nameset 66=63 OK+3 REJECT 同码；gate0 F1/F3/F4 OK、F4-async REJECT；
  negatives 9/9；prim sha ab8da104…f094281。
- oracle 169 对 lowresid（f78499cc）：missing []/[]，verdict 61/93/15，
  **changes 0/0、NEW FAILURES []**。
- ftest nf 115/115、stream 59/61（2 stdin 登记项）、fifo 22/22、
  rcorr 151/151、symlink md5 unique=1+base-parity、residual 38/38、
  highi 100/100、bin 30/30、threads 36/36、verify rc0、md5 六格对 base
  全等、sorted unique=1（25ebb5b8）、-n md5 4ae06f89 稳定。
- faults gate bench（load 8.4–12.0）：sci-r-hit minflt med 677/677→
  876/895（bgrep 595/614）、cpu med 15.09/14.93→16.68/16.92（bgrep
  17.42/17.97 仍胜）、wall med 7.08/7.14→7.48/7.10、min 5.91/5.94→
  5.82/5.43；sci-r-miss minflt 500/508→676/684，wall med 6.63/6.33→
  5.79/6.61；sci-r-l minflt 512/515→672/683；low/high/-i/-c/-n 噪声内平
  （minflt low 991→993、high 2235→2201/2266、-c 832 平）。

（落地/八格复测待补）
