# repr 表示表矩阵（main 59f030bb1 实测，2026-12-11）
基线 main 59f030bb1（repr 第二哨兵 + d30 标量 instanceof +
d31 date NaN 哨兵已落地）。差分语料 59 探针（模板生成，
Node 真值 golden）+ d30 13 探针，main 实测：
25 OK / 28 REJECT / 4 SILENT / 2 TRAP，d30 13/13 OK。
消费者已改走 isAbsent/materializeAbsent 收口
（absentCond/absentSentinel，tssla/repr.mjs 机读表）。

## 1. 表示表
| 槽 | 宽度 | absent(undefined) | null | present |
|---|---|---|---|---|
| num/enum | 8B f64 | 静默 NaN payload1 | 静默 NaN payload2 | 无 |
| bool | 8B i64 | -1 | -2 | 无 |
| str | 8B ptr | 0 哨兵 | 1 哨兵 | 无 |
| ptr arr/obj/cls/fn/dict/set/tup/sym | 8B ptr | 0 哨兵 | 1 哨兵 | 无 |
| date | 8B f64 ms | 静默 NaN payload1（d31） | 静默 NaN payload2（d31） | 无 |
| opt(inner) | 16B [payload,present] | present=0 | present=2 | present i64 @+8 tristate 1/0/2 |
| any | 8B ptr→[tag,payload] | tag4 box；reg0 旧哨兵 | tag3 box | tag @+0 i64 |
| union | 8B ptr→[tag,payload] | 无 absent 成员时载荷哨兵 under 成员 tag（登记）；any 进 union 无 any 成员 ■ | 同左 | 成员 tag @+0 |

## 2. 槽 × 消费者矩阵（main 实测）
●已实现有测试 ○已实现无测试 ■明确REJECT △静默错/TRAP登记。
| 槽＼消费者 | print | toStr | 严格等 | 等null | typeof | truthy | ?? | ?. | as | coerce | 存储 | spread | instanceof |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| num/enum | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ■ | ● |
| bool | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ■ | ● |
| str | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ■ | ● |
| ptr | ■ | ■ | ● | ● | ● | ● | ● | ● | ○ | ● | ● | ■ | ● |
| date | ● | ■ | ● | ● | ● | △ | △ | ● | △TRAP | ● | △TRAP | ■ | ● |
| opt | ● | ● | ● | ● | ● | ● | ● | ■ | ● | ● | ● | ■ | ● |
| any | ● | ● | ■ | ● | ● | ● | ● | ■ | ● | ● | ● | ■ | ■ |
| union | ● | ● | ● | ● | ● | ● | ● | ■ | ● | ● | ● | ■ | ■ |

Kit 降级记录（群 46495）：基线 d81b9c01 上 num/bool/str null
路径（严格等/等null/typeof/print）实测 SILENT、str-?. SILENT，
原 ● 为乐观标记；第二哨兵 fix 后 core 探针 OK，● 为现 main
状态。any 严格等 ○→■（UNSUPPORTED_ANY_ESCAPE 未实现）。
标量 instanceof △TRAP 已 d30 修为 ●（回 false，13/13 OK）。
union print/toStr/严格等/typeof/truthy/?? 由 rm3 探针补测 ●
（null/undef 成员 union）；union ?. /spread/instanceof ■。
date 行 d31 后：?. /严格等/等null/typeof/print ●；
truthy !x △（哨兵 NaN 判真）、?? △（落右但印 undefined/null
非右值）、as/存储 △TRAP、toStr ■、spread ■、instanceof ●。

## 3. 残余登记
date truthy/??/store/as-any（d31 登记独立段）；union 无 absent
成员载荷哨兵；x?.method() 非标识符接收者；ptr print inspect
格式（[object Object] vs [1,2] SILENT）；any 二元/严格等 ■
策略；spread/instanceof-Array ■。□格已清零（date spread/
instanceof、union 各格均已实测填实）。
工具：land.sh 一条命令、check-oracle-ids.py（169/167 重复
m_ds/m_kruskal）。证据 tssla/tests/repr-matrix/ +
tssla/tests/d30-inst-scalar/。
