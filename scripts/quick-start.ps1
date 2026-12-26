[CmdletBinding()]
param(
    [ValidateSet('Desktop','Browser','Check')][string]$Mode = 'Desktop',
    [switch]$Verify,
    [switch]$WithSchematic,
    [switch]$NoShortcut
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Push-Location -LiteralPath $root
try {
    $node = Join-Path $HOME '.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe'
    if (-not (Test-Path -LiteralPath $node -PathType Leaf)) {
        $node = (Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source
    }
    if (-not $node) { throw '找不到 node.exe。请安装 Node.js 24，重新打开 PowerShell 再试。' }
    $version = & $node --version
    if ($LASTEXITCODE -ne 0 -or $version -notmatch '^v(\d+)\.' -or [int]$Matches[1] -lt 24) {
        throw "需要 Node.js 24 或更高版本。当前使用 $node ($version)"
    }
    foreach ($file in @('src\web\server.ts','src\web\public\manifold.wasm','skills\wishboard-hardware\SKILL.md')) {
        if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { throw "仓库不完整，缺少 $file" }
    }
    Write-Output "Node.js $version | $root"
    # Exercise the real loopback service on a temporary port and verify the
    # version loaded by its backend. No model calls or external API requests.
    $probe = @'
import {createServer} from './src/web/server.ts';
import {once} from 'node:events';
const server=createServer();
server.listen(0,'127.0.0.1');
await once(server,'listening');
try {
  const base='http://127.0.0.1:'+server.address().port;
  const home=await fetch(base);
  if(!home.ok||!(await home.text()).includes('WishBoard')) throw Error('Home page unavailable');
  const info=await (await fetch(base+'/api/experience')).json();
  if(!info.version) throw Error('Missing Agent version');
  console.log('WishBoard Agent '+info.version+' | HTTP OK');
} finally { server.close(); }
'@
    $probe | & $node --input-type=module
    if ($LASTEXITCODE -ne 0) { throw '本地工作站自检未通过，请查看上方错误。' }
    $skill = Join-Path $root '.agents\skills\easyeda-eprj3'
    $entry = Join-Path $skill 'scripts\build.js'
    if ($WithSchematic -and -not (Test-Path -LiteralPath $skill)) {
        . (Join-Path $PSScriptRoot 'get-package.ps1')
        $commit = '594be6ebd1febc3001fd3aa3787eba7ffbd37b47'
        $url = "https://codeload.github.com/easyeda/easyeda-eprj3-skill/zip/$commit"
        $zip = Join-Path $root ".local\desktop-sdk\eprj3-$commit.zip"
        Get-WishBoardPackage $url 'CD51531E8E4A840C342BD0E4476C1E9AD41609F1CB59CBFA1BC9731A838D8E26' $zip
        $stage = Join-Path $root ('.local\desktop-sdk\' + [IO.Path]::GetRandomFileName())
        Expand-Archive -LiteralPath $zip -DestinationPath $stage
        $source = Join-Path $stage "easyeda-eprj3-skill-$commit"
        if (-not (Test-Path -LiteralPath (Join-Path $source 'scripts\build.js') -PathType Leaf)) { throw '缺少原理图构建脚本。' }
        [void][IO.Directory]::CreateDirectory((Split-Path -Parent $skill))
        [IO.Directory]::Move($source, $skill)
        [IO.Directory]::Delete($stage)
    }
    if (Test-Path -LiteralPath $entry -PathType Leaf) {
        Write-Output '已检测到本地原理图工程依赖 easyeda-eprj3。'
    } elseif ($WithSchematic) {
        throw "工程依赖目录不完整，已保留原文件，请检查 $skill"
    } else {
        Write-Output '未安装原理图工程依赖。可加 -WithSchematic 安装，相关测试将按环境决定是否跳过。'
    }
    if ($Verify) {
        if (-not (Get-Command git.exe -ErrorAction SilentlyContinue)) { throw '完整测试需要 Git。' }
        & $node --test 'test/*.test.ts'
        if ($LASTEXITCODE -ne 0) { throw '完整测试未通过，已停止部署。' }
    }
    if ($Mode -eq 'Desktop') {
        & (Join-Path $root 'desktop\build.ps1') -Shortcut:(-not $NoShortcut)
        Write-Output '桌面版已构建。请保留整个项目目录。'
    } elseif ($Mode -eq 'Browser') {
        & $node src/web/server.ts --open
        if ($LASTEXITCODE -ne 0) { throw '启动失败，请检查本地服务。' }
    }
} finally {
    Pop-Location
}
