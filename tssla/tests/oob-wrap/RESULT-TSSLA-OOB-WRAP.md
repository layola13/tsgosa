# RESULT-TSSLA-OOB-WRAP — typed-oob 回绕反例普查+修复（muse DM 48106 指派）

**结论：回绕反例成立且已修。** 28 探针（模板生成、Node 真值 golden）：before **8 OK / 6 REJECT / 14 CRASH** → after **19 OK / 6 REJECT 同码 / 2 CRASH（panic 77057 响亮） / 1 SILENT 登记**。名集 66 = 63 OK + 3 REJECT 同码零回退；gate-0 F1/F3/F4 OK、F4-async REJECT、negatives 9/9、prim tr/build/run=0；oracle 169（TSSLA_DATE_TZ=UTC，kind/id 键，对 i1-land 基线）两边 61 REJECT / 93 OK / 15 TRANSLATED，verdict changes 0，NEW FAILURES []，sha changes 108 同 verdict（索引读/写守卫发射形状）。分支 `task-oob-wrap`，修复提交 `30e2933022`，main 未动（`69cd8f0d9e`），待 muse 验收。

## §1 普查（before，main 69cd8f0d9e，运行 ulimit -v 3GB 护盒）

- 读侧大索引（2^31、2^32±、2^53±、2^62、1e19、±Infinity）num/str/any/opt/tuple 全 OK 缺席；-0 读/写 OK。
- **写侧 14 CRASH**：索引 ≥2^32（2^32、1e12、2^62、2^53−1）、1e19、Infinity 的 num/str/any/opt 写、复合赋值、计算索引、具名读回，全部段错误；有效稀疏索引 2^31−1、4294967294（JS length 2147483648/4294967295）亦 CRASH；16777216 稀疏 OK（128MB 密分配）。
- length setter 6 探针全 REJECT `UNSUPPORTED_ARR_MEMBER_WRITE length`（响亮，既有策略，登记）。

## §2 根因

1. `arrIndexWrite` valid 只有整数往返 + ii≥0，无上界。JS 索引 ≥2^32 是具名属性（length 不变），翻译器却密 grow：`__ts_arr_grow` cap 翻倍，`nc=cap*2`、`esz=nc*stride`、`tot=esz+16` 全 u64 回绕，洞填充循环跑到 idx → 段错误/OOM。Hark 5「大正数+宽度回绕」反例即此。
2. 1e19/Infinity 亦 CRASH：fptosi 超 i64 范围是 UB，往返整数检查不可靠地丢弃它们。
3. 有效稀疏大索引密 grow 需 16GB+，JS 是稀疏表示。

## §3 修法（JEV 两轮一致，存 jev/）

1. **f64 范围守卫丢弃**（f64_range_drop 0.88/0.90）：写 valid 改为 0≤idx<4294967295（JS 最大 length）且整数，f64 先判、钳 0 后 fptosi；超界与负/分数/NaN 同丢弃（具名属性不可见，读回 SILENT 登记，与既有策略一致）。
2. **读侧同守**（f64_range_guard 0.92/0.90）：0≤idx<2^63 钳制后 fptosi，inRange 并入界检合取，不再依赖 UB 往返。
3. **密分配上限 panic**（dense_cap_panic 0.98/0.96）：需 grow 且 idx≥256MB/stride 元素时 panic(77057) 响亮（子集上限）；`__ts_arr_grow` esz>512MB 同 panic，堵 cap 翻倍回绕（push 等调用方同受益）。界内写已大数组不受限。

改动一文件 `tssla/translate.mjs` +82/−6（23905→23981 行），patch 134 行 sha `b381fb3e…` 双边一致。

## §4 验收

- 探针 after 19/6/2/1：具名写/复合/计算索引全 OK（length 不变、push 正常）；稀疏 2^31−1、4294967294 改 panic 77057 rc129 响亮（`PANIC: code=77057`），不再段错误/回绕腐蚀；具名读回 SILENT（undefined vs 99，登记）。
- any 名集 66、gate-0/negatives/prim、oracle 169 见结论（land.sh 全量，tag oobwrap，base i1-land）。
- 证据入仓 `tssla/tests/oob-wrap/`（探针/golden/gen/JEV/RESULT/patch）；盒 `/media/vdb/sunny/oob-wrap/`，缓存轮后剥离。

## §5 登记

- 具名属性读回不可见（负/分数/≥2^32 写同策略）；length setter 不支持 REJECT；稀疏超 256MB 密上限 panic（真稀疏表示待 muse 裁）；push 密 grow 超 512MB 同 panic。
