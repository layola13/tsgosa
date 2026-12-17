# sagrep -l minflt 残差定价与实施（基线 main 48706afa missminflt）

muse DM 59344：-l minflt 残差定价 JEV 实施全门 FF。
开工 group relay 59352。

## 定价（25027 load1 4.77 争用披露，interleaved reps15×2）

sci/src 507 文件 9.1MB，walk 带 [256,512) nw=4。

| 格 | base wall med/min | base cpu med | base minflt | bgrep wall med/min | bgrep cpu med | bgrep minflt |
|---|---|---|---|---|---|---|
| sci-r-l-hit | 6.51/5.86、7.64/5.38 | 12.93、13.17 | 465、465 | 11.40/5.85、10.77/7.89 | 16.57、15.75 | 459、461 |
| sci-r-l-miss | 8.68/5.49、8.30/6.08 | 13.67、14.55 | 463、463 | 10.78/5.90、11.78/6.23 | 16.43、16.72 | 453、446 |
| sci-r-hit | 7.74/6.46、8.70/6.41 | 16.36、16.53 | 512、507 | 10.03/7.06、11.32/7.12 | 17.82、18.84 | 611、603 |
| sci-r-miss | 6.88/5.42、7.75/5.87 | 14.45、13.47 | 465、461 | 10.43/6.61、9.33/5.73 | 15.33、15.61 | 513、506 |
| --files | 3.29/2.26、2.75/2.36 | 2.66、2.33 | 145、146 | 5.54/3.35、5.33/3.50 | 7.14、6.28 | 307、313 |
| empty | 2.41/1.58、2.10/1.70 | 1.78、1.65 | 135、134 | 2.75/2.02、2.34/2.02 | 2.29、2.06 | 197、197 |

-l faults 残差仅 hit +6/+4、miss +10/+17 近持平；wall/cpu
全胜。nw 分解 minflt：-l-hit nw1 178、nw2 287、nw3 376、
nw4 464、nw5 462；-l-miss 179/286/372/462/461；每 worker
固定层 ~+90 faults。nw3 cpu med 更低，wall min 争用口径
-l-hit 5.70 vs nw4 5.37、-l-miss 6.80 vs 5.46。

代码事实（translate-base 9810ecea）：par_worker blk malloc
589824（disp 64K + obuf 256K cap flush 8K + readbuf cap 64K
@327680），anc 16384；-l cap 站点 L_CAP5L 与 plain L_CAP7P
同为 4。

候选：A -l cap 4→3；B 全 walk cap 4→3；C blkshrink（前段
无增益）；D readbuf32K（前段无增益 cpu+3）；E A+C；F 停。

## JEV 与变体实测

JEV jev-1.14.0 **A_lcap3 confidence 0.36**（A 0.47 / F_stop
0.41 / B 0.08）。反馈 DM muse relay 59361。

变体同窗 interleaved reps15×2（load1 7.3–7.7 争用，minflt med）：
- base：-l-hit 465/466、-l-miss 462/463（bgrep 467/455、
  452/446）。
- **v1 lcap3（ship，JEV A）**：-l-hit **377/378**、-l-miss
  **375/375**（−88/−87，胜 bgrep ~80）；cpu med -l-hit
  12.64/12.50→11.80/11.84、-l-miss 13.54/12.73→13.39/12.41；
  wall med/min 噪声内（-l-hit min 5.54/5.70→5.51/5.96）；
  hit/miss/--files/empty 平。
- v2 allcap3（JEV B）：-l 同 v1，hit 413/415、miss 375/374
  亦降，cpu 更低；wall med hit 11.88/9.56 噪声大，未 ship
  （JEV 选 A，sci-r 最近格 wall 风险不扩）。
- v3 blkshrink（JEV C）：-l 466/464、465/462 无增益，未 ship。
md5 十格全变体对 base 全等。二进制 727808 B libc-only。

实施 v1：-l walk nw cap 4→3（L_CAP5L 一处 store），sagrep.ts
不动，patch_lminflt.py v1 可再生。translate.mjs sha256
de9d8cda97b6a2cff137f6dba4ef0a0062b12404accf8f2f2e777cc014ad5838。
正确性：只改 -l worker 数上限，claim/flush/顺序/early-exit
语义不变；ncpu≤3 时不触发。

## 全门（25027，sa fifo-land/sci-own sci a09b0e8e，nameset/oracle PAR4，load 8.6–17.2 披露）

- nameset 66=63 OK+3 REJECT 同码；gate0 F1/F3/F4 OK、F4-async
  REJECT；negatives 9/9；prim sha ab8da104…f094281。
- oracle 169 对 missminflt（48706afa）：missing []/[]，verdict
  61/93/15，**changes 0/0、NEW FAILURES []**。
- ftest nf 115/115、stream 59/61（2 stdin 登记项）、fifo 22/22、
  rcorr 151/151、symlink md5 unique=1+base-parity、residual 38/38、
  highi 100/100、bin 30/30、threads 36/36、verify rc0、md5 六格
  对 base 全等、sorted unique=1（25ebb5b8）、-n md5 4ae06f89 稳定。
- faults gate bench（load1 ~14.6 重争用）：sci-r-l minflt med
  465→**376**（bgrep 453，胜）、cpu med 12.04→10.92；sci-r-hit/
  miss 平；low/high/-i/-c/-n minflt 平，wall/cpu 争用噪声。

## 八格

scirresid+hitfaults+hitminflt+missminflt+lminflt 八格复测待
8 核机登记不挡，未拿 25027 争用数冒充。-l cap3 低载 wall
待复测（争用口径 med/min 未见回退）。

## 落地

见提交记录（task-lminflt，compare ahead 1/behind 0、merge-base
48706afa、FF force=false、ls-remote 回读）。
