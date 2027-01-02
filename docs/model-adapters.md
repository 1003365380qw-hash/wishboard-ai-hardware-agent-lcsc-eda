# WishBoard 模型接入

[一句话交给 AI 安装](../INSTALL.md) · [桌面安装](quick-install-deploy.md)

工作站的需求对话、参考图、局部修改、选型规划和复核共用模型设置。命令行 `node src/cli.ts wish --ai "我想做一个温度计"` 使用同一设置，原有 `--codex` 是兼容别名。未加参数的命令行需求分析仍可离线使用。

## 首次启动

在安装目录中任选一种。脚本检查模型、工作站首页和实际加载的 Agent 版本，在本机打开浏览器。保持终端运行，按 Ctrl+C 退出。

```sh
node scripts/deploy.ts --codex
node scripts/deploy.ts --base-url http://127.0.0.1:11434/v1 --save
node scripts/deploy.ts --base-url https://example.org/v1 --model org/model --save
```

把示例换成自己服务的地址和模型名。兼容模式支持提供 `POST /chat/completions` 的服务，如配有兼容接口的本机 Ollama、LM Studio、vLLM 或云端网关。服务需要已启动且模型可用。没有指定模型时部署脚本尝试 `GET /models`，只在唯一结果时自动选择。不会自动下载模型权重。专有协议可走[外部模型桥接](agent.md)。

- `--save` 在模型和工作站检查通过后首次创建 `.local/model.json`，只保存 `baseUrl` 和 `model`。不覆盖已有文件。要长期换服务，关闭工作站后自行更新该文件。临时切换请显式传入地址和模型，不加 `--save`。输入框下方可临时切换同一接口的模型 ID，刷新后恢复配置值。
- `--check` 自检后关闭临时服务。只测模型可用 `npm run doctor:model`。兼容接口检查会发送一次 `{"ok":true}`，可能消耗额度，不发送项目。Codex 只运行登录状态检查。启动已配置的工作站用 `npm start`，不额外探测模型。无图形界面可加 `--no-open` 到部署脚本，使用输出的本机地址。
- Windows 桌面版使用同一目录的配置。若密钥由终端注入，请从该终端启动桌面程序。嘉立创客户端、图纸构建依赖和商城授权另见[快速部署](quick-install-deploy.md)。

## 环境变量

| 变量 | 说明 |
| --- | --- |
| `WISHBOARD_MODEL_PROVIDER` | `codex` 或 `openai-compatible`。显式设置会跳过本机配置文件 |
| `WISHBOARD_OPENAI_BASE_URL`、`WISHBOARD_MODEL` | 设置其中之一即启用兼容模式并跳过配置文件。默认地址为 `https://api.openai.com/v1`。指定自定义地址时同时指定模型，或由部署脚本查询唯一模型 |
| `WISHBOARD_OPENAI_API_KEY` | 只给当前选定的服务使用的 Bearer 密钥，切换服务前核对。官方默认地址也可使用 `OPENAI_API_KEY`，其他地址不会收到这个通用密钥 |
| `WISHBOARD_OPENAI_TIMEOUT_MS` | 推理超时，默认 300000 毫秒，范围 10000 至 900000。超时后不自动重发 |
| `WISHBOARD_CODEX_BIN`、`WISHBOARD_CODEX_MODEL` | Codex 可执行文件与默认模型 |

未指定 WishBoard 环境变量时先读取本机配置，再回到 Codex。使用已有 `OPENAI_BASE_URL` 和 `OPENAI_MODEL` 时显式指定 `WISHBOARD_MODEL_PROVIDER=openai-compatible`。仅使用 HTTPS 或本机回环 HTTP 地址，地址中不要放密钥。请通过系统凭据管理器或启动环境提供密钥，不用聊天、代码、命令历史或 Git 传递。

## 检查未通过时

- 401 或 403 时核对服务授权和密钥来源。404 时检查根地址是否缺少版本路径。429 时核对额度和频率限制。
- 兼容模型需支持非流式对话并返回 JSON。简单探针成功只表示能往返一条消息。完整设计还需要足够的上下文和结构化输出能力，图片输入需要视觉支持。无法输出有效工程数据时保留原方案。不会自动切换到其他提供商。
- 实际提交时，用户描述、相关上下文与选定图片会发给配置的模型。模型切换不会取消原文证据、锁定字段、网络和图纸分区检查。
