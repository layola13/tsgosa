# sagrep high 格残差定价与实施（基线 main 421edbd3 sci-r）

## 定价（25027，load 9–10 争用披露，cpu/minflt 同窗 interleaved reps15×2，wall 争用口径）

corpus/high.txt 100MB、1190477 行×84B、595239 命中、输出 50MB。381 shard（256K）、nw8、window24、lag-1 streaming。

| 格 | base cpu med/q1/min | base minflt med/min | bgrep cpu med/q1/min | bgrep minflt med/min |
|---|---|---|---|---|
| high | 119.7/114.9/112.0、118.9/113.2/106.1 | 4093/3731、4193/3865 | 96.4/63.8/48.7、98.0/91.8/55.1 | 1247/319、1308/317 |
| highmiss | 46.4/44.7/42.8、44.2/42.4/38.3 | 1268/1265、1266/1264 | 34.6/30.2/28.5、34.5/33.2/28.9 | 507/275、530/278 |
| -i | 112.2/108.5/96.5、107.1/105.0/93.3 | 4325/3865、4259/3499 | 120.8/74.4/67.7、120.3/105.5/63.8 | 1359/319、1420/318 |
| -c | 46.0/44.2/42.2、43.8/43.1/42.2 | 1077/1025、1078/1072 | 42.0/40.2/35.2、43.5/40.9/37.7 | 640/276、704/275 |
| -n | 180.4/173.7/166.8、184.0/181.5/160.7 | 4352/3518、3829/3412 | 128.4/112.6/69.1、131.6/123.5/74.1 | 1204/321、1246/321 |
| low | 43.1/41.6/39.3、45.4/43.8/40.9 | 1270/1268 | 36.5/31.4/28.4、41.3/37.3/30.5 | 548/292、552/293 |
| empty | 1.6/1.5/1.3 | 134 | 2.1/2.1/1.9 | 197 |

wall med high base 59.3/60.5 vs bgrep 65.1/66.8（争用口径，base 胜）；八格 low-load s256 时 high 0.80/0.84。

分层（base）：
- 并行固定层（highmiss≈low）：cpu ~44–46、minflt 1267。bgrep miss cpu 34.5、minflt med ~520/min ~277。残差 cpu +10、faults +750~990（segbuf 270K×8 首触 ~528 页、wobuf、arena/栈）。
- emit/copy-out 层（high−highmiss）：cpu +73、minflt +2850。bgrep emit 层 cpu med +62、minflt med +740/min +40。**high faults 残差主体在 emit 层**。
- 代码事实：worker wobuf cap=flen+65536≈327680 复用、olen≈131072；olen≤1MB 走 copy-out：malloc(olen+1=131073) 或 freelist pop（worker 每 shard pop 1、flusher batch push 全部，window24）+ memcpy 131KB/shard（全程 50MB memcpy）。strace high：pread64 383、futex 355、write 381、mmap 158、munmap 120、clone3 8；bgrep pread64 761、futex 1433、write 569、clone3 4（nw4）。
- 循环 buffer 理论首触：copy buffer ~32 个×32 页≈1024 + wobuf 8×32=256 ≈1280 < 实测 emit 层 2850。差额疑似 glibc arena/trim：malloc(131073) 恰过默认 mmap/trim 阈值 128K，free top chunk trim 归还、再 malloc 重触页；8 arena + flusher 跨 arena free 加剧。bgrep minflt min 318（buffer 复用干净）而 med 1250（同类抖动）。

## JEV 与变体实测

（待填）

JEV jev-1.14.0 **A_handover_swap_capclass confidence 0.69**（A 0.75 / D 0.10 / C 0.07 / B 0.06 / E 0.02）。反馈 DM muse relay 58391。**实测证伪 A**，ship C（v2）。

变体同窗 interleaved（load 9–11，high minflt med / cpu med）：
- base：4094/4095、cpu 124.9/124.9；复测轮 3864/3993、127.2/127.9。
- v1 A swap+capclass：4722/4752（反升）、cpu 约平；修复 cap bug 后复测 4158/4158 仍劣于 base。swap 消费 freebuf 后 pop miss 时 malloc 新 buffer 扩循环集，疑似主因。
- **v2 C capclass（ship）**：3135/3070、cpu 119.6/117.7；修复后复测 2675/2706、cpu 122.8/120.9（对 base 3864/3993、127.2/127.9）。-i minflt 4256/4195→2905/2973、复测 3962/4060→2676/2676。
- v3 B mallopt：4119/4248 无效。v4 C+B、v5 cap262144：与 v2 噪声内同级（high minflt med 2876–3341 / 2940–3171），不取 glibc FFI。
- 首版 capclass bug：needsz 固定 327680，olen∈(327680,1MB] 时 memcpy 溢出，ftest_rcorr bin-10m.bin-multi segfault 抓住；改 needsz=max(olen+1,327680)（olen≥65536）后 bin 复测 rc=2 正常、rcorr 151/151。v4/v5 同 bug 仅作 high 格（olen=131072）对照证据，未 ship。
- md5 八格对 base 全等。二进制 727744 B（base 727728）libc-only。

实施 v2：`__ts_host_range_worker_pread` copy-out 分配尺寸 olen≥65536 时取 max(olen+1, 327680)（cap class，与 wobuf cap 同级），freelist 循环 buffer 尺寸统一、arena 同尺寸 bin 复用。sagrep.ts 不动，patch_highresid.py 可再生（v1/v3/v4/v5 对照保留）。-n 路径未动。

## 全门（25027，sa fifo-land/sci-own sci a09b0e8e，nameset/oracle PAR4，load 4–9 披露）

- nameset 66=63 OK+3 REJECT 同码；gate0 F1/F3/F4 OK、F4-async REJECT；negatives 9/9；prim sha ab8da104…f094281。
- oracle 169 对 sci-r（421edbd3）：missing []/[]，verdict 61/93/15，**changes 0/0、NEW FAILURES []**。
- ftest nf 115/115、stream 59/61（2 stdin 登记项）、fifo 22/22、rcorr 151/151、symlink md5 unique=1+base-parity、residual 38/38、highi 100/100、bin 30/30、threads 36/36、verify rc0、md5 六格对 base 全等。
- faults 同窗 reps15×2 minflt med：high 4062/4257→2742/3267、-i 3928/4228→2709/3301、cpu med high 127.6/122.8→119.4/115.7、-i 111.0/112.4→103.9/109.7；low/-c 平、-n 噪声内（4037–4250→4037/4043）。
- 八格：25024 三入口仍不通（banner 超时/host key 不符），C+itoa+lowfutex+sci-r+highresid 合并待补，未拿争用数冒充。

落地：见下（提交后补记）。
