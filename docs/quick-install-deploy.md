# WishBoard 快速安装与本机部署

适用于 Windows x64。安装后双击桌面「WishBoard AI 工作站」，或在浏览器访问本机服务。项目保存在自己电脑上。仅限[个人非商业开发、学习和测试](../LICENSE)，禁止商用、托管服务和参赛。

## 交给自己的 AI 安装

把下面整段复制给有本机终端权限的 AI 助手。普通网页聊天如果无法操作电脑，可以让它陪你逐条执行下一节的命令。

```text
请在我的 Windows x64 电脑上部署个人本机版 WishBoard。仓库是 https://github.com/1003365380qw-hash/wishboard-ai-hardware-agent-lcsc-eda.git 。先读 README.md、LICENSE 和 docs/quick-install-deploy.md。检查 Git、Node.js 24、.NET Framework 4.8 和 WebView2 运行时。首次安装请把 main 克隆到新的可写目录。如已安装，先确认目录、远端、分支和工作区状态，只在干净的 main 上快进更新。保留 runs 和 .local，不覆盖已有修改和其他目录的快捷方式。
在仓库根目录运行 powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\quick-start.ps1 -Mode Desktop -WithSchematic -Verify
按教程验收，报告安装路径、提交、Agent 版本、测试通过/跳过/失败数、启动方式和未验证项。桌面环境不满足时可改用本机浏览器版，说明差异。登录交给我操作。不要读取或上传我的密钥、聊天和项目，不开放公网，不下单。
```

负责安装的助手可以由你选择。工作站内的自由对话及图片理解使用本机 Codex CLI，需要你本人登录。可以先验收示例、3D 预览和离线图纸，再配置账号。

## 三步安装

### 1. 准备电脑

