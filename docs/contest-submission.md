# 参赛提交自查

仓库地址

https://github.com/1003365380qw-hash/wishboard-ai-hardware-agent-lcsc-eda

## 已完成核对

- GitHub 仓库是公开项目，README.md 使用中文并保留了完整话题 `#嘉立创EDA AI生态热身赛`
- README 已链接快速安装教程、桌面操作指南、目标验收表和本自查表
- 代码核对时本地 `main` 有 80 个连续代码提交，含 `agent-v1.9.2` 到 `agent-v1.9.21` 标签。随后新增的参赛文档提交保持在线性历史中
- Node.js 24 完整测试结果为 216 个通过、0 个失败、0 个跳过
- 三组可单独复现的核心测试均通过

| 测试案例 | 运行命令 | 当前结果 |
| --- | --- | --- |
| 地址分配与冲突拦截 | `node --test test/address.test.ts` | 7 通过，0 失败 |
| 原理图网络与功能分区 | `node --test test/schematic.test.ts` | 8 通过，0 失败 |
| 结构装配与 3D 编辑 | `node --test test/physical.test.ts` | 4 通过，0 失败 |

安装与验收可以直接运行下面的命令。

```powershell
git clone --branch main https://github.com/1003365380qw-hash/wishboard-ai-hardware-agent-lcsc-eda.git WishBoard
Set-Location -LiteralPath .\WishBoard
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\quick-start.ps1 -Mode Desktop -WithSchematic -Verify
```

预期结果是工作站启动成功，测试结果为 `fail 0`，并显示已构建的桌面版。

## 仍需在提交前完成

### 推送最新提交

本地 `main` 目前比 `origin/main` 多出尚未推送的代码和参赛文档提交。当前环境没有可用的 GitHub 凭据，因此还未推送。推送前运行 `git log --oneline origin/main..main`，推送后再在 GitHub 页面核对 README、提交记录和测试文档。

### 合并真实演示

`launch-film-atlas/WishBoard-2027-CN.mp4` 是产品宣传版，原理图、仿真和 PCB 画面来自同一套模块数据。仓库另有 24.625 秒的真实工作台录屏 `runs/WishBoard-preview/WishBoard-Workbench.mp4`，包含模型选择、原理图、外壳、仿真和 PCB 操作。

工作区已经生成参赛提交版 `launch-film-atlas/WishBoard-2027-CN-参赛提交版.mp4`。它在宣传片后加入真实工作台录屏、两个实际异常状态截图和简体字幕，时间轴为 01:09 真实工作台、01:36 异常处理 01、01:40 异常处理 02、01:43 提交核对收束。发布时应上传这个版本，并把 `WishBoard-2027-参赛提交版.zh-Hans.srt` 作为简体字幕文件。视频和字幕属于 B 站发布素材，没有放进源码仓库。

原始 `WishBoard-2027-CN.mp4` 仍保留为产品宣传版。参赛版中的嘉立创制板、3D 打印和异常截图属于流程与证据展示，真实器件封装、工厂 ERC/DRC、下单和实物验证仍需在投产前完成。

### 核对许可证

当前 `LICENSE` 是 `WishBoard Personal Development, Non-Commercial, No-Competition License 1.0`。它明确禁止在没有版权持有人书面许可时参加比赛、挑战赛、评奖或公开评测。提交前需要取得书面授权，或由版权持有人明确确认本赛事使用范围。没有这一步，技术材料齐全也不应直接提交。

## B 站发布文案

完整文案已经放在 [B 站发布文案](contest-video.md)。其中包含标题、时间轴、复现命令、限制说明和赛事话题。

简介和发布话题必须保留这一行。

```text
#嘉立创EDA AI生态热身赛
```
