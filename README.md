# 愿板 WishBoard｜许愿式硬件开发助手

#嘉立创EDA AI生态热身赛

[快速安装与部署教程](docs/quick-install-deploy.md) · [Agent 1.9.26 更新与验收](docs/agent-1.9.26.md) · [桌面操作指南](docs/desktop.md) · [参赛提交自查](docs/contest-submission.md)

## 一句话安装

复制这一句给能操作本机终端的 AI 助手。

> 请按 https://github.com/1003365380qw-hash/wishboard-ai-hardware-agent-lcsc-eda/blob/main/INSTALL.md 在本机下载 WishBoard，接入我已授权的模型，完成自检并打开工作站，密钥由我在本机填写。

[安装助手指南](INSTALL.md) · [模型接入](docs/model-adapters.md) · [桌面版与原理图依赖](docs/quick-install-deploy.md)

已装 Git、Node.js 24+ 且已登录 Codex 的用户，可以在新目录的终端直接运行一行。兼容 PowerShell 7、cmd、Bash 和 zsh。

```sh
git clone --depth 1 --branch main https://github.com/1003365380qw-hash/wishboard-ai-hardware-agent-lcsc-eda.git WishBoard && node WishBoard/scripts/deploy.ts
```

使用 OpenAI 兼容服务时，在命令末尾加 `--base-url 接口根地址 --model 模型名 --save`。启动前由本人配置 `WISHBOARD_OPENAI_API_KEY`，本机免密服务可以省略。兼容服务会收到一次可能计费的 JSON 探测请求。自检通过后打开本机浏览器，保持终端运行。已有安装请在原目录运行 `npm start`。

## 功能概览

[Agent 1.9.7 发布记录与嘉立创接口复验](docs/agent-1.9.7.md) · 在「概念」点元件查看端口或焊盘。在「PCB 布线」切换层、开关标注、按网络高亮。在「3D 成品」查看整机与分解图，通过左侧对话修改，确认外观后生成打印件。

在「物料清单 → 智能选型」按需求检索器件、核对库引脚和补选缺项。未填数量时按 1 块试样核价，可单独查看批量价格。历史记录见 [1.5.0](docs/agent-1.5.md) 和 [1.4.0](docs/agent-1.4.md)。

希望让初学者和产品开发者从一句话开始，在嘉立创 EDA 中完成第一块板，并保留自己的手工调整继续改版。

说出产品想法，愿板会整理需求、追问关键条件，并按功能绘制概念板。可以查询立创商城候选器件，保留各个项目的需求版本。单、双测点空气温湿度板可继续生成嘉立创工程、走线、等效波形和试装外壳。独立低通、分压、红光 LED 限流和干接点去抖支路有各自的原理图、计算模型和 PCB。独立的分压样板用于验证 PCB 增量改版。

1.9.15 起，AI 回答可携带功能块、电源域、网络、仿真测试和 PCB 约束组成的 `advice.design`。概念、逻辑原理图、仿真计划和 PCB 计划从同一份设计状态读取，修改会把当前状态传给下一轮模型。缺少电气条件时保留追问，不用旧项目模板补齐。

[桌面工作台指南](docs/desktop.md) · [目标验收表](docs/acceptance.md) · [立项说明](docs/proposal.md)

## 使用许可

本仓库使用 [WishBoard Personal Development, Non-Commercial, No-Competition License 1.0](LICENSE)。源码仅授权个人在本机进行开发、学习、测试和非商业产品验证。

禁止商业使用、销售、收费服务、生产交付、托管服务、再许可、转授权，以及把本 Agent 或其衍生版本用于比赛、竞赛、挑战赛、评奖、公开排名或基准评测。禁止将仓库内容上传到其他公共仓库或用于训练、微调其他模型。使用者必须保留版权和许可证声明。

这是一份源码可见的限制性许可，不属于 OSI 认可的开放源码许可证。没有单独书面授权时，以上限制持续有效。

## 在不同模型中使用同一套工程规则

工作站、命令行与外部模型共用 [WishBoard 硬件 Skill](skills/wishboard-hardware/SKILL.md)。它区分咨询、设计、改版、绘图、审查和导出。每次绘图都要回读原生图纸，核对功能分区、位号与引线。查看[接入与验收方法](docs/agent.md)及[三种模型的交叉实测](docs/agent-validation.md)。

开发环境为 Node.js 24，使用原生 TypeScript 支持。真实工程测试还需要带 CLI 的嘉立创 EDA 专业版桌面客户端。运行数据与本机配置应分别放在 `runs/` 和 `.local/`。

### 保存每一代 Agent

Agent 版本和用户方案版本分开记录。发布前更新 [硬件规则](skills/wishboard-hardware/SKILL.md) 的版本号，记录改动、复验结果及待验项。运行 `npm test`，检查差异并按文件提交。工作区干净后执行 `npm run save-agent` 或 `node scripts/save-agent.ts`。运行数据、聊天、密钥和本机配置留在版本库外。

