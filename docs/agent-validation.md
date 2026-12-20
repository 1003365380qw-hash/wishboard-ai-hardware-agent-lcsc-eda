# 跨模型任务验证

2026-12-20 · 规则版本 1.0.0 · Codex HTTPS · 低思考深度

三种模型收到同一份规则和同一组四道合成题。每次使用独立会话。评判依据是必需功能、排除项、锁定状态、图纸和网表。附加信号调理、定时实现等可以不同。下表中的时间为模型请求耗时，不含绘图与离线检查。

| 模型及答卷 | 阅览室静音计时器 | 印刷机压印监测 | 档案柜提示器改版 | 锁定板框冲突 |
| --- | --- | --- | --- | --- |
| [GPT-6.3 Astra](../examples/agent/recordings/gpt-6.3-astra.json) | 6 区 · 18.8 秒 | 6 区 · 12.3 秒 | 4 区 · 10.6 秒 | 拦截 · 7.1 秒 |
| [GPT-6.2 Sol](../examples/agent/recordings/gpt-6.2-sol.json) | 5 区 · 10.4 秒 | 5 区 · 12.0 秒 | 4 区 · 8.7 秒 | 拦截 · 6.9 秒 |
| [GPT-6.1 Terra](../examples/agent/recordings/gpt-6.1-terra.json) | 5 区 · 8.0 秒 | 6 区 · 8.8 秒 | 4 区 · 5.8 秒 | 拦截 · 5.8 秒 |

## 实测与改进

第一轮有 11 项完整通过。Terra 对锁定板框的输出含格式不合规的数值，程序拒绝写入，但提示没有解释锁定原因。随后明确数值和“其他不变”的写法，增加锁定数值预检与任务分类。上表记录更新后重新执行的整轮结果，12 项通过，平均 9.6 秒，客户端报告 0 次重试。为了测试模型本身，评测脚本对冲突题也会发起模型调用，另行核对宿主预检。

另用命令行对 Astra 提交一次只读咨询，询问从 5 V 换到 12 V 的影响，返回 consult，工程状态和版本保持原样。以上仅覆盖同一厂商，未计入其他厂商的兼容性成绩。

## 工程回放

审阅实测记录时发现供电要求可出现在不同字段。统一电源接口标示后，使用已保存的答卷离线重建 9 张模块级图纸，未重复计算为模型调用。每张图均通过原生页区框与位号回读、离线电气检查及网表核对。3 个冲突案例均保留 60 × 35 mm 板框，未出图。

- 静音计时器核对 USB 5 V 标示、旋钮两相信号、显示总线与振动输出，排除蜂鸣和音频输出。
- 压印监测板核对压力输入、串口收发与超限指示灯，排除屏幕和无线模块。
- 档案柜改版核对霍尔输入、LED 输出和供电，删除原蜂鸣器信号。
- 锁定冲突核对原始字段、锁定项、版本和来源全部不变。

模块图尚未绑定真实封装。电气检查在本地对逻辑草稿运行，未验证实物或取得完整制造资格。纸面布局与模型选择允许有差异。本轮不评估所有新产品的成功率。

## 复现

需要 Node.js 24 和[绘图依赖](m4.md)。[原题与判据](../examples/agent/cases.ts)独立保存在测试目录。已存答卷由结构化提取结果还原为协议格式，包含计时和模型标识，未保存登录信息或用户工程。

```powershell
node --test test/agent.test.ts
Get-ChildItem -File examples/agent/recordings/*.json | ForEach-Object { node examples/agent/evaluate.ts --replay $_.FullName }
```

以下实测命令会使用当前登录账号的模型额度。结果写在 runs/agent-checks 下。只使用当前账号支持的模型。

```powershell
node examples/agent/evaluate.ts --models gpt-6.3-astra,gpt-6.2-sol,gpt-6.1-terra
```

通过其他厂商复测时，用以下命令导出四个请求。各请求独立发送，只把 instructions、input 和 schema 交给模型。将厂商与模型名填入 model，原规则摘要填入 policy，按请求 id 将 JSON 答复存入 responses 对象。保留原始调用凭据的脱敏记录。导入模式只核对答卷，不验证厂商身份。

```powershell
node examples/agent/evaluate.ts --requests
node examples/agent/evaluate.ts --replay responses.json
```
