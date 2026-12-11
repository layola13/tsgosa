# Oracle id 核查：169 例 / 167 唯一 id（2026-12-11，muse DM 47060）

## 事实（实测）

- `remed-full.list` 169 行，167 唯一 id；重复 `m_ds`、`m_kruskal`。
  - `m_ds`：line 121 `pushfix`（rundir `oracle/pushfix`）+
    line 150 `f2driver`（rundir `oracle/gate0/f2/drivers`）
  - `m_kruskal`：line 122 `pushfix` + line 154 `f2driver`
    （rundir `oracle/gate0/f2/mkruskal`）
- 两对重复的 entry `.ts` 与 golden 字节相同（sha256 实测一致），
  是同一用例在两个 suite 里的副本，不是两个不同用例撞名。
- `(kind, id)` 169 唯一，`(rundir, id)` 169 唯一。

## 影响

- **run 侧无覆盖**：`run-item.sh` 写 `$rundir/results-<tag>/<id>.result`，
  rundir 不同，169 份结果都在。
- **compare 侧少计 + 盲区**：旧 `compare-oracle.py` 以 id 为 dict 键，
  后出现的 f2driver 行静默覆盖 pushfix 行。历轮 compare 报
  `items: 167`，verdict 计数少 2 个 OK（如 61/91/15 实为 61/93/15）；
  若 pushfix 副本将来与 f2driver 分叉并翻转，旧 compare 看不见。
  当前两副本 verdict/sha 完全相同，所以历轮「翻转 0」结论不被推翻，
  只是计数口径少 2。

## 修复（JEV key_by_kind_id，置信 1.0/1.0 两轮一致）

不改名单、不改名、不删行（保历史 tag 结果路径连续），改键：

- `compare-oracle.py`（本目录新增）：以 `kind/id` 为键，校验 result
  文件内 id/kind 与名单一致；missing / NEW FAILURES 退出 1，
  `--fail-on-flip` 时 verdict 翻转也退出 1。
  实测 ptrslot-fix vs rehearsal：`items: 169`，两边 verdict
  61 REJECT / 93 OK / 15 TRANSLATED，翻转 0，sha 变 104
  （旧口径 102，差的 2 是 pushfix 两副本），NEW FAILURES []，rc=0。
  合成翻转测试：pushfix/m_ds OK→SILENT 被抓住，rc=1。
- `check-oracle-ids.py`（更新）：真碰撞（kind/id 或 rundir/id 重复）
  才 FAIL；跨 kind 重用 id 只 WARN 并列明两行；`--strict-id` 可收紧。
- `land.sh`（更新）：一条命令流水线，见脚本头。相对旧版：
  preflight 全 loud（拒 main、分支不符、translator/名单/nameset 缺失
  即 abort）；driver 内联参数化（旧版调用写死路径的 driver-repr.sh）；
  oracle compare 用 kind/id 且翻转 abort；证据提交只 add
  `tssla/tests/` 且无变化不提交（幂等）；askpass 临时文件建在段目录
  并 trap 清理 + 复位干净远程。`LAND_DRY_RUN=1` 只做 preflight +
  id check + 打印计划。
  实测：dry-run rc=0；branch=main 拒 rc=1；分支不符 rc=1。
  全量 land 未重跑（rehearsal 轮已全量验证同一棵树，盒负载高）；
  land.sh 的各阶段与 driver-rehearsal.sh 同构。

## 口径提醒

以后 oracle 计数以 169 为准：当前基线 verdict 61/93/15。
旧 RESULT 里的 61/91/15 是 167 口径，结论等价、数字少 2 OK。