脚本为当前提交创建带注释的 `agent-v主.次.修订` 标签。如果配置了指向本机裸仓库的 `local-archive`，会一并保存当前分支和历史中可达的 Agent 版本，并核对提交和标签对象。若备份盘离线，本机标签会保留。接回后再次执行即可补齐版本。脚本遇到旧标签冲突会停止，禁止强制覆盖。用 `git tag --list "agent-v*"` 查看已保存版本。

### 经验与复验

在工作站点「工程 Agent → 经验与复验」。本机不同项目和模型共享[复验规则](skills/wishboard-hardware/references/regression.md)。错误会按阶段、任务和症状指纹追加到 `runs/agent/incidents.jsonl`，不写入用户原文、项目路径或密钥。重启后仍可用 `node skills/wishboard-hardware/scripts/experience.ts` 查看。[查看已修正案例与复现实验](docs/agent-learning.md)。

Agent 会优先核查相关的历史问题。发生过铜层、脚序、网表、走线或制板错误时，后续适用工程会对副本注入故障并检查能否拦截。只有原任务对应检查通过才追加复验记录，复发会重新标为待验。新型未知错误保留待查，不能靠模型声称通过来关闭，也不会自动改写程序或降低验收标准。

用 `node src/agent/native-board.ts "<文件夹工程中的 .eprj3 或 .epcb2 路径>"` 只读盘点其他板型。自动布线按拓扑、器件与结构约束判断是否支持。2 至 32 的全部偶数铜层配置使用同一块五路低通板验证，未覆盖所有板材、叠构和工厂工艺。模块级草稿不放行制板，等效计算不能替代实测。

## 在桌面上试用愿板

Windows x64 按[快速安装教程](docs/quick-install-deploy.md)构建后，双击桌面上的 **WishBoard AI 工作站**。独立窗口会自动管理本机服务。已构建的电脑也可以用 [打开愿板工作台.cmd](打开愿板工作台.cmd) 启动。开发时可用 `npm start` 单独打开浏览器版。对话可用已登录的 Codex CLI 或已配置的兼容模型，查看示例和价格快照无需调用模型。

对话会保存在项目中。可以一次回答多项问题，后续补充先保存为草稿。需求足够时，输入框上方会出现「是否生成原理图？」。点击「一键生成原理图」即可确认草稿、建立 V1 并在画布上看绘制过程。点「继续完善」可接着聊，版本号保持不变。也可直接说「开始做原理图吧」，按当前需求调出生成选项。

只想先确认方案时可以输入「生成第一版」。默认的「工程 Agent」会在选型、价格和约束允许时继续生成工程。切换到「设计对话」可手动启动工程。两种模式都不会自动下单。喂食器等产品先生成可编辑的模块原理图，真实引脚和封装仍需核对。支持完整工程的板型可在图纸下方继续生成。

首次打开或点击「新建项目」即可输入想法。试试「我想做一只智能水杯」，再说「通过杯壁间接测温，不加称重底座」。点「3D 成品」可以旋转和拆看外观概念。点输入框下方的模型名称可切换模型和思考深度。悬停在模型右侧的圆环上可查看 Codex 剩余额度，点击查看重置时间。已有项目可从项目库恢复。

![双测点板的桌面装配预览](docs/engineering-desktop.png)

## M4 · 从原理图到试装样壳

所有原理图按[工程 Agent 规则](AGENTS.md)进行功能分区。工作站、嘉立创可编辑图纸与原生导出共用编号、中文标题和分区框。点「检查记录」可核对各区位号。

从「项目库」打开「刺绣工坊丝线柜」或「文物运输箱」，点「运行工程」或「导出 → 生成完整工程」。右侧画布跟随任务显示概念、原理图、仿真、PCB 布线、外壳和复验。可以暂停或拖动绘图回放，切换顶底层，核对嘉立创导出的原图。下载 ZIP 并保留目录结构。参阅[原理图与依赖](docs/m4.md)及[工程范围、复现命令与异常测试](docs/engineering.md)。请在制板前复审电路和装配。

运行 `node examples/diversity/replay.ts` 可检查 [32 个跨领域需求](docs/diversity.md)。其中 5 个可对比整板元件估价，另外 27 个只核对概念模块，缺项不会借用其他产品报价。

## M3 · 给第一块板选料，算清改版成本

直接打开 [双测点报告](docs/m3/dual.html)、[单测点报告](docs/m3/single.html) 或 [12 套自由选型方案](docs/m3/auto.html)。在 GitHub 上请先下载 HTML，再用浏览器打开。切换方案后可以导出相应 BOM，点开每行“规格与来源”可查商品资料及价格时间。

Windows 双击 [开始许愿.cmd](开始许愿.cmd)，连续按两次回车，再输入 `/demo` 即可试用。进入自己的项目后，输入 `/parts` 按当前需求和内置快照估算，或用 `/parts-live` 刷新公开商品页。无需登录商城或打开 EDA。

