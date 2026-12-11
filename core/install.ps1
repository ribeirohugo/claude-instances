<#
.SYNOPSIS
  Installs the claude-instances command (the Go build) on Windows.

.DESCRIPTION
  Downloads the release for this system, checks its checksum and runs
  'claude-instances self install', which puts claude-instances.exe in
  %USERPROFILE%\.local\bin unless the same or a newer version is installed
  already. It replaces the earlier PowerShell script version. Safe to run
  again to update.

    irm https://raw.githubusercontent.com/ribeirohugo/claude-instances/main/core/install.ps1 | iex

  Set $env:CLAUDE_INSTANCES_VERSION = 'v0.1.0' for a given release (default: latest).
#>
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$repo    = 'ribeirohugo/claude-instances'
$version = if ($env:CLAUDE_INSTANCES_VERSION) { $env:CLAUDE_INSTANCES_VERSION } else { 'latest' }
$arch    = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'arm64' } else { 'amd64' }
$base    = if ($version -eq 'latest') { "https://github.com/$repo/releases/latest/download" }
           else { "https://github.com/$repo/releases/download/$version" }
$archive = "claude-instances_windows_$arch.zip"

$tmp = Join-Path ([IO.Path]::GetTempPath()) ("claude-instances-" + [Guid]::NewGuid())
New-Item -ItemType Directory -Path $tmp | Out-Null
try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    Write-Host "Downloading $base/$archive"
    Invoke-WebRequest -UseBasicParsing -Uri "$base/$archive" -OutFile (Join-Path $tmp $archive)
    Invoke-WebRequest -UseBasicParsing -Uri "$base/checksums.txt" -OutFile (Join-Path $tmp 'checksums.txt')

    $line = Get-Content (Join-Path $tmp 'checksums.txt') | Where-Object { $_ -match " $([regex]::Escape($archive))$" } | Select-Object -First 1
    $want = if ($line) { ($line -split ' ')[0] } else { '' }
    $got  = (Get-FileHash -Algorithm SHA256 (Join-Path $tmp $archive)).Hash
    if (-not $want -or $want -ne $got.ToLower()) {
        throw "Checksum mismatch for $archive; nothing installed."
    }

    Expand-Archive -Path (Join-Path $tmp $archive) -DestinationPath $tmp -Force
    & (Join-Path $tmp 'claude-instances.exe') self install @args
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    Write-Host ''
    Write-Host 'Next: open a new terminal and run'
    Write-Host '  claude-instances create work'
} finally {
    Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
}
