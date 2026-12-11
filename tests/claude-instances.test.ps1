# Tests for src/claude-instances.ps1 (Windows).
#
# Every test runs the real script in a child PowerShell with a throwaway
# USERPROFILE, and a fake 'claude.cmd' first on PATH that prints the
# environment it was started with. Nothing outside the temporary folder is
# read or written. The child uses the same PowerShell as this script, so run
# it with both to cover Windows PowerShell 5.1 and PowerShell 7+:
#
#   pwsh -NoProfile -File tests/claude-instances.test.ps1
#   powershell -NoProfile -ExecutionPolicy Bypass -File tests/claude-instances.test.ps1
#
# Keep this file ASCII-only: Windows PowerShell 5.1 reads BOM-less files as ANSI.

$ErrorActionPreference = 'Stop'

$Root = Split-Path -Parent $PSScriptRoot
$Cli = Join-Path $Root 'src\claude-instances.ps1'
$Engine = (Get-Process -Id $PID).Path

$script:Passed = 0
$script:FailedNames = @()

# ---- harness ---------------------------------------------------------------

$SavedEnv = @{}
foreach ($v in 'USERPROFILE', 'PATH', 'CLAUDE_INSTANCE_BIN', 'CLAUDE_INSTANCES_DIR', 'CLAUDE_CONFIG_DIR', 'CLAUDE_INSTANCE', 'CLAUDE_INSTANCES_SHELL') {
    $SavedEnv[$v] = [Environment]::GetEnvironmentVariable($v)
}

function Set-EnvVar([string]$Name, $Value) {
    [Environment]::SetEnvironmentVariable($Name, $Value)
}

function Initialize-Sandbox {
    $script:T = Join-Path ([IO.Path]::GetTempPath()) ('ci-test-' + [guid]::NewGuid().ToString('N').Substring(0, 10))
    $script:HomeDir = Join-Path $T 'home'
    $script:Bin = Join-Path $T 'bin'
    $script:IDir = Join-Path $HomeDir '.claude-instances'
    $fake = Join-Path $T 'fakebin'
    New-Item -ItemType Directory -Force -Path $HomeDir, $fake | Out-Null
    $cmd = @(
        '@echo off',
        'if defined CLAUDE_CONFIG_DIR (echo CLAUDE_CONFIG_DIR=%CLAUDE_CONFIG_DIR%) else (echo CLAUDE_CONFIG_DIR=^<unset^>)',
        'if defined CLAUDE_INSTANCE (echo CLAUDE_INSTANCE=%CLAUDE_INSTANCE%) else (echo CLAUDE_INSTANCE=^<unset^>)',
        'echo ARGS=%*'
    ) -join "`r`n"
    [IO.File]::WriteAllText((Join-Path $fake 'claude.cmd'), $cmd + "`r`n")
    foreach ($v in 'CLAUDE_INSTANCES_DIR', 'CLAUDE_CONFIG_DIR', 'CLAUDE_INSTANCE', 'CLAUDE_INSTANCES_SHELL') { Set-EnvVar $v $null }
    Set-EnvVar 'USERPROFILE' $HomeDir
    Set-EnvVar 'CLAUDE_INSTANCE_BIN' $Bin
    Set-EnvVar 'PATH' "$fake;$Bin;$($SavedEnv['PATH'])"
}

function Clear-Sandbox {
    foreach ($v in $SavedEnv.Keys) { Set-EnvVar $v $SavedEnv[$v] }
    if (Test-Path -LiteralPath $T) { Remove-Item -LiteralPath $T -Recurse -Force }
}

# Runs the CLI; returns .Code, .Out (stdout) and .Err (stderr).
function Invoke-Cli {
    param([string[]]$CliArgs = @(), [string]$InputText)
    $eap = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        if ($PSBoundParameters.ContainsKey('InputText')) {
            $all = $InputText | & $Engine -NoProfile -ExecutionPolicy Bypass -File $Cli @CliArgs 2>&1
        } else {
            $all = & $Engine -NoProfile -NonInteractive -ExecutionPolicy Bypass -File $Cli @CliArgs 2>&1
        }
        $code = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $eap
    }
    $isErr = { $_ -is [Management.Automation.ErrorRecord] }
    [pscustomobject]@{
        Code = $code
        Out  = (@($all | Where-Object { -not (& $isErr) } | ForEach-Object { "$_" }) -join "`n")
        Err  = (@($all | Where-Object $isErr | ForEach-Object { "$_" }) -join "`n")
    }
}

