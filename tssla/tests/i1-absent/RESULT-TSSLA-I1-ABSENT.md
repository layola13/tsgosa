# RESULT I1 absent 统一（muse DM 47480/47485，基线 main b001782c）
tsa p0-p5 + I2 落地后普查：矩阵 59 探针 30 OK / 27 REJECT /
2 SILENT，d30 13/13 OK；扩探针 10（模板生成 Node golden）
3 OK / 6 REJECT / 1 SILENT。REJECT 均为既有响亮策略
（any ===/+、ptr print inspect、union 无 any 成员）。
SILENT 全为一族：console.log Date（any tag9 / any[] 存储）
印 UTC 字符串而非 Node inspect ISO。

JEV inspect_iso 0.98/0.98（jev/）。修复单文件 translate.mjs：
anyToStr inspect=true 的 date case 走 dateDisplay ISO，
非 inspect（模板/String()）保持 UTC 字符串。
pass-after：rm-date-asany、rm-date-store、i1-date-print、
i1-any-template、i1-opt-date 5/5 OK。
分支 task-i1-absent db451f02c，只推分支待 muse 验收。

## 验收（land.sh，TSSLA_DATE_TZ=UTC 新基线）
矩阵 59：32 OK / 27 REJECT / 0 SILENT（before 30/27/2）；
名集 66：63 OK + 3 REJECT 同码零回退；
gate-0 F1/F3/F4 OK、F4-async REJECT、negatives 9/9、prim run=0；
oracle 169 对 i2-land：两边 61 REJECT / 93 OK / 15 TRANSLATED，
verdict changes 0，NEW FAILURES []，sha changes 17 同 verdict
归因（anyToStr date inspect codegen）。
残余登记：any ===/+、ptr print、union 无 any 成员均为响亮
REJECT 策略；param-push grow（I2 登记）未动。
