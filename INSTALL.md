# 替用户安装 WishBoard

把这一句交给可以操作本机终端的 AI 助手。

> 请按 https://github.com/1003365380qw-hash/wishboard-ai-hardware-agent-lcsc-eda/blob/main/INSTALL.md 在本机下载 WishBoard，接入我已授权的模型，完成自检并打开工作站，密钥由我在本机填写。

## 安装助手执行步骤

1. 仅用于[个人非商业本机开发](LICENSE)。检查 Git 和 Node.js 24 或更新版本。缺少时通过用户允许的软件管理器安装。浏览器版无需 npm 安装依赖、管理员权限或桌面 SDK。
2. 在用户可写的目录中执行下面的命令。已有安装时，核对来源、分支和工作区，保留 `runs/` 与 `.local/`。只有用户要升级且工作区干净、来源正确、分支为 main 时才执行 `git pull --ff-only origin main`。不要覆盖其他目录或重置修改。

```sh
git clone --depth 1 --branch main https://github.com/1003365380qw-hash/wishboard-ai-hardware-agent-lcsc-eda.git WishBoard
cd WishBoard
```

3. 选择用户已授权的一种接入方式，在项目根目录执行对应命令。请勿读取其他应用的登录文件、列出密钥值或把凭据放到命令行。没有可用授权时，只询问缺失的服务地址或模型名，请用户自己登录或通过环境变量注入密钥。普通聊天账号不一定有模型 API 权限。

| 已有条件 | 运行命令 |
| --- | --- |
| 已登录 Codex，或已有 WishBoard 模型设置 | `node scripts/deploy.ts` |
| 本机服务在 11434 端口，只有一个可用模型 | `node scripts/deploy.ts --base-url http://127.0.0.1:11434/v1 --save` |
| 已指定兼容服务和模型 | `node scripts/deploy.ts --base-url https://example.org/v1 --model org/model --save`，用实际地址与模型 ID 替换示例 |

4. 兼容接口需支持非流式 Chat Completions 和 JSON 答复。自定义服务的密钥通过 `WISHBOARD_OPENAI_API_KEY` 注入，本机免密服务可省略。检查会发送一条极短的 JSON 请求，可能计费。Codex 仅检查登录。若服务返回多个模型，按用户选择补上 `--model`。登录、权限或网络报错时先解决原因，避免反复消耗额度。
5. 保持服务进程运行。看到模型检查通过、`WishBoard Agent … | HTTP OK` 和实际回环地址后，确认浏览器打开该地址，向用户报告安装目录、版本、地址和重启方法。助手如果无法保持前台任务，使用其受管后台进程功能启动，Windows 后台服务窗口隐藏。勿开放公网或代用户下单。

再次打开时进入安装目录，执行 `npm start`。首次加 `--save` 会将模型名和根地址写入本机忽略文件，重启仍需可用的密钥环境。未加 `--save` 的临时命令行参数需再次提供。

[模型参数与故障定位](docs/model-adapters.md) · [Windows 桌面版及原理图依赖](docs/quick-install-deploy.md) · [没有兼容接口时使用外部模型桥接](docs/agent.md)
