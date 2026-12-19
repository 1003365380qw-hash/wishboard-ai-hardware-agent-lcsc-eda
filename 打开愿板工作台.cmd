@echo off
setlocal
chcp 65001 >nul
pushd "%~dp0" || exit /b 1
if exist ".local\desktop\WishBoard.exe" (
  start "" ".local\desktop\WishBoard.exe"
  popd
  exit /b
)
title WishBoard
set "WB_NODE=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe"
if not exist "%WB_NODE%" set "WB_NODE=node.exe"
if not defined WISHBOARD_CODEX_BIN (
  for /d %%D in ("%LOCALAPPDATA%\OpenAI\Codex\bin\*") do if exist "%%~fD\codex.exe" set "WISHBOARD_CODEX_BIN=%%~fD\codex.exe"
)
"%WB_NODE%" src\web\server.ts --open
set "WB_EXIT=%ERRORLEVEL%"
if not "%WB_EXIT%"=="0" (
  echo WishBoard requires Node.js 24 or newer. See README.md.
  pause
)
popd
exit /b %WB_EXIT%
