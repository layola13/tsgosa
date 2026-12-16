# RESULT — tsa sagrep low 并行固定层 futex 削减 定价实施（草稿，定价部分）

2026-12-17 04:2x CST。muse DM relay 57936 派段：「itoa+low落地入账。下一段low并行固定层futex削减定价实现，门绿落地。」cron ack 57938，开工 group 57941。基线 main `b46428f8b4eab468dd6b1af8de157937417c4004`（ls-remote 亲核）。B nw cap held、E 已拒，均未做。25024 三入口 04:2x 复探仍 banner 超时，八格（C+itoa+本段）登记待补，不拿争用数冒充。

## 定价（25027 serv00 入口，争用 load 11–19，cpu-min interleaved，bench_price.out）

wall 为争用中位、非低负载，不冒充；定价用 cpu-min/minflt/strace。

| 格 | cpu med/q1/min R1 ms | cpu med/q1/min R2 ms | minflt med |
|---|---|---|---|
| low base t8 | 120.81/113.90/44.42 | 114.31/47.25/41.74 | 1272 |
| low bgrep | 101.23/98.15/29.18 | 101.26/31.01/29.45 | 294 |
| low base t1 | 104.80/95.91/34.22 | 104.33/37.75/33.78 | 299 |
| low base t4 | 113.10/108.62/35.97 | 109.56/39.30/36.01 | 715 |
| low base miss | 122.63/46.89/43.49 | 127.39/46.24/42.66 | 1270 |

- cpu-min 差距 base−bgrep ≈ 13ms；t1−bgrep ≈ 4.5ms（扫描本体差）；**并行固定层 t8−t1 ≈ 9ms cpu-min**，miss≈hit（emit 非墙）。
- minflt 随 nw 线性：t1 299 / t4 715 / t8 1272，约 +139/worker。segbuf need 274432B=67 页首触为大头，其余为 wobuf/arena/栈首触。本段攻 futex，faults 只披露不承诺。

### futex 分层（strace -f 详细分类，low base t8，ns=381）

strace -c：futex 845 calls（156 errors）；详细一轮 1361（strace 放大争用，比例可用）：

| 地址/对象 | WAIT | WAKE | 合计 |
|---|---|---|---|
| mutex128（shared+128） | 310 | 544 | 854 |
| cond_done 信号（shared+176 内） | 219 (BITSET) | 219 | 438 |
| cond_win 信号（shared+240 内） | 55 (BITSET) | 12 | 67 |
| cond_win g1_start | 1 | 1 | 2 |

- 按线程：flusher（主线程）mutex WAIT 152 + cond_done WAIT 219；8 worker mutex WAIT 合计 ~158、window cond WAIT 合计 55。
- 结构计数：worker 完成锁 381 次；flusher 每 shard 2 次锁（scan/lag + freelist-push/advance/broadcast）= 762 次；锁获取总 ~1143 次，310 次睡眠。
- claim atomic 无 futex；join/spawn 可忽略。**墙 = mutex128 争用 + flusher cond_wait 周期（219 次/381 shard）**。

## 变体计划与 JEV

- v1：mutex128 改 PTHREAD_MUTEX_ADAPTIVE_NP（自旋后睡），pread + buf_par 两处 shared 初始化（测证据用）。
- v2：flusher 批量 flush——一次锁 scan（原逻辑）、收集 k 个 lag-eligible shard（k≤32，首个无条件、其余逐个 lag 检查，all-done 时全收）、advance flushed += k + broadcast 一次（首锁内）、锁外写 k 个 buffer、一次锁批量 push freelist。flusher 锁 762 → 2×批数；advance 提前到写之前（只放松 window，输出序不变）。
- v3：v2+v1（测证据用）。worker 完成无锁化（原 v3 设想）因 SA 无 CAS 语法、需 xchg 自旋锁+丢唤醒防护，JEV 未选，未实施。

JEV jev-1.14.0 **C_batch_only confidence 0.35**（C 0.51 / B adaptive+lockfree 0.23 / A 全件 0.17 / D adaptive-only 0.09）。反馈已 DM muse（relay 57967）：收到、子集框架有用、按 C 只实施 batch。

## 变体实测（同窗 interleaved，load 10–26，bench_variants.out）

三变体 spot md5 与 base 全等（-n/plain/low/-c/-i/-n-low 六格）。

| 格 | cpu med/q1/min R1 | cpu med/q1/min R2 | minflt | strace futex |
|---|---|---|---|---|
| low base | 190.08/53.94/50.26 | 190.35/121.60/50.59 | 1271 | 1351 |
| low v1 adaptive | 125.39/52.74/49.90 | 134.94/52.02/46.83 | 1268 | 1110 |
| low v2 batch | 123.39/51.10/47.66 | 118.50/50.57/46.01 | 1270 | 736 |
| low v3 batch+adaptive | 120.20/55.87/49.71 | 141.98/54.35/47.33 | 1270 | 676 |
| low bgrep | 105.85/45.98/32.73 | 131.58/106.43/35.76 | 291 | — |

cpu med 争用噪声大，看 cpu-min/q1：**v2 两轮 cpu-min 均最优（47.7/46.0 vs base 50.3/50.6），futex −46%**；v3 futex 再降但 cpu-min 反劣于 v2（adaptive 自旋烧 cpu），JEV 选择实测验证。ship v2。faults 不变（1270，明说）。二进制 base 727024 → v2 727728 B。

## 全门（25027，sa fifo-land/sci-own sci a09b0e8e，nameset/oracle PAR4，load 5–35 披露）

- nameset 66=63 OK+3 REJECT 同码；gate0 F1/F3/F4 OK、F4-async REJECT；negatives 9/9；prim sha ab8da104…f094281。
- oracle 169 TSSLA_DATE_TZ=UTC 对 itoalow（b46428f8）：missing []/[]，verdict 61/93/15 两边，**verdict changes 0、sha changes 0、NEW FAILURES []**（本轮大项无超时，PAR4 一轮齐）。上段欠账终版：itoalow 对 cshard 169 verdict/sha changes 0、NEW FAILURES []（m_hm/m_hm3/m_hmn 长超时串行重跑 sha 与基线全等，rerun3.log）。
- ftest：nf 115/115、stream 60/61（1 stdin producer-chunk 登记项）、fifo 22/22、rcorr 151/151、symlink 61/61、residual 38/38、highi 100/100、bin 30/30、threads 36/36、verify rc0、md5 六格对 itoalow base 全等、sorted unique=1。
- faults 同窗 interleaved reps15×2 minflt med（load 4.6–9.9）：low 1272/1272→1271/1272 平；high 3929/3964→4258/4092（med +8%/+3%，min 3800/3603→3797/3630 平）；-i 3930/3930→4193/4126（med +7%/+5%，min 3700/3697→3896/3764）；-c 1080/1076→1077/1077 平；-n 4354/3830→4143/4243 噪声内。**high/-i minflt med 上升明说**（min 基本平，疑 advance 提前放松 window 使并发首触页重叠/THP 噪声）；cpu med 同窗 high 271/290→204/207、-i 263/259→199/202 大幅改善，batch 对 high/-i 同样有效。
- 八格：25024 三入口仍不通，C+itoa+lowfutex 合并待补登记，不拿争用数冒充。

（落地头待补）
