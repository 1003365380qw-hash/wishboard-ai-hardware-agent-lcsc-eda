[CmdletBinding()]
param([switch]$Shortcut, [switch]$Smoke, [switch]$LiveAgent, [switch]$Engineering)

$ErrorActionPreference = 'Stop'
if ($LiveAgent -or $Engineering) { $Smoke = $true }
if ($LiveAgent -and $Engineering) { throw 'Run the two integration tests separately.' }
if ($Smoke -and $Shortcut) { throw 'Smoke tests use their own isolated build.' }
$root = Split-Path -Path $PSScriptRoot -Parent
$target = if ($Smoke) { '.local\desktop-test' } else { '.local\desktop' }
$bin = Join-Path $root $target
$cache = Join-Path $root '.local\desktop-sdk'
$exe = Join-Path $bin 'WishBoard.exe'
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path -LiteralPath $csc)) { throw 'Windows x64 and .NET Framework 4.8 are required.' }
if (Get-Process -Name WishBoard -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe }) {
    throw 'Please close this copy of WishBoard before updating it.'
}
[void][IO.Directory]::CreateDirectory($bin)
[void][IO.Directory]::CreateDirectory($cache)
$package = Join-Path $cache 'webview2.nupkg'
if (-not (Test-Path -LiteralPath $package)) {
    Invoke-WebRequest -UseBasicParsing -Uri 'https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/1.0.2592.51/microsoft.web.webview2.1.0.2592.51.nupkg' -OutFile $package
}
if ((Get-FileHash -Algorithm SHA256 -LiteralPath $package).Hash -ne '805C79E05184FAB18C9FE7B8BA820C598399B97ADC1FBF5B0EA490EFAD91D5B8') {
    throw "Unexpected Microsoft.Web.WebView2 package. Check $package"
}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [IO.Compression.ZipFile]::OpenRead($package)
$core = 'Microsoft.Web.WebView2.Core.dll'
$forms = 'Microsoft.Web.WebView2.WinForms.dll'
try {
    foreach ($item in "lib/net462/$core", "lib/net462/$forms", 'runtimes/win-x64/native/WebView2Loader.dll', 'LICENSE.txt') {
        $path = Join-Path $bin ([IO.Path]::GetFileName($item))
        [IO.Compression.ZipFileExtensions]::ExtractToFile($zip.GetEntry($item), $path, $true)
    }
} finally { $zip.Dispose() }

$options = @('/nologo','/target:winexe','/platform:x64','/optimize+','/codepage:65001',
    '/reference:System.Windows.Forms.dll','/reference:System.Drawing.dll',
    "/reference:$bin\$core","/reference:$bin\$forms","/out:$exe",
    "/win32manifest:$PSScriptRoot\app.manifest","/win32icon:$PSScriptRoot\WishBoard.ico",
    "$PSScriptRoot\Program.cs")
if ($Smoke) { $options += '/define:SMOKE', "$PSScriptRoot\Smoke.cs" }
& $csc @options
if ($LASTEXITCODE -ne 0) { throw 'WishBoard desktop build failed.' }
Write-Output $exe
if ($Shortcut) {
    $desktop = [Environment]::GetFolderPath('DesktopDirectory')
    $link = Join-Path $desktop 'WishBoard AI 工作站.lnk'
    $shell = New-Object -ComObject WScript.Shell
    $shortcutFile = $shell.CreateShortcut($link)
    if ($shortcutFile.TargetPath -and $shortcutFile.TargetPath -ne $exe) { throw "Different shortcut already exists at $link" }
    $shortcutFile.TargetPath = $exe
    $shortcutFile.WorkingDirectory = $root
    $shortcutFile.Description = 'WishBoard 愿板 · AI Agent 工作站'
    $shortcutFile.IconLocation = "$exe,0"
    $shortcutFile.WindowStyle = 1
    $shortcutFile.Save()
    Write-Output $link
}
if ($Smoke) {
    $testMode = if ($LiveAgent) { '--live-agent' } elseif ($Engineering) { '--engineering' } else { '--smoke' }
    $process = Start-Process -FilePath $exe -WorkingDirectory $root -WindowStyle Hidden -ArgumentList $testMode -PassThru
    if (-not $process.WaitForExit(580000)) { throw 'Desktop test timed out.' }
    Get-Content -LiteralPath (Join-Path $bin 'smoke.txt') -Encoding utf8
    if ($process.ExitCode -ne 0) { throw 'Desktop smoke test failed.' }
}
