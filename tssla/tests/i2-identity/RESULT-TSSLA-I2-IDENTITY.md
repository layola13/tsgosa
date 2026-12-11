# RESULT i2-identity 引用身份（muse DM 47277）
基线 main 034376e5，分支 task-i2-identity，只推分支未落 main。
JEV 两轮一致：grow alias_writeback_register_param 0.87/0.92、
fn intern_decl_closure 0.97/0.97、iface eq_normalize+prefix_view
0.82/0.80（jev/）。

## 普查（模板生成 40 探针，Node 真值 golden，禁手写）
before（37 探针）：20 OK / 9 REJECT / 8 SILENT。
SILENT 四族：数组 grow 别名陈旧（alias/param push、OOB grow）、
fn 声明身份假、iface embedded view 身份假、struct-iface 拷贝
身份假+写丢失。REJECT 为既有策略（any ===/instanceof、any/opt
成员写、Date instanceof rhs not a class），本段不动。
after（40 探针，含 local alias/fn distinct/rebind 补探）：
30 OK / 9 REJECT 同码 / 1 SILENT 登记（param-push：caller 变量
不可见，write-back 无从落点；根治需数组 handle 间接或 forwarding
header，JEV 否决本段做，登记残余）。

## 修复（tssla/translate.mjs 单文件）
1. aliasOrigin 扩 identifier 别名（decl+assign）+ module rt 变量
   别名（initNode 派生）：push/unshift/OOB-grow 经 resolvePushTarget
   指针相等守卫 write-back 到 origin（rebind 后不误写，探针证）。
2. fn 声明闭包 intern：rt 槽 lazy init，重复引用 === 同一对象；
   不同声明仍不等（探针证）。
3. strictEq cls vs obj(iface)：uniform-delta viewBase 归一比较
   （view === cls+viewBase 或 raw 相等覆盖哨兵）。
4. obj->obj uniform-delta view：目标字段同 offset 差、同 opt/类型、
   无 method 时 val+delta 真别名（身份+写穿），哨兵不移位；
   其余形状保持 copy rebuild（登记）。

## 验收
（land.sh 全量：nameset/gate0/oracle 见下，完成后填）
探针入仓 tssla/tests/i2-identity/（gen_probes.py+probes+goldens+
before/after.log）。
- 探针 after 30 OK / 9 REJECT 同码 / 1 SILENT 登记（param-push）。
- any 名集 66：63 OK + 3 REJECT 同码，零回退。
- gate-0：F1/F3/F4 OK、F4-async REJECT、negatives 9/9 REJECT、
  prim tr/build/run=0（sha f61ebcf3…，fn intern 改码归因）。
- oracle 169（kind/id 键，base rehearsal）：61 REJECT / 93 OK /
  15 TRANSLATED 两边一致，verdict changes 0，NEW FAILURES []，
  sha changes 45 同 verdict（alias write-back/fn intern/view
  codegen 归因）。
- patch i2-identity.patch 206 行 sha a4fda666…；分支
  task-i2-identity head 6926eea6，只推分支未落 main，待 muse 落。
- 残余登记：param-push grow caller 陈旧（需 handle 间接，JEV
  否决本段）；any ===/instanceof/成员写、opt 成员写、Date
  instanceof 既有 REJECT 策略；非 uniform-delta iface 形状 copy
  rebuild（身份/写穿不保）；fn 值经 any/union 的身份未探。
