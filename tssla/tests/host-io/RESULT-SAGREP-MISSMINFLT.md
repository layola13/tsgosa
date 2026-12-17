# sagrep miss minflt 残差定价与实施（基线 main dc29e2e5 hitminflt）

muse DM 59227：miss minflt 残差定价 JEV 实施全门 FF。
开工 group relay 59244。

## 定价（25027 load1 5.44–5.48 争用披露，interleaved reps15×2）

sci/src 507 文件 9.1MB，walk 带 [256,512) nw=6。

| 格 | base wall med/min | base cpu med | base minflt | bgrep wall med/min | bgrep cpu med | bgrep minflt |
|---|---|---|---|---|---|---|
| sci-r-hit | 8.75/5.95、8.90/5.87 | 18.41、17.88 | 698、696 | 11.21/6.75、11.83/8.45 | 20.80、18.07 | 597、597 |
| sci-r-miss | 9.05/6.55、7.30/5.45 | 15.86、16.58 | 630、639 | 9.50/7.03、9.69/6.42 | 16.76、16.51 | 511、516 |
| sci-r-l | 6.66/5.38、7.90/6.07 | 13.95、14.22 | 640、638 | 7.83/5.66、11.02/6.54 | 14.69、15.45 | 467、463 |
| --files | 3.04/2.71、2.67/2.32 | 2.63、2.35 | 146、145 | 5.19/3.77、5.05/3.97 | 7.14、6.21 | 310、305 |
| empty | 1.99/1.55、2.13/1.80 | 1.64、1.75 | 135、134 | 2.56/2.15、2.76/2.35 | 2.19、2.35 | 198、197 |

miss faults 输 +119/+123，-l +173/+175，hit +101/+99；
wall/cpu 三格全胜。启动地板 134，--files 145（均胜 bgrep）。

nw 分解 minflt：miss nw1 178、nw2 287、nw3 373、nw4 462、
nw5 634、nw6 634、nw8 636；hit 198/315/413/512/693/691/699；
-l 178/286/375/465/636/634/627。nw4→5 跳 +172（miss）/+181
（hit）/+171（-l），nw5=6=8 同级——第 5 worker 起固定层陡增
（疑 glibc per-thread arena 新建触页），nw4 时 miss 462 已胜
bgrep 511，wall min miss nw4 5.76 vs nw6 5.45、hit 6.94 vs
6.00，cpu nw4 更低。

代码事实（translate-base 3b335f00）：
- par_worker blk malloc 589824：disp 64K@0（触 ~1p）+ obuf
  256K@65536（cap 262144，flush 阈值 8K，触 ~3p）+ readbuf
  @327680 cap 65536（触封顶 16p，尾 196K 从不触）。
- anc malloc 16384（触 1p）。
- readbuf 64K→32K 前段 v3 实测 hit 无增益、cpu +3。

候选：
A. walk nw cap 6→4（带 [256,512)，plain/-l 两处）：预期
   miss/hit/-l minflt −~170（nw4 实测），cpu 降；wall min
   争用口径 hit +0.94/miss +0.31，sci-r 0.97 最近格 wall 风险。
B. blk 布局压缩：obuf cap 256K→64K、blk 589824→196608
   （disp64+obuf64+readbuf64）：触页理论不变，malloc 尺寸降，
   收益存疑；obuf 单 shard 输出 >64K 走 grow。
C. blk 压到 mmap 阈值下：disp 64K→16K + obuf cap 32K +
   readbuf 64K，blk 114688 <128K 走 arena heap：页可能复用
   已触 arena，预期不确定；disp 16K 深路径溢出风险须查界。
D. readbuf cap 64K→32K：前段 v3 hit 无增益 cpu +3，miss
   预期同理弱。
E. A + B。
F. 停（wall/cpu 胜，miss faults +119 披露）。

## JEV 与变体实测

JEV jev-1.14.0 **A_nwcap4 confidence 0.92**（A 0.93 / F_stop 0.05 /
B 0.01 / D 0.01）。反馈 DM muse relay 59258。

变体同窗 interleaved reps15×2（load1 3.86–5.81 争用，minflt med）：
- base：miss 636/633、hit 703/697、-l 639/633（bgrep miss
  517/514、hit 604/604、-l 456/452）。
- **v1 nwcap4（ship，JEV A）**：miss **463/463**（−173/−170，胜
  bgrep）、hit **512/509**（胜 bgrep）、-l **464/465**（bgrep
  456/452，近持平 +8/+13 如实）；cpu med miss 16.03/15.79→
  13.64/14.26、hit 17.50/18.39→15.60/16.05；wall med miss
  7.64/10.42→6.89/8.67、hit 7.90/8.50→7.54/8.85 噪声内；
  low/high/-i/-c/-n minflt 平。
- v2 blkshrink（JEV B）：miss 636/628、hit 716/719 无增益，未 ship。
- v3 v1+v2：miss 463/462、hit 526/525 不优于 v1，未 ship。
md5 十格全变体对 base 全等。二进制 727808 B libc-only。

实施 v1：walk nw cap 6→4（带 [256,512)，plain/-l 两处 store），
sagrep.ts 不动，patch_missminflt.py v1 可再生。translate.mjs
sha256 9810ecea3aff6cec384b4c72c7ee704d1e393cbf4721d596ebe0a87e023d1d8a。
正确性：只改 worker 数上限，claim/flush/顺序语义不变；ncpu≤4
时 over4 不触发、行为不变。

## 全门（25027，sa fifo-land/sci-own sci a09b0e8e，nameset/oracle PAR4，load 6.5–12.5 披露）

- nameset 66=63 OK+3 REJECT 同码；gate0 F1/F3/F4 OK、F4-async
  REJECT；negatives 9/9；prim sha ab8da104…f094281。
- oracle 169 对 hitminflt（dc29e2e5）：missing []/[]，verdict
  61/93/15，**changes 0/0、NEW FAILURES []**。
- ftest nf 115/115、stream 59/61（2 stdin 登记项）、fifo 22/22、
  rcorr 151/151、symlink md5 unique=1+base-parity、residual 38/38、
  highi 100/100、bin 30/30、threads 36/36、verify rc0、md5 六格
  对 base 全等、sorted unique=1（25ebb5b8）、-n md5 4ae06f89 稳定。
- faults gate bench（load1 8.94–10.16 重争用）：sci-r-miss minflt
  med 631/618→**461/463**（bgrep 517/500，胜）、hit 697/698→
  510/512（bgrep 604/599，胜）、-l 641/640→465/463（bgrep
  461/440，+4/+23 如实）；low/high/-i/-c/-n 平；cpu med 三格降，
  wall med 争用噪声、min 平或降。

## 八格

scirresid+hitfaults+hitminflt+missminflt 八格复测待 8 核机登记
不挡，未拿 25027 争用数冒充。sci-r wall 低载待复测（cap4 wall
风险披露：争用口径 med/min 未见回退）。