function Invoke-Instances { Invoke-Cli -CliArgs ([string[]]$args) }

function Add-Failure([string]$Message) { $script:Errors += $Message }

function Assert-Ok($r) { if ($r.Code -ne 0) { Add-Failure "expected exit code 0, got $($r.Code) (stderr: $($r.Err))" } }
function Assert-Fails($r) { if ($r.Code -ne 1) { Add-Failure "expected exit code 1, got $($r.Code) (stdout: $($r.Out))" } }
function Assert-Contains([string]$Text, [string]$Part) {
    if (-not $Text.Contains($Part)) { Add-Failure "expected '$Part' in: $Text" }
}
function Assert-NotContains([string]$Text, [string]$Part) {
    if ($Text.Contains($Part)) { Add-Failure "did not expect '$Part' in: $Text" }
}
function Assert-Exists([string]$Path) { if (-not (Test-Path -LiteralPath $Path)) { Add-Failure "missing $Path" } }
function Assert-Missing([string]$Path) { if (Test-Path -LiteralPath $Path) { Add-Failure "should not exist: $Path" } }
function Read-Text([string]$Path) { [IO.File]::ReadAllText($Path) }

function It([string]$Name, [scriptblock]$Body) {
    $script:Errors = @()
    Initialize-Sandbox
    try { & $Body } catch { Add-Failure "threw: $_" } finally { Clear-Sandbox }
    if ($script:Errors.Count -eq 0) {
        $script:Passed++
        Write-Host "ok    $Name"
    } else {
        $script:FailedNames += $Name
        Write-Host "FAIL  $Name"
        foreach ($e in $script:Errors) { Write-Host "      $e" }
    }
}

# ---- tests: basics -----------------------------------------------------------

It 'version matches the sh script' {
    $r = Invoke-Instances version
    Assert-Ok $r
    $sh = [regex]::Match((Read-Text (Join-Path $Root 'src\claude-instances.sh')), '(?m)^VERSION=(\S+)').Groups[1].Value
    Assert-Contains $r.Out "claude-instances $sh"
}

It 'help is shown with no command' {
    Assert-Contains (Invoke-Instances help).Out 'Usage:'
    Assert-Contains (Invoke-Instances).Out 'Usage:'
}

It 'unknown commands fail' {
    $r = Invoke-Instances frobnicate
    Assert-Fails $r
    Assert-Contains $r.Err "unknown command 'frobnicate'"
}

# ---- tests: create ---------------------------------------------------------

It 'create writes marked launchers, a tagged folder and the badge' {
    $r = Invoke-Instances create work
    Assert-Ok $r
    Assert-Contains $r.Out "Created instance 'work'"
    $cmd = Join-Path $Bin 'claude-work.cmd'
    $sh = Join-Path $Bin 'claude-work'
    Assert-Exists $cmd
    Assert-Exists $sh
    Assert-Contains (Read-Text $cmd) "rem claude-instance-managed`r`n"
    Assert-Contains (Read-Text $sh) "# claude-instance-managed`n"
    Assert-NotContains (Read-Text $sh) "`r"
    Assert-Contains (Read-Text $cmd) 'set "CLAUDE_CONFIG_DIR=%USERPROFILE%\.claude-instances\work"'
    Assert-Contains (Read-Text (Join-Path $IDir 'work\.claude-instance')) 'work'
    $s = Read-Text (Join-Path $IDir 'work\settings.json')
    Assert-Contains $s '"echo claude-work"'
    Assert-Contains $s '"Claude Code instance: work"'
}

