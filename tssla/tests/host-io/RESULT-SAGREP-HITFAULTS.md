# sagrep sci-r hit faults 残差定价与实施（基线 main 4b624e0b scirresid）

muse DM 58840：hit faults 876 对 bgrep 595 定价 JEV 实施全门 FF，
八格待 25024 恢复补。开工 group relay 58845。

## 定价（25027 load 5.35–5.48 争用披露，interleaved reps15×2，wall 争用口径）

sci/src 507 文件 9.1MB，max 文件 231973，>64K 8 个、>128K 2 个、>256K 0 个。
walk 带 [256,512) nw=6（scirresid cap6）。

| 格 | base wall med/min | base cpu med | base minflt | bgrep wall med/min | bgrep cpu med | bgrep minflt |
|---|---|---|---|---|---|---|
| sci-r-hit | 9.57/7.76、7.96/6.84 | 19.64、16.97 | 849、853 | 12.84/9.97、10.18/8.65 | 20.40、16.99 | 579、579 |
| sci-r-miss | 9.12/6.87、7.07/6.20 | 17.98、14.18 | 669、652 | 11.00/8.04、7.07/6.20* | 17.67、15.65 | 514、499 |
| sci-r-l | 8.21/5.80、7.84/5.79 | 14.51、13.09 | 671、665 | 11.02/7.42、8.54/6.05 | 15.97、14.28 | 452、444 |
| --files | 2.96/2.28、2.43/2.16 | 2.40、2.15 | 149 | 4.24/3.39、4.48/3.54 | 5.71、5.16 | 304、296 |
| low | 18.99/13.89、18.05/13.28 | 42.17、39.68 | 992、991 | 17.22/13.20、16.93/14.20 | 38.04、36.63 | 552、551 |
| high | 41.83/35.87、45.63/39.73 | 116.97、119.77 | 2268、2270 | 55.34/46.56、67.81/46.27 | 115.53、111.62 | 1231、1234 |
| empty | 2.30/1.67、1.78/1.44 | 1.88、1.49 | 135、134 | 2.94/2.43、2.11/1.96 | 2.36、1.91 | 197、197 |

（*miss bgrep R2 wall med 与 base 同为 7.07，争用噪声；cpu/minflt 为准。）

hit faults 输 +270/+274，miss 输 +155/+153，-l 输 +219/+221；
wall/cpu hit 胜或平。启动地板 minflt 134、--files 149（collect +15）。

nw 分解（SAGREP_THREADS，cap6 截断 nw≥6 平证）hit minflt：
nw1 217、nw2 526、nw3 583、nw4 696、nw5 870、nw6 861；
miss：199/323/409/498/654/647；-l：203/326/420/501/669/657。
每 worker 固定层 hit ~129、miss/-l ~90 faults；hit−miss ≈ +200
= obuf 输出累积首触 ~33 页/worker。

代码事实（translate.mjs 799a9bb4）：
- par_worker blk malloc 589824：disp 64K@0 + obuf 256K@65536
  （state+16 cap 262144）+ readbuf 256K@327680（cap 262144）；
  anc malloc 16384。
- dyn obuf 不 flush 累积、need>cap 时 doubling malloc+memcpy grow
  （旧 buf 不 free）；out_maybe_flush 阈值 mutex 时 len>65536、
  无 mutex >4M，grep_fd 路径调用，par_worker 结束 flush。
  故 obuf 首触 ≈ min(每 worker 输出累积, 64K+单文件输出)。
  scirresid v3 blk_trim（obuf cap 64K）hit faults 反升机理：
  cap 64K 触发 grow 代际 malloc 全触 + readbuf 128K chunk copy-out。
- readbuf 首触 = 每 worker 最大文件（max 232K，>64K 仅 8 文件）；
  readbuf cap 缩小使大文件走 chunk 路径（copy-out cap-class 分配）。
- bgrep hit 579（nw8）：启动 197 + 每 worker ~48。

候选：
A. maybe_flush 阈值 64K→16K（mutex 路径）：obuf 首触 ~33p→~8p/worker，
   预期 hit −~150，write 次数 ~4×（仍小），wall/cpu 风险低；
   连带所有 mutex dyn 路径（walk/parallel），low/high 须同窗验。
B. 阈值 64K→8K：obuf ~4p/worker，write ~8×，预期 hit −~175。
C. readbuf cap 256K→128K（walk slice）：miss/hit 每 worker 最大文件
   首触封顶 32p，2 个 >128K 文件 chunk copy-out 代价对冲。
D. A+C 组合。
E. readbuf cap 256K→64K：封顶 16p，8 个 >64K 文件 chunk 代价更大。
F. 停（faults 输但 wall/cpu 胜，八格 sci-r 0.97 靠 wall）。

## JEV 与变体实测

