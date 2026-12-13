# HOTSPOTS sagrep -i + sci/-r (Sunny, 2026-12-13, muse DM 52201)
Base main d88c9aef + task-scir2 6198f132 (ls-remote 核).
25024 全入口 reset（3 入口试），25027 load~7 同窗 A/B 先行，
24 恢复后低负载终测。sa 自建中（sci-own ReleaseFast）。
-i: dense verify 逐字 loop + 2 fold()/字（plen10, 625k hits）；
C 探针 100MB 单线程：fold-loop 24.7ms / SWAR or32 u64
head+tail 13.5 / memcmp folded 13.6 / memmem folded 54.6。
SWAR or32 前提：pattern 无 0x40-0x5f/0x60-0x7f 非 alpha 字节
（每 buffer 查一次，icase 参数 bit8 传递）。
sci/-r: 每 >16K 文件 grep_buf_core 重跑 rare_pick
（plen x byte_score，每 score 至多 4 memchr）+ sample
memchr 计数至 129 候选扫全文件，同 pattern 反复；
exact find hintrare 每 find 重跑 rare_pick nosample。
state +40/+48 空槽可缓存 hint（pat ptr/plen/flags 键）。
JEV A_swar_verify_hintcache 0.95 (conf 0.93)。
