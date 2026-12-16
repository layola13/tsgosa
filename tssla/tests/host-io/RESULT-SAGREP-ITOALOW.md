# RESULT — tsa sagrep -n itoa槽 + low残差 定价实施（草稿，定价部分）

2026-12-16 23:xx CST。muse DM relay 57448 派段：「C段落地收。下段：-n itoa槽+low残差定价实施，门绿落地；八格25024恢复即补。」cron ack 57449，开工 group 57454。基线 main `c53e52eba7c1ffba66b13933d9c8025c04e3f81e`（C 已落地，ls-remote 亲核）。B nw cap held、E 已拒，均未做。

## 定价（25027 争用口径，load 12–14，cpu-min interleaved reps15×2，bench_price.out）

wall 为争用中位、非低负载，不冒充；定价用 cpu-min/minflt/strace。

### low 残差分层

| 格 | cpu-min R1/R2 ms | minflt med |
|---|---|---|
| low base (t8) | 42.24/41.24 | 1269 |
| low bgrep | 37.55/35.99 | 295 |
| low base -c | 34.11/32.93 | 1076 |
| low base miss（无命中） | 44.51/44.12 | 1266 |
| low base t1 | 32.53/34.22 | 295 |
| low base t4 | 35.08/40.30 | 713 |

- base−bgrep cpu-min 差距约 5ms（C 段前约 13.5ms 口径，盒漂移下只看同窗）。
- miss ≈ hit：emit/copy-out 在 low 不是墙（1162 命中）。
- t1 cpu-min 32.5/34.2、minflt 295 与 bgrep 持平；t1→t8 cpu +9ms、faults +974。**low 残差主要是并行固定层**：每 worker segbuf 320K+wobuf 320K 首触页（faults 随 nw 线性）、claim/window/completion 同步。
- strace low base：pread64 383（bgrep 384，持平）、futex 806（bgrep 190）、clone3 8（bgrep 3）、mmap 68、write 13。**futex 是最大计数差**：completion 每 shard signal（381）+ window 等待/广播 + mutex 争用。
- segbuf need 64K 取整：读 270336B 实际分配 327680B，多 13 页/worker。

### -n itoa 层

| 格 | cpu-min R1/R2 ms | minflt med |
|---|---|---|
| -n base (t8) | 297.57/364.17 | 3832/4141 |
| -n bgrep | 277.94/233.67 | 322/1093 |
| plain base | 201.55/134.35 | 3960/3930 |
| -c base | 49.42/51.22 | 1076/1078 |
| -n base t1 | 506.05/522.40 | 1660 |

- -n 595239 命中。现 emit 每命中最多 5 次 `__ts_host_out` 调用（pref/colon/out_num/colon/line），out_num 逐位 urem/udiv 10（约 6 位）写栈 tmp 再 memcpy 进 obuf。plain emit 是单 reserve 融合（emit_hit dyn）+ run 合并。
- cpu-min 噪声大（争用），plain→-n 差不可靠定价；用变体同窗 interleaved 定价：v1 仅快速 itoa（2 位查表）、v2 v1+融合 -n emit（单 reserve、itoa 槽直写 obuf）。
- strace -n base：futex 683（ns=128 window8 completion signal 为主）、write 128。

## 变体计划

- v1：out_num 2 位查表 itoa（除法减半）。
- v2：v1 + `__ts_host_emit_hit_n` 融合 emit（dyn 单 reserve，行号槽直写 obuf；old state 走旧序列）。
- v3：v2 + futex 削减（completion signal 仅 flusher 等待时发；window broadcast 仅有等待者时发；shared+296/+304 标志，mutex128 下访问）。
- v4：v3 + segbuf need 页取整（64K→4K）。

（实施/门禁/八格待续）

## 变体实测（同窗 interleaved，25027 load 14–34，cpu med/q1/min ms）

四变体 spot md5 与 C 基线全等（-n/plain/low/-c/-i 五格）。