准备 [Git for Windows](https://git-scm.com/downloads/win) 和 [Node.js 24](https://nodejs.org/en/download)。桌面窗口还需要 .NET Framework 4.8 和 [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/)。首次完整安装需要能访问 GitHub、codeload.github.com 和 api.nuget.org。无需运行 `npm install`。

打开 PowerShell，进入一个自己可写、准备长期存放程序的目录。已安装的用户请看[升级](#升级)，不要覆盖旧目录。

```powershell
git --version
node --version
```

脚本和桌面程序优先使用 Codex 自带的 Node.js，找不到才查 PATH。以脚本首行实际打印的版本为准，至少需要 v24。安装工具后请重新打开终端。

### 2. 下载并安装

下面的命令会新建 `WishBoard` 文件夹。逐行运行，任意一行报错就停下，先看[故障排查](#故障排查)。

```powershell
git clone --branch main https://github.com/1003365380qw-hash/wishboard-ai-hardware-agent-lcsc-eda.git WishBoard
Set-Location -LiteralPath .\WishBoard
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\quick-start.ps1 -Mode Desktop -WithSchematic -Verify
```

- `-WithSchematic` 安装 [easyeda-eprj3 2.2.13](https://github.com/easyeda/easyeda-eprj3-skill/tree/594be6ebd1febc3001fd3aa3787eba7ffbd37b47) 至 `.agents\skills\easyeda-eprj3`，保留已存在的目录。仅试用界面可以省略，原理图生成和部分测试需要它。
- `-Verify` 运行仓库测试，遇到失败停止部署。脚本先启动临时本机服务，检查首页和实际加载的 Agent 版本。桌面构建还会下载 WebView2 开发包。两个下载包都要通过 SHA256 校验。
- `-NoShortcut` 适合并存的第二份安装，只生成本地程序。命令中的执行策略仅对这次 PowerShell 进程生效。

### 3. 验收并打开

看到 `WishBoard Agent 1.9.14 | HTTP OK` 或更新的版本、测试 `fail 0` 和「桌面版已构建」后，双击桌面 **WishBoard AI 工作站**。也可以从根目录运行 `.\.local\desktop\WishBoard.exe`。请保留整个目录，单拷贝 exe 无法使用。

| 检查 | 成功时应看到 |
| --- | --- |
| 核对版本 | 「工程 Agent → 经验与复验」显示 Agent 版本。项目名旁的 V1、V2 只表示方案版本 |
| 打开示例 | 「项目库」打开「刺绣工坊丝线柜」，切到「3D 成品 → 分解」，可选取并取消选取结构件 |
| 测试原理图 | 安装工程依赖后，在根目录运行下方可选的桌面自测，检查 `schematic export OK`、`engineering log OK` 和 `PASS` |
| 记录结果 | 运行 `git rev-parse --short HEAD`，记下提交号及测试的 `pass`、`skipped`、`fail`。1.9.14 新装完整依赖时应为 197、0、0 |

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\desktop\build.ps1 -Smoke
```

桌面自测使用单独的 `.local\desktop-test`，无需打开个人工程。通过自测只能证明本机流程可用。模型登录、在线询价、嘉立创客户端正式检查和实物验证各自独立。

## 只运行浏览器版

在仓库根目录运行以下命令。浏览器版不需要桌面窗口依赖。只想检查本机服务可用性时运行第一行即可。

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\quick-start.ps1 -Mode Check
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\quick-start.ps1 -Mode Browser
```

浏览器默认访问 http://127.0.0.1:4177/ ，端口被占用时以终端输出为准。保持终端打开，按 Ctrl+C 停止。浏览器模式也可以加 `-WithSchematic -Verify`。同一目录的桌面和浏览器版本会共用项目文件，建议一次只在一个窗口修改。无需开放防火墙端口或配置公网转发。

## 按需要启用的功能

| 功能 | 配置与验证 |
| --- | --- |
| AI 对话、图片理解 | 安装 [Codex CLI](https://developers.openai.com/codex/cli/)，在自己的终端执行 `codex login` 完成登录。重开工作站，发一条测试需求。使用支持图片的模型测试图片理解。请只提交愿意发给模型的内容 |
| 嘉立创正式工程 | 按 [M4 工程指南](m4.md) 安装并打开支持 CLI 的嘉立创 EDA 专业版，配置 `LCEDA_PRO_CLI`。完整工程和 Python 依赖见[工程验收](engineering.md) |
| SMT 元件与 3D 打印询价 | 由本人在本机配置已获授权的 `JLC_APP_ID`、`JLC_ACCESS_KEY`、`JLC_SECRET_KEY`，或在 `.local\jlc.json` 填写 `appId`、`accessKey`、`secretKey` 三个字符串字段。询价会将相应查询内容或选定模型发给嘉立创，安装无需询价或下单。详见[接口说明](agent-1.9.7.md) |

桌面版会查找 Codex 自带的 `codex.exe` 和 PATH。若找不到，可将 `WISHBOARD_CODEX_BIN` 设为本机 `codex.exe` 的绝对路径，然后从配置完成的终端启动工作站。请勿将账号、密钥、CSV、`runs` 或 `.local` 发给安装助手或提交至 Git。

## 升级

1. 完全关闭工作站和从该目录启动的浏览器服务。备份个人项目 `runs` 和本机配置 `.local` 到自己的安全位置。进入原安装目录。
2. 执行以下两行。确认远端是本页的 WishBoard 仓库、当前分支是 `main`、没有未提交改动或本地独有提交。遇到不一致先保留现场。

```powershell
git remote get-url origin
git status --short --branch
```

3. 确认无误后，逐行执行。快进更新失败时停止，不要强制重置或清理项目目录。

```powershell
git pull --ff-only origin main
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\quick-start.ps1 -Mode Desktop -WithSchematic -Verify
```

4. 从桌面重新打开，按第三步核对版本。旧项目可在项目库打开。需要复现某个版本时，在另一个新目录用 `git clone --branch agent-v1.9.14` 加上仓库地址和新目录名，安装时加 `-NoShortcut`。

## 故障排查

| 现象 | 处理 |
| --- | --- |
| 显示旧版本 | 关闭旧窗口，检查快捷方式属性中的目标和起始位置。进入对应目录运行 `-Mode Check` 核对后端版本，再从同一目录重建 |
| 提示已有其他快捷方式 | 保留原快捷方式。新目录安装时加 `-NoShortcut`，从该目录直接启动程序 |
| 下载中断或校验未通过 | 检查上面列出的下载站点和网络代理后重试。脚本自动重试并校验文件，若仍失败请保留错误提示。不要关闭证书或哈希校验 |
| 跳过 4 项或无法导出原理图 | 检查 `.agents\skills\easyeda-eprj3\scripts\build.js`。缺少依赖时用 `-Mode Check -WithSchematic -Verify` 补装和复测。已有不完整目录时先核对来源和备份，脚本会停止以保护原文件 |
| 能看示例但无法自由对话 | 检查 `codex --version` 和本人登录状态。登录后重开工作站。浏览器模式需在启动终端中能找到 Codex |
| 没有实时单价 | 核对查询权限、对应的业务和返回结果。未返回有效报价时保留待核价，不能当作零元 |

更多图解见[工作站指南](desktop.md)。