It 'the cmd launcher starts claude with the instance config' {
    Invoke-Instances create work | Out-Null
    $out = (& cmd.exe /d /c (Join-Path $Bin 'claude-work.cmd') -c --model opus) -join "`n"
    Assert-Contains $out "CLAUDE_CONFIG_DIR=$IDir\work"
    Assert-Contains $out 'CLAUDE_INSTANCE=work'
    Assert-Contains $out 'ARGS=-c --model opus'
}

It 'create --no-badge leaves settings.json alone' {
    Assert-Ok (Invoke-Instances create work --no-badge)
    Assert-Missing (Join-Path $IDir 'work\settings.json')
}

It 'the badge keeps the user own status line and settings' {
    New-Item -ItemType Directory -Force -Path (Join-Path $IDir 'work') | Out-Null
    $f = Join-Path $IDir 'work\settings.json'
    [IO.File]::WriteAllText($f, "{`r`n  `"statusLine`": { `"type`": `"command`", `"command`": `"my-line`" },`r`n  `"model`": `"opus`"`r`n}`r`n")
    Assert-Ok (Invoke-Instances create work)
    $s = Read-Text $f
    Assert-Contains $s '"my-line"'
    Assert-NotContains $s '"echo claude-work"'
    Assert-Contains $s '"Claude Code instance: work"'
    Assert-Contains $s '"model": "opus"'
}

It 'create refuses an existing instance unless --force' {
    Invoke-Instances create work | Out-Null
    $r = Invoke-Instances create work
    Assert-Fails $r
    Assert-Contains $r.Err 'already exists'
    Assert-Ok (Invoke-Instances create work --force)
}

It 'CLAUDE_INSTANCES_DIR moves the config folders' {
    $elsewhere = Join-Path $T 'elsewhere'
    Set-EnvVar 'CLAUDE_INSTANCES_DIR' $elsewhere
    Assert-Ok (Invoke-Instances create work)
    Assert-Exists (Join-Path $elsewhere 'work\.claude-instance')
    Assert-Missing (Join-Path $IDir 'work')
    Assert-Contains (Read-Text (Join-Path $Bin 'claude-work.cmd')) "CLAUDE_CONFIG_DIR=$elsewhere\work"
}

# ---- tests: security: names, unmanaged files, main, logins -----------------

It 'security: unsafe and reserved names are refused' {
    foreach ($n in @('..\evil', '../evil', 'a\b', 'Work', 'a b', 'a&calc', '$(1)', '.hidden', 'main', 'code', 'instance', 'instances')) {
        $r = Invoke-Instances create $n
        if ($r.Code -eq 0) { Add-Failure "name '$n' was accepted" }
    }
    $extra = @(Get-ChildItem -LiteralPath $T -Force | Where-Object { $_.Name -notin 'home', 'fakebin' })
    if ($extra.Count) { Add-Failure "created outside the sandbox: $($extra.Name -join ', ')" }
    Assert-Missing $Bin
    Assert-Missing $IDir
}

It 'security: option-like names are refused' {
    $r = Invoke-Instances create -rf
    Assert-Fails $r
    Assert-Contains $r.Err "unknown option '-rf'"
}

It 'security: create never replaces a launcher it did not write' {
    New-Item -ItemType Directory -Force -Path $Bin | Out-Null
    $f = Join-Path $Bin 'claude-foo.cmd'
    [IO.File]::WriteAllText($f, "@echo mine`r`n")
    $r = Invoke-Instances create foo
    Assert-Fails $r
    Assert-Contains $r.Err 'was not created by claude-instances'
    if ((Read-Text $f) -ne "@echo mine`r`n") { Add-Failure 'foreign file was changed' }
}

It 'security: ls only lists marked launchers with valid names' {
    New-Item -ItemType Directory -Force -Path $Bin | Out-Null
    [IO.File]::WriteAllText((Join-Path $Bin 'claude-foo.cmd'), "@echo mine`r`n")
    [IO.File]::WriteAllText((Join-Path $Bin 'claude-code.cmd'), "@echo off`r`nrem claude-instance-managed`r`n")
    Invoke-Instances create work | Out-Null
    $r = Invoke-Instances ls -q
    Assert-Ok $r
    if ($r.Out -ne 'work') { Add-Failure "expected only 'work', got: $($r.Out)" }
}

It 'security: rm never removes a launcher it did not write' {
    New-Item -ItemType Directory -Force -Path $Bin | Out-Null
    $f = Join-Path $Bin 'claude-foo.cmd'
    [IO.File]::WriteAllText($f, "@echo mine`r`n")
    Assert-Fails (Invoke-Instances rm foo --yes)
    Assert-Exists $f
}

It 'security: main (~\.claude) is never created, renamed or removed' {
    $main = Join-Path $HomeDir '.claude'
    New-Item -ItemType Directory -Force -Path $main | Out-Null
    [IO.File]::WriteAllText((Join-Path $main 'CLAUDE.md'), 'keep')
    Assert-Fails (Invoke-Instances create main)
    $r = Invoke-Instances rm main --purge --yes
    Assert-Fails $r
    Assert-Contains $r.Err 'does not remove it'
    $r = Invoke-Instances rename main other
    Assert-Fails $r
    Assert-Contains $r.Err 'does not rename it'
    Assert-Ok (Invoke-Instances prune --yes)
    if ((Read-Text (Join-Path $main 'CLAUDE.md')) -ne 'keep') { Add-Failure '~\.claude was changed' }
    Assert-Missing (Join-Path $Bin 'claude-main.cmd')
}

It 'security: prune only deletes tagged config folders' {
    New-Item -ItemType Directory -Force -Path (Join-Path $IDir 'not-ours') | Out-Null
    [IO.File]::WriteAllText((Join-Path $IDir 'not-ours\file'), 'data')
    Invoke-Instances create work | Out-Null
    Invoke-Instances rm work | Out-Null
    $r = Invoke-Instances prune --yes
    Assert-Ok $r
    Assert-Contains $r.Out "Deleted $IDir\work"
    Assert-Missing (Join-Path $IDir 'work')
    Assert-Exists (Join-Path $IDir 'not-ours\file')
}

It 'security: --copy-config never copies logins or history' {
    $main = Join-Path $HomeDir '.claude'
    New-Item -ItemType Directory -Force -Path (Join-Path $main 'skills\s1') | Out-Null
    [IO.File]::WriteAllText((Join-Path $main 'CLAUDE.md'), 'mine')
    [IO.File]::WriteAllText((Join-Path $main 'skills\s1\SKILL.md'), 'skill')
    [IO.File]::WriteAllText((Join-Path $main '.credentials.json'), '{"claudeAiOauth":{}}')
    [IO.File]::WriteAllText((Join-Path $main 'history.jsonl'), '{}')
    [IO.File]::WriteAllText((Join-Path $HomeDir '.claude.json'), '{"oauthAccount":{"emailAddress":"me@example.com"}}')
    Assert-Ok (Invoke-Instances create work --copy-config)
    Assert-Exists (Join-Path $IDir 'work\CLAUDE.md')
    Assert-Exists (Join-Path $IDir 'work\skills\s1\SKILL.md')
    Assert-Missing (Join-Path $IDir 'work\.credentials.json')
    Assert-Missing (Join-Path $IDir 'work\history.jsonl')
    Assert-Missing (Join-Path $IDir 'work\.claude.json')
}

It 'security: clone never copies logins or history' {
    Invoke-Instances create work | Out-Null
    [IO.File]::WriteAllText((Join-Path $IDir 'work\.credentials.json'), '{"claudeAiOauth":{}}')
    [IO.File]::WriteAllText((Join-Path $IDir 'work\.claude.json'), '{"oauthAccount":{"emailAddress":"me@example.com"}}')
    [IO.File]::WriteAllText((Join-Path $IDir 'work\CLAUDE.md'), 'rules')
    Assert-Ok (Invoke-Instances clone work copy)
    Assert-Exists (Join-Path $IDir 'copy\CLAUDE.md')
    Assert-Missing (Join-Path $IDir 'copy\.credentials.json')
    Assert-Missing (Join-Path $IDir 'copy\.claude.json')
    $s = Read-Text (Join-Path $IDir 'copy\settings.json')
    Assert-Contains $s '"echo claude-copy"'
    Assert-NotContains $s '"echo claude-work"'
}

It 'clone fails when the source does not exist' {
    $r = Invoke-Instances clone nope copy
    Assert-Fails $r
    Assert-Contains $r.Err 'source config folder not found'
    Assert-Missing (Join-Path $Bin 'claude-copy.cmd')
}

# ---- tests: ls / inspect / run / env ---------------------------------------

It 'ls shows main first and each account' {
    [IO.File]::WriteAllText((Join-Path $HomeDir '.claude.json'), '{"oauthAccount":{"emailAddress":"main@example.com"}}')
    $r = Invoke-Instances ls
    Assert-Ok $r
    Assert-Contains $r.Out 'main@example.com'
    Assert-Contains $r.Out 'No instances yet'
    Invoke-Instances create work | Out-Null
    [IO.File]::WriteAllText((Join-Path $IDir 'work\.claude.json'), '{"oauthAccount":{"emailAddress":"work@example.com"}}')
    $r = Invoke-Instances ls
    Assert-Contains $r.Out 'claude-work'
    Assert-Contains $r.Out 'work@example.com'
    Assert-Contains ($r.Out -split "`n")[1] 'main'
}

