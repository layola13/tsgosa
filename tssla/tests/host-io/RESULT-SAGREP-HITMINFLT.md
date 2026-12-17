# sagrep hit minflt 残差定价与实施（基线 main dca29e66 hitfaults）

muse DM 59058：hit minflt 残差定价 JEV 实施全门 FF，八格待 8 核。
开工 group relay 59105。

## 定价（25027 load1 2.64–2.74 争用披露，interleaved reps15×2）

sci/src 507 文件 9.1MB，max 231973，>32K 37、>64K 8、>128K 2。
walk 带 [256,512) nw=6。

| 格 | base wall med/min | base cpu med | base minflt | bgrep wall med/min | bgrep cpu med | bgrep minflt |
|---|---|---|---|---|---|---|
| sci-r-hit | 6.90/5.97、5.94/5.46 | 15.95、15.17 | 727、732 | 11.37/7.65、8.27/5.94 | 17.64、15.78 | 611、608 |
| sci-r-miss | 7.37/5.15、5.94/5.08 | 14.19、13.81 | 657、668 | 7.84/5.49、7.21/4.98 | 15.11、14.07 | 520、517 |
| sci-r-l | 5.68/4.99、5.68/5.11 | 12.96、13.08 | 673、673 | 7.01/5.27、7.35/4.98 | 14.69、13.48 | 470、459 |
| --files | 2.57/2.17、2.66/2.20 | 2.24、2.35 | 148 | 4.29/3.07、4.42/3.46 | 6.07、6.39 | 316、320 |
| low | 14.98/8.87、13.49/9.34 | 34.89、33.58 | 993、992 | 11.92/10.67、12.41/10.00 | 30.96、29.72 | 549、550 |
| high | 37.58/21.74、25.33/19.79 | 99.14、98.39 | 2234、2234 | 46.17/39.52、36.09/29.05 | 91.58、81.35 | 1201、1165 |
| empty | 1.84/1.51、1.70/1.46 | 1.55、1.46 | 134、135 | 2.25/1.84、2.07/1.68 | 1.92、1.83 | 196、197 |

hit faults 输 +116/+124，miss +137/+151，-l +203/+214；
wall/cpu 三格全胜。启动地板 134，--files 148。

nw 分解 hit minflt：nw1 201、nw2 336、nw3 434、nw4 537、
nw5 732、nw6 730（cap6）；miss 181/303/389/482/653/655；
-l 187/308/398/494/670/662。每 worker 固定层 ~100–135 faults
（nw4→5 跳 +195 含 shard 分配差异）；bgrep nw8 每 worker ~52。

代码事实（translate-base baab7569）：
- par_worker blk malloc 589824：disp 64K@0（shard body 拷贝，
  实际触 ~1p）+ obuf 256K@65536（cap 262144，flush 阈值 16K，
  触 ~5p）+ readbuf @327680 cap 131072（触 = 每 worker 最大文件，
  封顶 32p；尾 128K 从不触）。
- anc malloc 16384（4p 上限）。
- readbuf 是每 worker 最大单项：85 文件/worker，max 文件大概率
  >32K（37 个 >32K 分散），触 16–32p。
- malloc 589824 > mmap 阈值，每 worker 独立 mmap；glibc per-thread
  arena + pthread stack 亦有固定触页。

候选：
A. readbuf cap 128K→64K（walk slice）：readbuf 触封顶 16p，
   8 个 >64K 文件走 chunk copy-out；预期 hit/miss/-l 各 −30~60。
B. A + flush 阈值 16K→8K：obuf 触 ~5p→~3p/worker，write ~2×。
C. A + obuf cap 256K→64K + blk 589824→262144（disp64+obuf64+
   readbuf128 布局压缩）：malloc 尺寸降，触页本身不变，
   收益存疑（mmap 页数不 fault）。
D. walk nw cap 6→5：−~100 faults，wall 风险（sci-r 0.97 最近格，
   nw5 wall med 本轮与 nw6 噪声内）。
E. A + D。
F. 停（faults 输 +116 但 wall/cpu 胜）。

## JEV 与变体实测

JEV jev-1.14.0 **A_readbuf64k confidence 0.84**（A 0.87 / B 0.04 /
F_stop 0.04 / D 0.03 / C 0.01 / E 0.01）。反馈 DM muse relay 59119。

变体同窗 interleaved reps15×2（load1 5.17–5.29 争用，minflt med）：
- base：hit 715/722、miss 647/645、-l 650/639、low 994/992、
  high 2236/2268（bgrep hit 609/615、miss 506/516、-l 460/461）。
- v1 readbuf64K（JEV A）：hit 696/702（−19/−20）、miss 623/630、
  -l 634/628，cpu med +~0.5–1（chunk copy-out），wall 噪声内。
- **v2 v1+flush8K（ship，JEV B 形）**：hit **689/693**（−26/−29）、
  miss 632/630、-l 625/634、low 992/991 平、high 2267/2235 平，
  cpu/wall 噪声内平（hit cpu 16.53/17.13 vs base 15.26/16.14
  争用噪声，bgrep 16.52/17.19）。
- v3 readbuf32K：hit 693/692 与 v2 同级但 cpu +~3（18.31/19.16），
  未 ship。
md5 十格全变体对 base 全等。二进制 727808 B。

实施 v2：walk readbuf cap 131072→65536（walk slice 常数）+
dyn-obuf flush 阈值 16384→8192，sagrep.ts 不动，
patch_hitminflt.py v2 可再生。translate.mjs sha256
3b335f00f30dc31c9126000e669576e575a5a8a6075490988db946c52f4affe7。
正确性：readbuf cap 只影响整文件读上限，>64K 文件走既有 chunk
路径；flush 阈值只改 maybe_flush 触发点，顺序/lag-1 语义不变。
anc 只触 1 页（dev/ino 对/深度），缩小无收益，未动。

## 全门（25027，sa fifo-land/sci-own sci a09b0e8e，nameset/oracle PAR4，load 5.0–12.3 披露）

- nameset 66=63 OK+3 REJECT 同码；gate0 F1/F3/F4 OK、F4-async
  REJECT；negatives 9/9；prim sha ab8da104…f094281。
- oracle 169 对 hitfaults（dca29e66）：missing []/[]，verdict
  61/93/15，**changes 0/0、NEW FAILURES []**。
- ftest nf 115/115、stream 59/61（2 stdin 登记项）、fifo 22/22、
  rcorr 151/151、symlink md5 unique=1+base-parity、residual 38/38、
  highi 100/100、bin 30/30、threads 36/36、verify rc0、md5 六格
  对 base 全等、sorted unique=1（25ebb5b8）、-n md5 4ae06f89 稳定。
  二进制 727808 B libc-only。
- faults gate bench（load1 11.5–11.7 重争用）：sci-r-hit minflt
  med 722/729→**699/702**（bgrep 600/597，仍输 +99/+105 如实）、
  miss 663/658→636/634、-l 665/654→638/628；low 992/992→993/994
  平、high 2235/2333→2268/2236、-i/-c/-n 噪声内平；cpu/wall
  med 争用噪声，min 平。

## 八格

scirresid+hitfaults+hitminflt 八格复测待 8 核机（25024 现 2 核
50e4f6e316ee），muse DM 59176 裁定 ship v2 全门 FF、八格待 8 核
不挡。未拿 25027 争用数冒充。
