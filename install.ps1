<#
.SYNOPSIS
  Installs the claude-instances command on Windows.

.DESCRIPTION
  Puts src\claude-instances.ps1 in %USERPROFILE%\.local\share\claude-instances
  and writes small launchers to %USERPROFILE%\.local\bin (the folder where
  Claude Code's own claude.exe lives, normally already on PATH):
    claude-instances.cmd / claude-instance.cmd   for PowerShell and cmd
    claude-instances     / claude-instance       for Git Bash

  Works from a clone of the repo or straight from the web:
    irm https://raw.githubusercontent.com/ribeirohugo/claude-instances/main/install.ps1 | iex

  Safe to run again to update. Does not create any Claude Code instance.
#>
$ErrorActionPreference = 'Stop'

$repoRaw  = 'https://raw.githubusercontent.com/ribeirohugo/claude-instances'
$ref      = if ($env:CLAUDE_INSTANCES_REF) { $env:CLAUDE_INSTANCES_REF } else { 'main' }
$binDir   = if ($env:CLAUDE_INSTANCE_BIN) { $env:CLAUDE_INSTANCE_BIN } else { Join-Path $env:USERPROFILE '.local\bin' }
$shareDir = Join-Path $env:USERPROFILE '.local\share\claude-instances'
$target   = Join-Path $shareDir 'claude-instances.ps1'

New-Item -ItemType Directory -Force -Path $binDir, $shareDir | Out-Null

$local = if ($PSScriptRoot) { Join-Path $PSScriptRoot 'src\claude-instances.ps1' } else { $null }
if ($local -and (Test-Path -LiteralPath $local)) {
    Copy-Item -LiteralPath $local -Destination $target -Force
} else {
    $url = "$repoRaw/$ref/src/claude-instances.ps1"
    Write-Host "Downloading $url"
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $target
}

$ascii = New-Object Text.ASCIIEncoding

# PowerShell / cmd entry point.
$cmd = "@echo off`r`n" +
       "powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"%USERPROFILE%\.local\share\claude-instances\claude-instances.ps1`" %*`r`n"

# Git Bash entry point (LF line endings required). CLAUDE_INSTANCES_SHELL makes
# 'env' print sh syntax.
$targetFwd = $target -replace '\\', '/'
$sh = "#!/bin/sh`n" +
      "CLAUDE_INSTANCES_SHELL=sh exec powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$targetFwd`" `"`$@`"`n"

# 'claude-instance' (singular) is kept as an alias for 1.0 users.
foreach ($n in @('claude-instances', 'claude-instance')) {
    [IO.File]::WriteAllText((Join-Path $binDir "$n.cmd"), $cmd, $ascii)
    [IO.File]::WriteAllText((Join-Path $binDir $n), $sh, $ascii)
}

# Remove the 1.0 script folder.
$oldShare = Join-Path $env:USERPROFILE '.local\share\claude-instance'
if (Test-Path -LiteralPath $oldShare) { Remove-Item -LiteralPath $oldShare -Recurse -Force }

Write-Host "Installed claude-instances"
Write-Host "  script:   $target"
Write-Host "  commands: claude-instances, claude-instance (in $binDir)"

$onPath = $false
foreach ($p in ($env:PATH -split ';')) {
    if ($p -and ($p.TrimEnd('\') -ieq $binDir.TrimEnd('\'))) { $onPath = $true }
}
if (-not $onPath) {
    Write-Host ''
    Write-Host "Warning: $binDir is not on your PATH. Add it with:"
    Write-Host "  [Environment]::SetEnvironmentVariable('Path', [Environment]::GetEnvironmentVariable('Path','User') + ';$binDir', 'User')"
}

Write-Host ''
Write-Host 'Next: open a new terminal and run'
Write-Host '  claude-instances create work'
