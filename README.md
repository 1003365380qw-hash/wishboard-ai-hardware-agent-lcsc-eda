# 愿板 WishBoard｜许愿式硬件开发助手

`#嘉立创EDA AI生态热身赛`

希望让初学者和产品开发者从一句话开始，在嘉立创 EDA 中完成第一块板，并保留自己的手工调整继续改版。

首个产品案例是 3D 打印耗材干燥盒的双层温湿度采集板。当前可以用自然语言整理需求、保留约束和预检地址。另有独立的分压板样例演示真实 EDA 改版。选料、核价、从需求生成电路和制造文件待接入。

[目标验收表](docs/acceptance.md) · [立项说明](docs/proposal.md)

开发环境为 Node.js 24，使用原生 TypeScript 支持。真实工程测试还需要带 CLI 的嘉立创 EDA 专业版桌面客户端。运行数据与本机配置应分别放在 `runs/` 和 `.local/`。

## M2 · 说出你的硬件想法

Windows 双击 [开始许愿.cmd](开始许愿.cmd)，输入项目名，按回车使用离线模式。下次输入同一项目名即可继续。也可以在仓库根目录运行下方命令，无需 npm 安装或打开 EDA。

```powershell
node src/cli.ts wish --start
```

试着说“我想给现有的干燥盒加温湿度监测，不改外壳，单板元件预算 50 元”。一轮可以回答多个问题。输入 `/show` 查看最新需求，输入 `/exit` 结束。选择 Codex 模式会发送本次描述、已有需求字段及锁定项，可能消耗账户额度。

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
