# 在不同 Agent 中使用

## 本机复验入口

- 执行前运行 `node skills/wishboard-hardware/scripts/experience.ts`。它按阶段和复发记录列出应优先检查的项目。在工作站中由宿主自动执行。失败时检查原题、修法和变体。记录中不存用户原文。
- 在 WishBoard 仓库运行 `node src/agent/native-board.ts "目录/项目.eprj3"`，或直接指定一份 `.epcb2`。只读盘点文件夹工程内所有 PCB 的实际铜层、走线、过孔、封装和板框记录。任意板型均可尝试，特殊层、曲线、异形框和材料需要在原生编辑器复核。盘点不代表可以自动生成同类电路。
- 已生成的工程目录可运行 `node skills/wishboard-hardware/scripts/evidence.ts "runs/schematics/design-…"`，回读分区、网表、板层、等效计算及检查结果。缺少工程文件时不能宣称已验证。
- 对有制造包的完整工程运行 `python -B -I -X utf8 examples/engineering/inspect_package.py "目录/WishBoard-M4.zip"`。验证器会在内存副本删除铜层、移动走线、破坏过孔和飞针记录。多层板另测缺失内层与缺失铺铜。曾出现相关问题时，工作站在打包前自动运行并保存 `regression.json`。
- 检查命令不代表授权变更已存在的用户工程。不得将模型未验证的纠正建议写入可执行程序或放宽交付要求。

## 有 Skill 加载能力的宿主

保留整个 wishboard-hardware 目录，把 SKILL.md 设为入口。不同任务读取同一套工程规范，按任务选择阶段。不要将用户产品描述拼入系统规则。只有宿主提供了相应的工程、授权和检查工具，才能执行实际设计操作。

## 支持文本或 JSON 的模型

在 Skill 目录执行以下命令。需要 Node.js 24 或更高版本，无需第三方依赖。

```powershell
$OutputEncoding = [Text.UTF8Encoding]::new($false)
'{"input":{"request":"我想做一个柜门开合记录器"}}' | node scripts/protocol.ts request
```

将返回值中的 instructions 放进系统或开发者消息。将 input 单独序列化为用户消息，schema 作为结构化输出约束。仅接受文本的服务可将 schema 附在系统消息后，要求只返回单个 JSON 对象。保留原始请求、规则摘要和提供方实际返回的模型标识。

输入可附加 existing、locks、history 三个字段，均放在 input 内。existing 为已确认字段的键值对象，locks 为受保护字段名数组，history 为按时间排列的对话数组。每轮包含 user、questions，可含 reply 与 decisions。只提供该任务的必要数据。

把宿主留存的 input 和模型输出的 response 放进同一个 JSON 对象。以下命令从标准输入检查答卷。

```powershell
Get-Content -Raw -Encoding utf8 reply.json | node scripts/protocol.ts verify
```

退出码非零时保留原版。成功只说明结构、原文引用和基本约束通过，不能证明内容属实。宿主仍须依据项目状态重算数值、检查冲突、校验改版前后差异并控制执行权限。没有文件操作能力时只提交设计说明与待验项目。

## 核对原生原理图

解压由 WishBoard 生成的工程包。将三个路径替换为待核对的实际文件。

```powershell
node scripts/sections.ts ./summary.json ./design.json ./WishBoard-M4/sch/Schematic1/P1.esch2
```

分区清单取自 summary.json 的 info.sections。每个区含 title、refs、left、bottom、right、top。title 由两位编号和中文标题构成。坐标向右、向上递增，上方 30 个图纸坐标单位留给标题。位号与放置位置来自 design.json，使用 parts 中的 id 及 sch.place 中的坐标。

检查器支持 WishBoard 单页 .esch2 格式。它回读实际器件锚点、区框、标题、端口名及引线边界。需要另行复核实际符号与文字外廓、连线网表、原生 ERC 和打印结果。其他 EDA 格式应先实现等效的回读检查。没有适配器时把检查状态标为未执行。