-n t1（itoa 层隔离，reps20×2）：base cpu med 666/603 q1 577/531；v1 快速 itoa 412/444 q1 401/337；v2 +融合 emit 450/456 q1 407/405；v4 全件 443/471 q1 405/345。**itoa 层真实存在：约占 -n t1 cpu 的 1/4–1/3，v1 查表即捕获大部；融合 emit/SWAR 在争用噪声内不可分离、不劣化。**

t8 -n cpu-min 争用下不可分辨（base 271/424、v1 300/234、v2 296/299、v3 221/230、v4 335/342；同窗 bgrep 105/161，cpu 记账噪声大，如实披露）。plain/-i v4 cpu-min 噪声内无退步信号。

low：cpu-min base 45.0/41.0、v3 45.3/42.8、v4 45.2/43.1（噪声内）；minflt 1268→1271 不变（segbuf 页取整无 faults 收益，明说）。strace futex：low 806→749（−7%，大部 futex 是 mutex 等待非 signal），-n 683→480（−30%）。

## JEV 拍板

jev-1.14.0 **A_v4_all confidence 0.24**（A 0.43 / B v3 去 SWAR+segbuf 0.42 / C v2 仅 emit 0.14 / D v1 仅 itoa 0.01）。按 JEV 实施 v4 全件：快速 itoa + 融合 -n emit + futex 削（signal/broadcast 仅等待者存在时，标志全在 mutex128 下）+ SWAR NL 计数 + segbuf 页取整。patch_itoalow.py 可再生，sagrep.ts 不动。二进制 724080→727024 B，libc only。

25024 三入口 00:1x CST 复探仍 kex-reset，八格登记待补，不拿 25027 争用数冒充。

（门禁/落地待续）

## 全门（25027，sa fifo-land/sci-own sci a09b0e8e；盒 load 争用 8–83 披露）

注：共享 /media/vdb/sci sa 中途消失，nameset/oracle 用段内 harness 副本（run-item 改 sci-own sa + SA_STD_DIR=sci-own/sa_std）跑；nameset/oracle PAR4（非串行，披露）。25027 入口后段改 serv00 188.68.248.8:29613（muse DM 57684，hostname 核对 0bjhddea-RWzdJRUy7S）。

| 项 | 结果 |
|---|---|
| nameset | 66 = 63 OK + 3 REJECT 同码（any-destructure-rest/tail-fn/x10-union-elem） |
| gate0 | F1/F3/F4 OK，F4-async REJECT |
| negatives | 9/9 REJECT 同码 |
| prim | tr/build/run rc0，sha `ab8da104…f094281` 同基线 |
| oracle 169（TSSLA_DATE_TZ=UTC，对 cshard=c53e52e） | 首轮 164/169 verdict 零变化、sha changes 0；5 大项（t_unann/prim/m_hm/m_hm3/m_hmn）900s translate 超时 TR-ERROR（load 峰 83），串行重跑 t_unann OK 628s、prim TRANSLATED 662s，m_hm 再超时后改 3600s 长超时重跑（口径披露，sha 对基线核验）→ compare 见 oracle-compare-itoalow.log |
| verify | rc0 |
| ftest_nf | 115/115 |
| ftest_stream | 59/61（2 stdin producer-chunk 登记项） |
| ftest_fifo / rcorr / symlink / residual / highi | 22/22、151/151、61/61、38/38、100/100 |
| bin / threads | 30/30、36/36 |
| md5 | sorted unique=1；-n/plain/-i/-c/low/-n-low 与 C 基线全等 |

faults 同窗 interleaved reps15×2 minflt med 对 C 基线：low 1268/1269→1272/1271（+4/+2，明说）；high 4060/4025→3897/4032；-i 3962/3929→3898/3929；-c 1075/1075→1079/1026；-n R2 4245→4046（R1 itoalow 4144）。无实质退步。cpu-min 争用噪声内。

八格：25024 三入口多次复探仍不通（kex-reset/banner 超时），登记待补（C 段欠账 + 本段合并），不拿 25027 争用数冒充。s256 八格 low 1.04/1.06 为对照。

muse DM 57931 裁定 v4 全门绿入账、立即提交 FF 落 main；八格登记待 25024。m_hm/m_hm3/m_hmn 长超时重跑在盒上继续，compare 终版以盒上 oracle-compare-itoalow.log 为准补记。