It 'ls -a shows config folders of removed instances' {
    Invoke-Instances create work | Out-Null
    Invoke-Instances create home | Out-Null
    Invoke-Instances rm home | Out-Null
    $r = Invoke-Instances ls -q
    if ($r.Out -ne 'work') { Add-Failure "expected 'work', got: $($r.Out)" }
    Assert-Contains (Invoke-Instances ls -aq).Out 'home'
    Assert-Contains (Invoke-Instances ls -a).Out '(removed)'
}

It 'inspect --json prints valid JSON' {
    Invoke-Instances create work | Out-Null
    [IO.File]::WriteAllText((Join-Path $IDir 'work\.claude.json'), '{"oauthAccount":{"emailAddress":"work@example.com","organizationName":"Acme"}}')
    $r = Invoke-Instances inspect work --json
    Assert-Ok $r
    $j = $r.Out | ConvertFrom-Json
    if ($j.name -ne 'work') { Add-Failure "name: $($j.name)" }
    if ($j.command -ne 'claude-work') { Add-Failure "command: $($j.command)" }
    if ($j.main -ne $false) { Add-Failure "main: $($j.main)" }
    if ($j.account -ne 'work@example.com') { Add-Failure "account: $($j.account)" }
    if ($j.org -ne 'Acme') { Add-Failure "org: $($j.org)" }
    if (@($j.launchers).Count -ne 2) { Add-Failure "launchers: $($j.launchers)" }
    $m = (Invoke-Instances inspect main --json).Out | ConvertFrom-Json
    if ($m.main -ne $true) { Add-Failure "main: $($m.main)" }
    Assert-Fails (Invoke-Instances inspect nope)
}

