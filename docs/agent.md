# WishBoard 通用工程 Agent 规则

[规则入口](../skills/wishboard-hardware/SKILL.md) · [输出格式](../skills/wishboard-hardware/references/intake.schema.json) · [独立使用](../skills/wishboard-hardware/references/usage.md) · [跨模型验证记录](agent-validation.md)

## 一份规范，三处执行

- 需求层把产品输入与系统规则分开。工作站、Codex 命令行和外部模型桥接使用同一个 requestFor。每次都发送规则，切换模型或开启新项目不依赖上次对话记忆。
- 工程层核对证据、数值、冲突和原有锁定项。模型只提出候选方案。能直接识别的锁定数值改动在调用模型前阻止，其他冲突在合并需求时拦截。只读咨询、审查和导出意图不改需求。聊天保留在项目内，生成版本须经宿主确认。
- 图纸层先依据实际模块分区，再分配位号和位置。工作站与嘉立创原生图纸共用清单。程序在打包前回读 .esch2。恢复缓存时复核规则摘要、预览、原生图纸和归档文件。旧版工程仍保留，未通过的图纸需要重新生成。

聊天记录的 metrics.policy 和工程包的 summary.json 中的 info.policy 分别记录提取及绘图时的规则版本。digest 覆盖发送内容、输出格式及两份检查程序。它用来识别规则变更，不代表模型、宿主和 EDA 版本相同。

## 如何换模型

同一台电脑可在工作站输入框切换本机 Codex 可用模型和思考深度。其他宿主可复制整个 [Skill 文件夹](../skills/wishboard-hardware) 或通过 JSON 接口调用。外部模型的鉴权和网络请求由调用方管理。工作站也可[接入 OpenAI 兼容接口](model-adapters.md)，在输入框下方切换模型 ID。

在仓库根目录执行以下命令。输入从标准输入读取，命令无需提供密钥。

```powershell
$OutputEncoding = [Text.UTF8Encoding]::new($false)
$task = '{"input":{"request":"做一个机械计数器，霍尔感应，OLED 显示计数，USB 5V 供电"}}'
$packet = $task | node src/agent/bridge.ts request | ConvertFrom-Json
```

宿主首先检查 status。遇到 blocked 应把 conflicts 展示给用户并停止。否则将 instructions、input 和 schema 按[独立接入方法](../skills/wishboard-hardware/references/usage.md)交给模型。保留原始 input 与 id，不能让模型替换它们。将模型的原始 JSON 对象保存为 response.json 后执行以下检查。

```powershell
$answer = Get-Content -Raw -Encoding utf8 response.json | ConvertFrom-Json
$review = @{id=$packet.id;input=$packet.input;response=$answer} | ConvertTo-Json -Depth 30
$review | node src/agent/bridge.ts verify
```

| 状态 | 宿主动作 |
| --- | --- |
| read_only | 仅展示答复，不写入版本 |
| blocked | 保留原版并列出冲突，进程返回 2 |
| needs_input | 先解决影响设计的问题 |
| ready_for_review | 展示候选变更和约束，等待用户决定 |

协议错误、版本不符或绘图失败返回 1。核对输入编号仅用于防止不同任务串用。宿主需单独保管任务上下文与模型调用记录。

用户同意生成模块草稿后，使用下列命令。需先安装[工程依赖](m4.md)。它只在 runs/schematics 新建独立目录，不写回用户现有工程。完整工程须继续执行真实器件选型及板型验证。

```powershell
$review | node src/agent/bridge.ts draft
```

## 扩展规则

1. 新需求先补独立验收案例，包含预期功能、禁止项、锁定条件及失败行为。输入放在 examples/agent 中，不写进系统提示词。
2. 更改通用规范或对话格式时，同步检查字段和接口目录，更新规则版本。新增硬件能力要补模块端口、分区和对应的正反测试。无法验证的接口应留作待定。
3. 执行 node --test test/*.test.ts 和跨模型复验。旧答卷保留原摘要。新规则下应重新实测，不能修改旧标识充作新结果。检查模型差异是否改变用户确认的指标和禁用项。
4. 当前模块图使用逻辑接口。选型、可编辑器件原理图、仿真、布线与外壳生成受支持的板型和工程依赖限制。改版任务的模块验证不等同于保留任意已有工程的手工布线。