```powershell
node src/cli.ts parts --example dual
node src/cli.ts parts --example auto --strategy accuracy
node examples/parts/replay.ts
```

以 100 块、0% 备料为例，双测点版估算 39.7579 元/板，比单测点增加 17.6178 元/板。价格取自 2026-12-18 的立创商城公开展示价，实际数量阶梯需另行核对。只计清单中的元件，未含 PCB、贴装或运费。用 `--strict` 可以仅采纳导入的数量阶梯。缺价时整批合计和预算余量留空。

**要按实际采购量核价**，在已配置 [立创商城 Agent](https://www.szlcsc.com/lc_agent.html) 的 Codex 环境输入 `/parts-lcsc`。只想试用双测点案例时输入 `/demo-lcsc`。授权查询只提交候选料号，商城返回的数量档可能不覆盖本批。用报告中的 `review.csv` 补齐本批单价和可用库存，保存为 UTF-8 CSV 后输入 `/review`（示例用 `/demo-review`），按提示粘贴文件路径。

```powershell
node src/cli.ts parts --example dual --lcsc
```

本批有缺价或库存数量待核时，程序仍生成报告并返回 2。报告可切换方案，比较 10、100、1,000 块和当前批量的成本与适用档位。商城账户数据留在本机 `runs/` 下，请勿将私人报价加入公开仓库。

[复现、报价导入与限制](docs/m3.md) · [18 种器件及资料依据](docs/m3-sources.md) · [双测点 BOM](docs/m3/dual.csv) · [逐项价差](docs/m3/changes.csv)

## M2 · 说出你的硬件想法

Windows 双击 [开始许愿.cmd](开始许愿.cmd)，输入项目名，按回车使用离线模式。下次输入同一项目名即可继续。也可以在仓库根目录运行下方命令，无需 npm 安装或打开 EDA。

```powershell
node src/cli.ts wish --start
```

试着说“我想给现有的干燥盒加温湿度监测，不改外壳，单板元件预算 50 元”。一轮可以回答多个问题。输入 `/show` 查看最新需求，输入 `/exit` 结束。选择 AI 模式会向所选服务发送本次描述、已有需求字段及锁定项，可能消耗账户额度。

只想看效果可以运行 `node examples/wish/replay.ts`。它会在独立项目完成五轮离线验证，检查新增测点、第三个地址冲突和改动已锁定的板框。每个成功版本均有可阅读的 `brief.md` 和可供程序读取的 `requirements.json`。

[双测点需求单](docs/m2/drybox-ai.md) · [五轮输入、验收条件与真实 Codex 记录](docs/m2.md)

## M1 · 在真实 EDA 中复验增量改版

打开专业版桌面客户端。CLI 不在 PATH 时，可将环境变量 `LCEDA_PRO_CLI` 设为本机可执行文件的绝对路径。使用 Node.js 24，不需要安装 npm 依赖。

```powershell
node src/cli.ts doctor
node src/cli.ts m1
```

第一条命令确认连接、版本及结果通道。第二条命令在 `runs/m1-随机编号/` 下生成两份可打开的工程。输入为本仓库随附的分压板，TP1 和 VIN 走线锁定。第二份在原理图和 PCB 文件末尾追加已审定的 TP4 与 VOUT 支路。两份均经原生格式检查、独立隐藏会话加载、严格原理图和 PCB 检查、元件位置与走线回读。会话加载可能需要数十秒。

查看 `report.json` 的 ok 和 unchanged，预期都为 true。分别在 base 和 revision 目录查看 inspection.json、pcb.png 和 WishBoard-M1/WishBoard-M1.eprj3。失败时保留副本用于定位，原件不被覆盖。测试会话在 finally 内关闭，不会停止用户的编辑器。

本例使用预先编写的增量记录，仅针对这份基线。M2 的文字需求尚未驱动本例修改工程。详见 [M1 说明与实测](docs/m1.md)。

## 离线地址规划

在项目根目录运行，无需 npm 安装。JSON 中的地址为十进制 7 位值。

```powershell
node --test "test/*.test.ts"
node src/cli.ts address examples/addresses/single.json
node src/cli.ts address examples/addresses/dual.json
node src/cli.ts address examples/addresses/conflict.json
```

单测点分配 68（0x44，ADDR 低电平），双测点保留 68 并分配 69（0x45，ADDR 高电平）。第三项预期返回 BUS_FULL、退出码 2，无部分分配。输入支持 `occupied: [{bus, address}]` 标注其他器件已占的地址。校验依据见 [SHT3x-DIS 数据手册表 8](https://admin.sensirion.com/media/documents/213E6A3B/63A5A569/Datasheet_SHT3x_DIS.pdf#page=9)。这是静态规划，不能代替实际 ADDR 接线核验。