It 'run sets the instance config; run main unsets it' {
    Invoke-Instances create work | Out-Null
    $r = Invoke-Instances run work -- -p hello
    Assert-Ok $r
    Assert-Contains $r.Out "CLAUDE_CONFIG_DIR=$IDir\work"
    Assert-Contains $r.Out 'CLAUDE_INSTANCE=work'
    Assert-Contains $r.Out 'ARGS=-p hello'
    Set-EnvVar 'CLAUDE_CONFIG_DIR' 'C:\somewhere'
    Set-EnvVar 'CLAUDE_INSTANCE' 'x'
    $r = Invoke-Instances run main -c
    Assert-Ok $r
    Assert-Contains $r.Out 'CLAUDE_CONFIG_DIR=<unset>'
    Assert-Contains $r.Out 'CLAUDE_INSTANCE=<unset>'
    Assert-Fails (Invoke-Instances run nope)
}

It 'env prints the lines for each shell' {
    Invoke-Instances create work | Out-Null
    Assert-Contains (Invoke-Instances env work).Out "`$env:CLAUDE_CONFIG_DIR = '$IDir\work'; `$env:CLAUDE_INSTANCE = 'work'"
    Assert-Contains (Invoke-Instances env work --shell cmd).Out "set `"CLAUDE_CONFIG_DIR=$IDir\work`""
    Assert-Contains (Invoke-Instances env work --shell sh).Out "export CLAUDE_CONFIG_DIR='$($IDir -replace '\\', '/')/work'"
    Assert-Contains (Invoke-Instances env main).Out 'Remove-Item Env:\CLAUDE_CONFIG_DIR'
    Assert-Fails (Invoke-Instances env work --shell fish)
}

# ---- tests: rename / rm / prune --------------------------------------------

It 'rename moves the launchers, folder, tag and badge' {
    Invoke-Instances create work | Out-Null
    [IO.File]::WriteAllText((Join-Path $IDir 'work\CLAUDE.md'), 'rules')
    Assert-Ok (Invoke-Instances rename work job)
    Assert-Missing (Join-Path $Bin 'claude-work.cmd')
    Assert-Missing (Join-Path $Bin 'claude-work')
    Assert-Missing (Join-Path $IDir 'work')
    Assert-Exists (Join-Path $Bin 'claude-job.cmd')
    Assert-Exists (Join-Path $IDir 'job\CLAUDE.md')
    Assert-Contains (Read-Text (Join-Path $IDir 'job\.claude-instance')) 'job'
    Assert-Contains (Read-Text (Join-Path $IDir 'job\settings.json')) '"echo claude-job"'
}

It 'rename refuses to overwrite another instance' {
    Invoke-Instances create work | Out-Null
    Invoke-Instances create job | Out-Null
    $r = Invoke-Instances rename work job
    Assert-Fails $r
    Assert-Contains $r.Err 'already exists'
    Assert-Exists (Join-Path $Bin 'claude-work.cmd')
}

It 'rm keeps the config folder' {
    Invoke-Instances create work | Out-Null
    $r = Invoke-Instances rm work
    Assert-Ok $r
    Assert-Missing (Join-Path $Bin 'claude-work.cmd')
    Assert-Missing (Join-Path $Bin 'claude-work')
    Assert-Exists (Join-Path $IDir 'work')
    Assert-Contains $r.Out 'Kept config folder'
}

It 'rm --purge asks for the name unless --yes' {
    Invoke-Instances create work | Out-Null
    Assert-Ok (Invoke-Cli -CliArgs rm, work, --purge -InputText 'nope')
    Assert-Exists (Join-Path $IDir 'work')
    Invoke-Instances create work2 | Out-Null
    Assert-Ok (Invoke-Cli -CliArgs rm, work2, --purge -InputText 'work2')
    Assert-Missing (Join-Path $IDir 'work2')
    Invoke-Instances create work3 | Out-Null
    Assert-Ok (Invoke-Instances rm work3 --purge --yes)
    Assert-Missing (Join-Path $IDir 'work3')
}

It 'rm checks every name before removing any' {
    Invoke-Instances create work | Out-Null
    Assert-Fails (Invoke-Instances rm work nope --yes)
    Assert-Exists (Join-Path $Bin 'claude-work.cmd')
}

It 'prune asks for confirmation unless --yes' {
    Invoke-Instances create work | Out-Null
    Invoke-Instances rm work | Out-Null
    $r = Invoke-Cli -CliArgs prune -InputText 'no'
    Assert-Fails $r
    Assert-Contains $r.Err 'aborted, nothing deleted'
    Assert-Exists (Join-Path $IDir 'work')
    Assert-Ok (Invoke-Cli -CliArgs prune -InputText 'yes')
    Assert-Missing (Join-Path $IDir 'work')
    Assert-Contains (Invoke-Instances prune).Out 'Nothing to prune.'
}

# ---- summary -----------------------------------------------------------------

Write-Host ''
Write-Host "$($script:Passed) passed, $($script:FailedNames.Count) failed ($($PSVersionTable.PSEdition) $($PSVersionTable.PSVersion))"
if ($script:FailedNames.Count -gt 0) {
    Write-Host 'Failed:'
    foreach ($n in $script:FailedNames) { Write-Host "  - $n" }
    exit 1
}
# Explicit: the last child run's $LASTEXITCODE must not become this script's.
exit 0
