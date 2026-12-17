# sagrep low 格残差定价与实施（基线 main e978a0ba highresid）

## 定价（25027，load 6.6–9.1 争用披露，cpu/minflt 同窗 interleaved reps15×2，wall 争用口径不冒充低载）

low.txt 100MB、1190476 行、381 shard（256K）、nw8、window24、lag-1 streaming。low 是唯一输格（low-load 八格 s256 时 1.04/1.06 vs bgrep，其余胜）。

| 格 | base cpu med/q1/min | base minflt med/min | bgrep cpu med/q1/min | bgrep minflt med/min |
|---|---|---|---|---|
| low | 44.4/43.2/41.5、42.3/41.5/39.6 | 1271/1269、1271/1268 | 36.5/33.5/30.3、37.6/35.6/29.6 | 550/294、552/294 |
| lowmiss | 48.9/47.1/43.8、51.7/49.8/43.8 | 1266/1264、1267/1265 | 37.6/33.7/29.7、38.9/36.7/31.0 | 505/277、507/281 |
| high | 119.3/114.4/105.4、116.0/109.2/107.3 | 2839/2610、2941/2610 | 99.2/74.0/49.6、96.9/89.8/48.9 | 1359/317、1229/319 |
| -i | 106.7/97.3/93.4、105.2/102.1/95.7 | 2808/2609、2840/2609 | 118.4/108.8/75.7、124.2/119.0/69.1 | 1262/323、1246/321 |
| -c | 46.7/44.5/43.9、48.6/46.5/44.4 | 1076/1024、1078/1021 | 46.8/42.5/38.1、48.5/46.0/42.3 | 703/277、703/279 |
| empty | 1.7/1.4/1.3、1.5/1.4/1.3 | 135/133 | 2.3/2.0/1.8、2.1/1.8/1.7 | 197/194 |

wall med low base 27.6/18.6 vs bgrep 23.8/19.5（争用口径互有胜负）；wall min base 22.1/15.8 vs bgrep 18.8/13.5（base 输）。残差 cpu +5~8、minflt +720（med）/+977（min 口径 bgrep buffer 复用干净时）。

nw 分解（SAGREP_THREADS，load ~6.6，cpu med/min、minflt med、wall med/min）：
- low：nw1 cpu 34.9/32.6、35.8/33.6 minflt 294 wall 33.5/31.3、35.4/33.0；nw4 cpu 40.0/36.4、40.2/37.7 minflt 714 wall 17.0/12.0、17.8/15.3；**nw6 cpu 38.6/36.3、44.2/41.0 minflt 991 wall 12.6/11.1、17.9/12.1**；nw7 cpu 41.2/37.5、46.3/42.6 minflt 1130 wall 14.3/10.8、20.0/14.1；nw8 cpu 44.9/41.1、44.5/41.1 minflt 1270 wall 16.6/12.8、21.5/13.9。
- high：nw6 cpu 112.1/102.1、113.4/101.0 minflt 2267/2265 wall 43.8/26.9、35.6/25.3；nw8 cpu 125.0/108.0、113.9/106.1 minflt 2971/3070 wall 50.3/31.7、43.3/29.5。-i nw6 wall min 24.3/41.8 vs nw8 31.6/39.7（混合）。
- **每多一 worker minflt +~140**（294→435→714→991→1130→1270）：segbuf 270336B 首触 66 页 + 栈/arena/wobuf 首页/copy buffer。taskset 不改 nw（threads() 读 sysconf 非 affinity），bgrep nw 随 affinity（clone3 4）。

strace low：base pread64 383、futex 552、mmap 66、munmap 30、clone3 8、write 13；bgrep pread64 384、futex 189、mmap 28、clone3 4、write 2。pread 同数（同 shard 尺寸），残差在 worker 数×固定层 + futex/mmap  churn。

代码事实：nw=min(threads,8) 全 pread_par 路径共用（plain/-i/-c）；segbuf need=page-round(readlen≈270336) 每 worker 复用；wobuf cap=flen+65536≈327680 malloc（mmap 级）每 worker；copy-out olen 小走 freelist/malloc(olen+1)；flusher batch k≤32、window24；worker 完成每 shard 一次 mutex lock+条件 signal。

## JEV 与变体实测

JEV jev-1.14.0 **A_cap6_global confidence 0.76**（A 0.79 / C 0.07 / G 0.07 / B 0.06 / E 0.01 / D 0 / F 0）。反馈 DM muse relay 58527。ship v1（A），实测与 JEV 一致。

变体同窗 interleaved（load 5.3–5.8，minflt med / cpu med / wall med/min）：
- base nw8：low 1271/1270、cpu 45.6/45.2、wall 17.9/14.9、18.9/12.3；high 2940/3039、cpu 122.2/128.7；-i 2939/2675；-c 1078/1078。
- **v1 cap6（ship）**：low **993/992**、cpu **42.1/41.1**、wall 20.6/10.9、16.9/12.3；high **2268/2236**、cpu 111.8/114.4、wall 36.8/26.2、42.2/28.8；-i 2235/2234、cpu 101.3/102.0；-c **832/831** cpu 平；-n 未动路径噪声内。bgrep low minflt 550、cpu 38.6/36.8（仍输 faults/cpu，如实）。
- v2 cap7：low 1130/1131、cpu 44.5/41.8，中间档。
- v3 cap6+window48：low cpu 41.0/39.2 略优、wall min 11.9/9.9，但 high minflt 3027/3027（window buffer 存活）劣于 v1，未 ship（JEV D=0 实测一致）。
- md5 九格对 base 全等。二进制 727792 B libc-only。

实施 v1：`__ts_host_grep_fd_pread_par` nw cap 8→6（plain/-i/-c 大文件路径；walk 与 -n buf_par cap 未动）。sagrep.ts 不动，patch_lowresid.py 可再生。风险披露：high/-i 低载 wall 6 vs 8 worker 定价时未测（25024 当时不通），八格合并在新实例 ff543d5bac46 补测，cap6 high/-i wall 为重点。

## 全门（25027，sa fifo-land/sci-own sci a09b0e8e，nameset/oracle PAR4，load 4.3–9.5 披露）

- nameset 66=63 OK+3 REJECT 同码；gate0 F1/F3/F4 OK、F4-async REJECT；negatives 9/9；prim sha ab8da104…f094281。
- oracle 169 对 highresid（e978a0ba）：missing []/[]，verdict 61/93/15，**changes 0/0、NEW FAILURES []**。
- ftest nf 115/115、stream 59/61（2 stdin 登记项）、fifo 22/22、rcorr 151/151、symlink md5 unique=1+base-parity、residual 38/38、highi 100/100、bin 30/30、threads 36/36、verify rc0、md5 六格对 base 全等、sorted unique=1（25ebb5b8）、-n md5 4ae06f89 稳定。
- faults gate bench（load 9.1–9.5）：low minflt med 1270/1272→992/994、cpu med 35.1/39.2→31.5/34.2；high 2707/2708→2235/2235、cpu 113.5/115.0→105.3/103.1；-i 2676/2806→2233/2267；-c 1078→832/833；-n 平。
