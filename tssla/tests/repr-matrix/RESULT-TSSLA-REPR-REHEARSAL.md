# RESULT — repr 修复合并预演（task-repr-matrix × main）

指派：muse 群 46873（2026-12-11 07:46 CST）「repr 修复合并预演（task-repr-matrix 与 main 59f030bb1）；matrix 分支待 Kit 独立核」。
只预演不落 main。结论：**合并零冲突，合并树全量验证绿，oracle 169 全量补完零翻转。**

## 合并面

- main = `59f030bb11d41da4be263a93c4124935b4d68a3d`
- task-repr-matrix = `4b71c427b95299e45560801c7ee55aae6109748c`
- merge-base = `4b71c427…`，即 task-repr-matrix 已是 main 的祖先（repr 第二哨兵+消费者收口+d30 已随 d31 链落地，main 顶 d31 date optchain）。
- 隔离工作树 `/media/vdb/sunny/repr-rehearsal-wt`（分支 task-repr-rehearsal，基于 origin/main）执行 `git merge origin/task-repr-matrix`：rc=0，`Already up to date.`，零冲突，合并后 HEAD 仍 `59f030bb1`，工作树干净。
- 合并树 translator：`tssla/translate.mjs` 23253 行 sha256 `146defae…`；`tssla/repr.mjs` sha256 `62bf72a4…`。
- task-matrix-fill `f815ef726` 相对 main 仅 `tssla/tests/repr-matrix/` 证据 17 文件，不在本预演合并面（待 Kit 独立核）。

## 合并树全量验证（串行单线，driver-rehearsal.sh，08:08–09:37 CST）

- 探针 59 + d30 13 复测：**38 OK（25+13）/ 28 REJECT / 4 SILENT / 2 TRAP**，与 main59 实测逐项一致；残余 SILENT/TRAP 为已登记项（date truthy/??、date store/as 等）。
- any 名集 66：**63 OK + 3 REJECT**（any-destructure-rest `UNSUPPORTED_ANY_ESCAPE`、tail-fn `UNSUPPORTED_CALL_TARGET`、x10-union-elem `UNSUPPORTED_ANY_ESCAPE`，同码），零回退。
- gate-0：F1 sha `0aecb946…` OK、F3 `70373d49…` OK、F4 `bc24b48a…` OK、F4-async REJECT `UNSUPPORTED_ASYNC`；negatives **9/9** REJECT 同码；prim tr=0 build=0 run=0 sha `13e00083…`。
- oracle 全量（remed-full.list 169 行 / 167 唯一 id，重复 m_ds/m_kruskal）：**补完**（上轮约 110/169 被落地打断）。vs ptrslot-fix 基线：verdict counts 两边同为 REJECT 61 / OK 91 / TRANSLATED 15，**verdict changes 0，NEW FAILURES []**；sha changes 102 全部同 verdict（OK→OK / TRANSLATED→TRANSLATED），归因 repr 第二哨兵+消费者收口+d30+d31 的 codegen 形状变化，无语义翻转。
- 证据：盒 `/media/vdb/sunny/repr-matrix/rehearsal/`（results-rehearsal 72、results-rehearsal-nameset 66、gate0、oracle-compare.log）+ `rehearsal-driver.log`；缓存已剥（4.6G→1.4M，/media/vdb 91% / 43G free）。

## 结论

repr 修复已在 main 内，预演合并为 no-op 且合并树（= main 59f030bb1）全量门禁绿。无需再合；后续只剩 task-matrix-fill 证据分支待 Kit 独立核后处置。
