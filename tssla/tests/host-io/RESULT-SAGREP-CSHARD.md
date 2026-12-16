# RESULT — tsa sagrep C per-shard 固定层削减（v4 四件全做）

2026-12-16 23:xx CST。muse DM relay 56775 派段；low 路线序 A s256 → C（relay 55986/56089/56199），B held、E 已拒，均未做。

## 基线与堆叠

- 开工核：tsgosa main `3fc70e90f8ee9d3b89dd4dc14170810db5c1b2b8`，task-s256 `e76ed836f185194664dd8f64a2b85fd5f2d0cc9b`。
- C 叠 task-s256 做。完工时亲核 main 已 = `e76ed836`（s256 已落地），故 task-cshard 实际叠现 main，无 rebase 影响。
- 提交 task-cshard（叠 e76ed836）+ sala sagrep-tsa-sunny 同步；不 FF main，等 muse 裁定。
- translate.mjs 1,111,295 B sha256 `51e2f9fda3f5d64a090545db7834ac689d5fa82c86ab609df71d17eb7229c2f7`（本地/盒上一致）；sagrep.ts 未动 sha256 `6e6cc4f0…`；二进制 724,080 B libc-only。patch_cshard.py 可由 s256 translate 再生。

## 定价（256K 现状重测，未照抄 128K）

s256 plain 381 shards/100MB、nw≤8、lag-1 window 24。strace（strace_variants.out）：

| | pread64 | futex | clone3 |
|---|---|---|---|
| s256 low | 1143（381×3） | 874 | 8 |
| s256 high | 1143 | 1051 | 8 |
| v1 low/high | 383/383 | 243/3671 | 8 |
| v2 low/high | 383/383 | 198/2684 | 8 |
| v3 low/high | 383/383 | 167/3295 | 8 |

bgrep 定价参照 pread64 384 / futex 186 / clone3 4。变体 bench（25027 争用口径，bench_variants.out；wall 为争用中位、非低负载）：low cpu-min s256 45.78/45.96 → v2 43.93/42.98 → v3 44.19/45.63；low wall med s256 118.61/117.57 → v3 109.95/103.02。signal 是争用下 wall 大项；align 消 760 次 pread；freelist 主攻 high faults（见下）。

JEV（jev-1.14.0 via jev-latest，jev_request/answer.json）：选 A_v4_all_four，confidence 0.67，概率 A 0.75 / B v3 无 freelist 0.22 / C v2 无 atomic 0.02 / D v1 仅 align 0.01。反馈：收到，子集选择框架有用，已按 v4 实施，最终落地仍 muse 裁定。

## 实施四件

1. **align-in-buffer**：worker 一次读 `[nominal_start, nominal_end+8192)`，buffer 内 memchr 定行对齐起止；giant-line 回退旧 `__ts_host_pread_align`。segbuf need 向上取整 64K 防 grow 抖动。ftest 抓到 giant-line bug：fallback align end 超已读字节时 flen 被 clamp、5MB giant 命中行丢失；已修 extension read（end>avail 且 start<avail 时扩容补读，start≥avail 时空段保 rstate）。
2. **two-cond signal**：completion signal `cond_done`（shared+176，仅 flusher/drain 等），window 等待者移 `cond_win`（shared+240），flush advance / stall window-raise / binpath broadcast cond_win；shared alloc 256→320。消 broadcast 惊群。
3. **atomic claim**：`atomic_load` 查 window + `atomic_rmw_add shared+120 acq_rel`，mutex 仅 cond wait。披露：window overshoot ≤ nw−1；超 ns 的 claim 以 atomic_rmw_sub 回滚。动态 window（giant-line stall 修复）保留。
4. **obuf freelist**：shared+288 链表头；flusher 在已持 mutex3 下 push 释放的 copy-out buffer，worker 在已持 completion mutex2 下 pop 到本地槽，无新增锁；cap 存 buf+8、next 存 buf+0，最小分配 16；join 时 normal/bin 两路 drain。`-c` 旧尾路径不 push，pop 见空表。

