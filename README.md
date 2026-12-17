# 愿板 WishBoard｜许愿式硬件开发助手

`#嘉立创EDA AI生态热身赛`

希望让初学者和产品开发者从一句话开始，在嘉立创 EDA 中完成第一块板，并保留自己的手工调整继续改版。

首个验证对象是 3D 打印耗材干燥盒的双层温湿度采集板。先验证工程保护、传感器寻址与改版失败时的处理，再扩展到自然语言、选料、生成和制造文件。

[目标验收表](docs/acceptance.md) · [立项说明](docs/proposal.md)

开发环境为 Node.js 24，使用原生 TypeScript 支持。真实工程测试还需要带 CLI 的嘉立创 EDA 专业版桌面客户端。运行数据与本机配置应分别放在 `runs/` 和 `.local/`。

## 离线地址规划

在项目根目录运行，无需 npm 安装。JSON 中的地址为十进制 7 位值。

```powershell
node --test "test/*.test.ts"
node src/cli.ts address examples/addresses/single.json
node src/cli.ts address examples/addresses/dual.json
node src/cli.ts address examples/addresses/conflict.json
```

单测点分配 68（0x44，ADDR 低电平），双测点保留 68 并分配 69（0x45，ADDR 高电平）。第三项预期返回 BUS_FULL、退出码 2，无部分分配。输入支持 `occupied: [{bus, address}]` 标注其他器件已占的地址。校验依据见 [SHT3x-DIS 数据手册表 8](https://admin.sensirion.com/media/documents/213E6A3B/63A5A569/Datasheet_SHT3x_DIS.pdf#page=9)。这是静态规划，不能代替实际 ADDR 接线核验。
