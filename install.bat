@echo off
rem Installs the claude-instances command on Windows, from cmd or with a
rem double-click in Explorer.
rem
rem   install.bat            install, or update to the latest release
rem   install.bat --force    options go to 'claude-instances self install'
rem
rem From cmd, without cloning the repository:
rem   curl -fsSLO https://raw.githubusercontent.com/ribeirohugo/claude-instances/main/install.bat && install.bat
rem
rem It runs install.ps1, which downloads the release for this system, checks
rem its checksum and runs 'claude-instances self install'. The install.ps1
rem next to this file is used when there is one (a clone or a download of the
rem repository), so you run what you can read; otherwise the current one is
rem fetched from GitHub. Set CLAUDE_INSTANCES_VERSION=v0.1.0 first for a given
rem release, and CLAUDE_INSTANCE_BIN for another folder than %USERPROFILE%\.local\bin.
setlocal

rem Double-clicked in Explorer: keep the window open at the end to show the
rem result. Explorer starts cmd.exe /c ""<this file>" " and nothing else ends
rem the command line with quote, space, quote. Delayed expansion keeps
rem characters such as ( ) or & in the path from breaking this line.
setlocal EnableDelayedExpansion
set "TAIL=!cmdcmdline:~-3!"
set "TAIL=!TAIL:"=Q!"
set "PAUSE_AT_END="
if "!TAIL!"=="Q Q" set "PAUSE_AT_END=1"
endlocal & set "PAUSE_AT_END=%PAUSE_AT_END%"

rem Started from PowerShell 7 (e.g. in Windows Terminal), cmd passes on its
rem module path, and Windows PowerShell then can't load its own modules
rem (Get-FileHash, Expand-Archive). Cleared, it uses its default.
set "PSModulePath="
set "PS=powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass"
if exist "%~dp0install.ps1" (
    %PS% -File "%~dp0install.ps1" %*
) else (
    %PS% -Command "[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12; & ([scriptblock]::Create((Invoke-RestMethod -UseBasicParsing 'https://raw.githubusercontent.com/ribeirohugo/claude-instances/main/install.ps1'))) %*"
)
set "CODE=%ERRORLEVEL%"

if not "%CODE%"=="0" echo. & echo Installation failed (exit code %CODE%).
if defined PAUSE_AT_END pause
endlocal & exit /b %CODE%