JEV jev-1.14.0 **A_flush16k confidence 0.62**（A 0.68 / D 0.21 /
F_stop 0.06 / C 0.03 / B 0.02 / E 0）。反馈 DM muse relay 58853。

变体同窗 interleaved reps15×2（load 4.13–4.59 争用，minflt med）：
- base：hit 892/878、miss 677/678、-l 692/671、low 992/993、
  high 2202/2268（bgrep hit 621/597、miss 517、-l 460/454）。
- v1 阈值 16K（JEV A 原样）：hit 877/880 **无收益证伪**；strace
  write 15 次与 base 相同——maybe_flush 调用点全在
  grep_fd_pread_par，walk par_worker 从不 flush（L_DONE 才 flush），
  阈值对 walk 路径是 no-op。v2 阈值 8K 同样平（876/870）。
  v4 readbuf128K 单独：hit 871/862、miss 658/660（−~20）。
- 修正机理（JEV D 形 + 调用点）：par_worker L_ADD 每 shard 后
  maybe_flush。
  - v5 worker-flush+16K：hit 746/738（−146/−140）、miss 平、
    -l 666/661、low/high 平，wall med 噪声、min 平，cpu 平。
  - v6 worker-flush+64K：hit 790/780。
  - **v7 v5+readbuf128K（ship）**：hit **721/715**（−171/−163 对
    同窗 base；对定价 base 849/853 −128/−138），miss 650/649、
    -l 667/646、low 993/992 平、high 2237/2269 平、-i/-c/-n
    噪声内平；wall med/min、cpu med 与 base 噪声内平
    （hit cpu 16.17/16.57 vs base 16.93/16.98，bgrep 17.30/17.20
    仍胜 cpu；hit faults 仍输 bgrep 610/596，如实）。
  md5 十格全变体对 base 全等。二进制 727792 B libc-only。

实施 v7：maybe_flush 阈值 mutex 65536→16384 + par_worker L_ADD
插入 maybe_flush(state) + walk readbuf cap 262144→131072
（walk_rec..par_worker slice 常数，布局不变，open flags 未动），
sagrep.ts 不动，patch_hitfaults.py v7 可再生。translate.mjs
sha256 baab7569a019cbfadb939a0594a307fb484ad1c46b97d9b4ab9755d3b836e2e4。
正确性：flush 在 shard 完成点、state 独占、wmutex 串行 write，
与 L_DONE flush 同路径；readbuf cap 只影响整文件读上限，
>128K 文件走既有 chunk 路径（ftest rcorr/bin 覆盖）。

## 全门（25027，sa fifo-land/sci-own sci a09b0e8e，nameset/oracle PAR4，load 3.7–10.1 披露）

注：首轮 ftest 脚本 cp translate-v1 覆盖 wt，gate 误跑 v1，
faults bench 无收益暴露；修正 cp translate-v7 后 ftest+gate 全重跑，
以下为 v7 数。

- nameset 66=63 OK+3 REJECT 同码；gate0 F1/F3/F4 OK、F4-async
  REJECT；negatives 9/9；prim sha ab8da104…f094281。
- oracle 169 对 scirresid（4b624e0b）：missing []/[]，verdict
  61/93/15，**changes 0/0、NEW FAILURES []**。
- ftest nf 115/115、stream 59/61（2 stdin 登记项）、fifo 22/22、
  rcorr 151/151、symlink md5 unique=1+base-parity、residual 38/38、
  highi 100/100、bin 30/30、threads 36/36、verify rc0、md5 六格
  对 base 全等、sorted unique=1（25ebb5b8）、-n md5 4ae06f89 稳定。
- faults gate bench（load 9.65–9.95）：sci-r-hit minflt med
  878/905→**713/715**（bgrep 601/599，仍输 +112/+116 如实）、
  cpu med 15.28/18.24→15.08/16.37（bgrep 17.09/17.95 胜）、
  wall med 7.43/10.90→7.10/9.59、min 6.36/6.15→5.98/6.06；
  miss 668/655→645/639，-l 672/668→658/649；
  low 992→993 平、high 2298→2269、-i/-c/-n 噪声内平。

## 落地

（待填）

## 八格

25024 ff543d5bac46 入口仍 kex reset（proxy 198.19.0.1:3128，
2026-12-17 11:3x 复探），scirresid+hitfaults 八格复测待入口
恢复登记，未拿 25027 争用数冒充。

## 磁盘清理（muse group 58946）

删已完工线 corpus 副本 sagrep-scirserial/corpus +
sagrep-highresid/corpus（各 467,281,794 B）与 home/.cache
（sagrep-scirserial、sagrep-lowresid 各 45,600,795 B），
du -sb 回收 1,025,765,178 B；df 16G/97%→22G/96%（后全线
清理至 28G/95%）。group relay 58973。工作目录/证据/克隆/
flagged 未动，sci-own sa 与在用 corpus 保留。
