# 工程 Agent 如何记住错误

打开「工程 Agent → 经验与复验」，点击任一类别查看任务、问题和规则摘要及事件时间。同一问题重复发生会累加次数。待验数按任务和问题指纹合并。只有同一任务的对应检查通过才会追加复验记录。重新出现的问题会再次进入待验。未知故障需要先复现和归类，不能靠生成一份新工程消除。

工作站、命令行与模型桥接共用本机工作目录。核心检查始终执行。相关历史会调整复核顺序，在模型请求中加入经审核的检查建议。板级工程有铜层、网表、引脚、布线或制造文件故障史时，打包前额外在内存副本上做负例试验。漏检会中断打包。

错误日志只追加到 `runs/agent/incidents.jsonl`。工作台读取最近 4 MiB，每类展开显示最近 50 条事件。原始日志仍在本机，指纹不能还原图纸。调查时还需保留原始输入和工程版本。不要向模型拼接未经审核的报错或脚本。取消、用户主动改要求和按预期拦截不算开发缺陷。

## 从问题到复验

| 曾发现的问题 | 通用处理 | 复验依据 |
| --- | --- | --- |
| 板载测点和批量、RC 通道数混淆 | 将板载数量、支路数量和首批采购量分别核对 | 保留原模型答卷，在同一输入上重新解析，再对照板上实际通道数 |
| 霍尔回零被标成开合检测 | 按传感器用途命名，区分回零、测速和开合 | 旋转架原生分区及三种用途回归；按键急停只表示逻辑请求，停机保护未验证 |
| 22 mΩ 被解析成 22 kΩ | 单位前缀区分大小写，核对原文与模型提取值，超出支持范围停止 | 拒绝 22 mΩ、错误提取和不一致的分压支路，保留 22 kΩ 与 0.22 MΩ 对照 |
| 低速总线使用过宽的上升时间限值 | 根据器件和工作模式选取限制，对实际布线和附加电容重新计算 | SHT3x-DIS 按 [器件手册 3.2 节](https://admin.sensirion.com/media/documents/213E6A3B/63A5A569/Datasheet_SHT3x_DIS.pdf#page=8) 与 [TI 表 1](https://www.ti.com/lit/an/slva689/slva689.pdf#page=3) 核对，保留负载扫描中的超限结果 |
| 只看层数或总走线段数漏掉内层错误 | 逐层回读实际导线、地铜、光绘及孔位 | 改坏副本中的层、线、孔或网络，任何漏检都停止对应交付 |
| 旧工程预览校验失败时没有记录 | 拒绝损坏的工程包，保留对话，记录恢复操作的指纹 | 缺少新项目索引不报错，损坏索引或校验不符记待验，恢复正确版本再读才关闭 |

## 本轮记录与边界

随机种子为 `1713466983`。十题使用 GPT-6.3 Astra 的原始答卷，按 v1.1.1 规则复核。另有[三个模型的历史答卷](agent-validation.md)用于协议回归。模型回放不消耗新调用额度。各次生成和验证使用的规则摘要可在复核包的 `recheck.json` 中核实。

- E1 至 E3、P1 至 P4 共七块板通过原生电气与 PCB 设计规则检查，飞线为零。仿真为等效计算。三块温湿度板在附加 25 pF 时两块超限，附加 50 pF 时均超限。保留 12 条 USB-C 槽孔离线警告，交板前需复核。
- X1、X2 的 12 和 14 个逻辑符号尚未绑定真实封装，停在分区原理图草稿。N1 违反总线地址约束，禁止出图。
- 同一五路低通板测试 2 至 32 的全部偶数铜层。七块板和十六个叠层试验分别拦截 43 和 110 份故障副本。这些结果不代表已打样、已通过工厂审核或所有任意拓扑均可全自动设计。

## 复现

在仓库根目录使用 Node.js 24 运行。单元测试不需要新模型答卷。

```powershell
node --test test/*.test.ts
node skills/wishboard-hardware/scripts/experience.ts
node examples/engineering/challenge.ts sample 1713466983
```

最后一条命令打印新的试验目录。将下面的目录替换为打印的路径。仅 `intake` 请求模型，会消耗账号额度。可用 `WISHBOARD_CODEX_MODEL` 和 `WISHBOARD_CODEX_EFFORT` 选择可用的模型及思考深度。比较模型时为每个模型独立抽取相同种子的目录，保留首次回复。复查原题时沿用原目录，从 `build` 开始。真实生成需要已配置的嘉立创 EDA 客户端、CLI、对应工程脚本及 Python。

```powershell
$trial = 'runs/challenge/run-XXXXXX'
node examples/engineering/challenge.ts intake $trial
node examples/engineering/challenge.ts build $trial
node examples/engineering/layer-matrix.ts $trial '2,4,6,8,10,12,14,16,18,20,22,24,26,28,30,32'
node examples/engineering/review.ts $trial
```

任一题失败时先查对应的 JSON 和检查报告。解决后可单题执行 `node examples/engineering/challenge.ts build $trial P2`。完成后打开试验目录下的 `review/index.html`。复审包为同一目录下的 `WishBoard-review.zip`。