## 门禁（25027，sa fifo-land/sci-own sci a09b0e8e）

| 项 | 结果 |
|---|---|
| nameset | 66 = 63 OK + 3 REJECT 同码（any-destructure-rest UNSUPPORTED_ANY_ESCAPE / tail-fn UNSUPPORTED_CALL_TARGET / x10-union-elem UNSUPPORTED_ANY_ESCAPE） |
| gate0 | F1/F3/F4 OK，F4-async REJECT |
| negatives | 9/9 REJECT 同码 |
| prim | tr/build/run rc0，sha `ab8da104…f094281` |
| oracle 169（TSSLA_DATE_TZ=UTC，对 s256） | missing []/[]，verdict 两侧均 61 REJECT/93 OK/15 TRANSLATED，verdict changes 0，sha changes 0，NEW FAILURES []（oracle-compare-cshard.log） |
| verify.py check | rc0 |
| ftest_nf / fifo / rcorr / symlink / residual / highi | 115/115、22/22、151/151、61/61、38/38、100/100 |
| ftest_stream | 59/61，两 fail 均为 stdin 大/小 binary pipe（585/878、5851/5949 行），登记的 stdin producer-chunk 依赖类，C 未碰 stdin 路径；不冒充 60/61 |
| bin / threads | repeats 30/30，threads 1/2/8 plain+`-i` 36/36 |
| md5 | sorted unique=1 `25ebb5b8…`×3；`-n` `4ae06f89…`×3；plain/`-i`/`-c`/low 与 s256 base 逐一相同 |

注：首轮 ftest.log symlink 段因 sagrep-base 未就位 FileNotFoundError；补齐后单独重跑 61/61 exact vs GNU（symlink-rerun.log，盒上），ftest.log 尾部已追加说明。oracle 串行在盒争用下跑约 2 小时（load 峰 22），进程全程存活，非死锁；SSH proxy 入口中途 reset，改 VPS3 直连（46.8.78.81:25027）续核，hostname `0bjhddea-RWzdJRUy7S` 一致。

## faults（25027 同窗 interleaved reps15×2 对 s256，bench_faults.out）

minflt median s256 → cshard（load R1 15.04/12.46/9.54，R2 8.07/10.99/9.20）：

| 格 | R1 | R2 |
|---|---|---|
| low | 1452 → 1268（−13%） | 1451 → 1269（−13%） |
| high | 7152 → 3861（−46%） | 6626 → 4058（−39%） |
| `-i` | 6751 → 3927（−42%） | 6473 → 4027（−38%） |
| `-c` | 1211 → 1076（−11%） | 1160 → 1075（−7%） |
| `-n` | 4040 → 3934 | 4039 → 3831（路径未碰，基本持平） |

faults 不退步承诺兑现；high faults ~3.9k 已低于 s256 前 base ~4.1k，s256 的 high faults 代价被 C 反超。low cpu-min 52.49/50.45 → 44.67/44.09 ms（同 bench）。

## 八格：待窗（明说）

25024 三入口（46.8.78.81 / 31.59.138.83 / 31.58.87.230 :25024）2026-12-16 23:xx CST 全 kex-reset，低负载八格同窗对 bgrep 未出，不拿 25027 争用数字冒充。对照 s256 八格（median sa/bgrep R1/R2）：low 1.04/1.06（唯一稳定输格）、high 0.80/0.84、`-i` 0.61/0.61、`-c` 0.85/0.86、sci-r 1.03/0.98、5000-r 0.83/0.83、`-l` 0.85/0.97、--files 0.66/0.70。25024 恢复即补八格（.sa chunk 传输 sha 核验，同 s256 法），ETA 取决于 25024 入口恢复，无可承诺时刻。

## 盘面与清理

/media/vdb 完工时 97%/15G free。段 corpus/cache 同轮清（low.txt 100MB、corpus、ftest 树、.sa_cache、home），源码/证据/二进制保留；已完成段 tsgosa 克隆不删（裁定 54955）。
