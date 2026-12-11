# claude-instances: create and manage independent Claude Code instances (Windows).
#
# Each instance gets its own command (claude-<name>) and its own config folder
# (%USERPROFILE%\.claude-instances\<name>): separate login, settings, history,
# MCP servers, plugins and memory. Works in Windows PowerShell 5.1 and 7+.
# Keep this file ASCII-only: Windows PowerShell 5.1 reads BOM-less files as ANSI.

$ErrorActionPreference = 'Stop'

$Version   = '1.3.0'
$Marker    = 'claude-instance-managed'
$MarkerRe  = '^(#|rem) claude-instance-managed$'
$TagFile   = '.claude-instance'
$HomeDir   = $env:USERPROFILE
$BinDir    = if ($env:CLAUDE_INSTANCE_BIN) { $env:CLAUDE_INSTANCE_BIN } else { Join-Path $HomeDir '.local\bin' }
$MainCfg   = Join-Path $HomeDir '.claude'
# Claude Code keeps the main config's state file next to the folder, not in it.
$MainState = Join-Path $HomeDir '.claude.json'
# The original Claude Code ('claude', ~\.claude). Listed and inspected like an
# instance, but never created, renamed or removed by this tool.
$MainName  = 'main'
# All instance config folders live here, one per instance.
$InstancesDir = if ($env:CLAUDE_INSTANCES_DIR) { $env:CLAUDE_INSTANCES_DIR } else { Join-Path $HomeDir '.claude-instances' }
$CopyItems = @('CLAUDE.md', 'settings.json', 'keybindings.json', 'skills', 'agents', 'commands')
$Reserved  = @('instance', 'instances', 'code', $MainName)

function Show-Help {
@"
claude-instances $Version - manage independent Claude Code instances

Usage:
  claude-instances <command> [options]

Commands:
  create <name>         Create the command 'claude-<name>'
                        (config: ~\.claude-instances\<name>)
      --copy-config       copy CLAUDE.md, settings, keybindings, skills, agents,
                          commands from your main ~\.claude
      --from <name>       copy the same items from another instance instead
      --force             rewrite the launcher if it already exists
      --no-badge          do not show the instance name in Claude Code
  ls                    List instances (the first row, 'main', is your original
                        'claude' with ~\.claude; it is never changed or removed)
      -a, --all           also show config folders left behind by 'rm'
      -q, --quiet         print names only (without 'main')
  run <name> [args]     Start an instance ('main' runs plain claude);
                        extra args go to claude
  inspect <name>        Show details: command, config, account, size, last use
      --json              print as JSON
  rename <old> <new>    Rename an instance (moves its config folder)
  clone <src> <new>     Create <new> with the config of <src> (no login/history)
  rm <name>...          Remove instance commands; config folders are kept unless
      --purge             also delete its config folder (login, history, settings)
      -y, --yes           do not ask for confirmation
  prune                 Delete config folders of removed instances
      -y, --yes           do not ask for confirmation
  env <name>            Print the line that points 'claude' in this shell at
                        an instance, e.g.: claude-instances env work | iex
                        ('env main' points it back at ~\.claude)
      -u, --unset         print the line that undoes it
      --shell <s>         powershell (default), cmd or sh
  help | version

Aliases: add/new = create, list/ps = ls, remove = rm, start = run, mv = rename

Names: lowercase letters, digits and dashes, e.g. work, personal, client-a.
Logins and history are never copied. Set CLAUDE_INSTANCES_DIR to keep the
config folders somewhere other than ~\.claude-instances.
"@
}

function Stop-WithError([string]$Message) {
    [Console]::Error.WriteLine("claude-instances: $Message")
    exit 1
}

function Test-Main([string]$Name) { $Name -ceq $MainName }

function Assert-Name([string]$Name) {
    if (-not $Name) { Stop-WithError 'missing instance name (see: claude-instances help)' }
    if ($Name -cnotmatch '^[a-z0-9][a-z0-9-]*$') {
        Stop-WithError "invalid name '$Name': use lowercase letters, digits and dashes"
    }
    if (Test-Main $Name) { Stop-WithError "'$MainName' is your main Claude Code ('claude', ~\.claude), pick another name" }
    if ($Reserved -contains $Name) { Stop-WithError "'$Name' is reserved, pick another name" }
}

# The main Claude Code is not managed by this tool: refuse to change it.
function Assert-NotMain([string]$Name, [string]$Action) {
    if (Test-Main $Name) {
        Stop-WithError "'$MainName' is your main Claude Code ('claude', ~\.claude); claude-instances does not $Action it"
    }
}

function Get-ConfigDir([string]$Name) { Join-Path $InstancesDir $Name }
function Get-CmdLauncher([string]$Name) { Join-Path $BinDir "claude-$Name.cmd" }
function Get-ShLauncher([string]$Name) { Join-Path $BinDir "claude-$Name" }

function Test-Managed([string]$Path) {
    (Test-Path -LiteralPath $Path -PathType Leaf) -and
        [bool](Select-String -LiteralPath $Path -Pattern $MarkerRe -Quiet)
}

function Test-Instance([string]$Name) {
    (Test-Managed (Get-CmdLauncher $Name)) -or (Test-Managed (Get-ShLauncher $Name))
}

function Assert-Instance([string]$Name) {
    Assert-Name $Name
    if (-not (Test-Instance $Name)) { Stop-WithError "no instance named '$Name' (see: claude-instances ls)" }
}

function Write-TextFile([string]$Path, [string]$Text, [string]$Eol) {
    $normalized = ($Text -replace "`r`n", "`n") -replace "`n", $Eol
    [IO.File]::WriteAllText($Path, $normalized, (New-Object Text.ASCIIEncoding))
}

function Test-OnPath([string]$Dir) {
    $full = [IO.Path]::GetFullPath($Dir).TrimEnd('\')
    foreach ($p in ($env:PATH -split ';')) {
        if (-not $p) { continue }
        # A PATH entry that is not a valid path cannot be the bin folder: skip it.
        try { if ([IO.Path]::GetFullPath($p).TrimEnd('\') -ieq $full) { return $true } } catch { continue }
    }
    return $false
}

function Confirm-Action([string]$Prompt, [string]$Expected) {
    $answer = Read-Host $Prompt
    return ($answer -ceq $Expected)
}

# Marks a config folder as belonging to this tool, so 'prune' never touches
# folders that something else put in ~\.claude-instances.
function Set-Tag([string]$Name) {
    $cfg = Get-ConfigDir $Name
    New-Item -ItemType Directory -Force -Path $cfg | Out-Null
    Write-TextFile (Join-Path $cfg $TagFile) "$Name`n" "`n"
}

function Write-Launchers([string]$Name) {
    New-Item -ItemType Directory -Force -Path $BinDir | Out-Null
    $cfg = Get-ConfigDir $Name
    $cfgFwd = $cfg -replace '\\', '/'
    # Under the profile folder the cmd launcher uses %USERPROFILE%.
    $cfgCmd = if ($cfg.StartsWith($HomeDir + '\', [StringComparison]::OrdinalIgnoreCase)) {
        '%USERPROFILE%' + $cfg.Substring($HomeDir.Length)
    } else { $cfg }

    # PowerShell / cmd launcher. 'claude' is resolved from PATH at run time,
    # so the launcher keeps working when Claude Code updates.
    $cmd = @"
@echo off
rem $Marker
rem Claude Code instance '$Name'. Manage with: claude-instances
set "CLAUDE_CONFIG_DIR=$cfgCmd"
set "CLAUDE_INSTANCE=$Name"
claude %*
"@
    Write-TextFile (Get-CmdLauncher $Name) $cmd "`r`n"

    # Git Bash launcher (LF line endings required).
    $sh = @"
#!/bin/sh
# $Marker
# Claude Code instance '$Name'. Manage with: claude-instances
CLAUDE_INSTANCE=$Name CLAUDE_CONFIG_DIR="$cfgFwd" exec claude "`$@"
"@
    Write-TextFile (Get-ShLauncher $Name) $sh "`n"
}

function Copy-Config([string]$Source, [string]$Dest) {
    if (-not (Test-Path -LiteralPath $Source -PathType Container)) {
        Stop-WithError "source config folder not found: $Source"
    }
    New-Item -ItemType Directory -Force -Path $Dest | Out-Null
    foreach ($item in $CopyItems) {
        $src = Join-Path $Source $item
        if (-not (Test-Path -LiteralPath $src)) { continue }
        $dst = Join-Path $Dest $item
        if (Test-Path -LiteralPath $src -PathType Container) {
            New-Item -ItemType Directory -Force -Path $dst | Out-Null
            Copy-Item -Path (Join-Path $src '*') -Destination $dst -Recurse -Force
        } else {
            Copy-Item -LiteralPath $src -Destination $dst -Force
        }
        Write-Host "  copied $item"
    }
}

# ---- name badge -------------------------------------------------------------
# Shows the instance name inside Claude Code: in the status line and as a
# message on the startup screen. Written into the instance's settings.json
# only for keys that are not set yet, so a user's own status line is kept.
# 'echo claude-<name>' works in both shells Claude Code may use for the
# status line on Windows: Git Bash and PowerShell.

function Get-BadgeStatus([string]$Name) { '"statusLine": { "type": "command", "command": "echo claude-' + $Name + '" }' }
function Get-BadgeNotice([string]$Name) { '"companyAnnouncements": ["Claude Code instance: ' + $Name + '"]' }

function Write-Utf8([string]$Path, [string]$Text) {
    [IO.File]::WriteAllText($Path, $Text, (New-Object Text.UTF8Encoding $false))
}

function Add-Badge([string]$Name) {
    $cfg = Get-ConfigDir $Name
    New-Item -ItemType Directory -Force -Path $cfg | Out-Null
    $f = Join-Path $cfg 'settings.json'
    $text = if (Test-Path -LiteralPath $f) { [IO.File]::ReadAllText($f) } else { '' }
    if (($text -replace '[\s{}]', '') -eq '') {
        Write-Utf8 $f ("{`n  " + (Get-BadgeStatus $Name) + ",`n  " + (Get-BadgeNotice $Name) + "`n}`n")
        Write-Host "  added name badge to $f"
        return
    }
    $nl = if ($text.Contains("`r`n")) { "`r`n" } else { "`n" }
    $add = ''
    if ($text -notmatch '"statusLine"') { $add += $nl + '  ' + (Get-BadgeStatus $Name) + ',' }
    if ($text -notmatch '"companyAnnouncements"') { $add += $nl + '  ' + (Get-BadgeNotice $Name) + ',' }
    if (-not $add) {
        Write-Host "  kept status line and announcements already in $f"
        return
    }
    # Insert the keys right after the first '{' of the file.
    $i = $text.IndexOf('{')
    Write-Utf8 $f ($text.Substring(0, $i + 1) + $add + $text.Substring($i + 1))
    Write-Host "  added name badge to $f"
}

# Rewrites a badge written for <old> so it shows <new>; other text is untouched.
function Move-Badge([string]$Old, [string]$New) {
    $f = Join-Path (Get-ConfigDir $New) 'settings.json'
    if (-not (Test-Path -LiteralPath $f)) { return }
    $text = [IO.File]::ReadAllText($f)
    $out = $text.Replace("""echo claude-$Old""", """echo claude-$New""")
    $out = $out.Replace("""Claude Code instance: $Old""", """Claude Code instance: $New""")
    if ($out -cne $text) { Write-Utf8 $f $out }
}

# ---- instance details -------------------------------------------------------

function Get-Info([string]$Name) {
    if (Test-Main $Name) {
        $state = $MainState
        $info = [ordered]@{
            Name      = $Name
            Command   = 'claude'
            Managed   = $true
            Main      = $true
            Config    = $MainCfg
            Launchers = @()
            Account   = $null
            Org       = $null
            LastUsed  = $null
        }
    } else {
        $cfg = Get-ConfigDir $Name
        $state = Join-Path $cfg '.claude.json'
        $info = [ordered]@{
            Name      = $Name
            Command   = "claude-$Name"
            Managed   = (Test-Instance $Name)
            Main      = $false
            Config    = $cfg
            Launchers = @(@((Get-CmdLauncher $Name), (Get-ShLauncher $Name)) | Where-Object { Test-Path -LiteralPath $_ })
            Account   = $null
            Org       = $null
            LastUsed  = $null
        }
    }
    if (Test-Path -LiteralPath $state -PathType Leaf) {
        # Regex instead of ConvertFrom-Json: the file can be large and
        # Windows PowerShell 5.1 has a JSON size limit.
        $text = [IO.File]::ReadAllText($state)
        $m = [regex]::Match($text, '"emailAddress"\s*:\s*"([^"]*)"')
        if ($m.Success) { $info.Account = $m.Groups[1].Value }
        $m = [regex]::Match($text, '"organizationName"\s*:\s*"([^"]*)"')
        if ($m.Success) { $info.Org = $m.Groups[1].Value }
        $info.LastUsed = (Get-Item -LiteralPath $state).LastWriteTime
    }
    return $info
}

function Get-Instances {
    if (-not (Test-Path -LiteralPath $BinDir)) { return @() }
    $names = @{}
    foreach ($f in (Get-ChildItem -LiteralPath $BinDir -Filter 'claude-*' -File)) {
        $n = $f.Name.Substring('claude-'.Length)
        if ($n.EndsWith('.cmd')) { $n = $n.Substring(0, $n.Length - 4) }
        if ($n -cnotmatch '^[a-z0-9][a-z0-9-]*$' -or $Reserved -contains $n) { continue }
        if (Test-Managed $f.FullName) { $names[$n] = $true }
    }
    return @($names.Keys | Sort-Object)
}

# Config folders created by this tool whose command no longer exists.
function Get-Orphans {
    $result = @()
    if (-not (Test-Path -LiteralPath $InstancesDir -PathType Container)) { return @() }
    foreach ($d in (Get-ChildItem -LiteralPath $InstancesDir -Directory -Force -ErrorAction SilentlyContinue)) {
        $n = $d.Name
        if ($n -cnotmatch '^[a-z0-9][a-z0-9-]*$' -or $Reserved -contains $n) { continue }
        if (-not (Test-Path -LiteralPath (Join-Path $d.FullName $TagFile))) { continue }
        if ((Test-Path -LiteralPath (Get-CmdLauncher $n)) -or (Test-Path -LiteralPath (Get-ShLauncher $n))) { continue }
        $result += $n
    }
    return @($result | Sort-Object)
}

function Format-Time($t) { if ($t) { $t.ToString('yyyy-MM-dd HH:mm') } else { 'never' } }

function Get-FolderSize([string]$Path) {
    if (-not (Test-Path -LiteralPath $Path)) { return 0 }
    $sum = (Get-ChildItem -LiteralPath $Path -Recurse -File -Force -ErrorAction SilentlyContinue |
            Measure-Object -Property Length -Sum).Sum
    if ($sum) { return [long]$sum } else { return 0 }
}

function Format-Size([long]$Bytes) {
    if ($Bytes -ge 1GB) { return '{0:N1} GB' -f ($Bytes / 1GB) }
    if ($Bytes -ge 1MB) { return '{0:N1} MB' -f ($Bytes / 1MB) }
    if ($Bytes -ge 1KB) { return '{0:N1} KB' -f ($Bytes / 1KB) }
    return "$Bytes B"
}

# ---- commands ---------------------------------------------------------------

function Invoke-Create([string[]]$Argv) {
    $name = $null; $copyFrom = $null; $force = $false; $badge = $true
    for ($i = 0; $i -lt $Argv.Count; $i++) {
        $a = $Argv[$i]
        switch -Regex ($a) {
            # 'break' matters: switch -Regex otherwise also runs the '^-' clause.
            '^(--copy-config|-CopyConfig)$' { $copyFrom = 'main'; break }
            '^(--from|-From)$' {
                $i++
                if ($i -ge $Argv.Count) { Stop-WithError '--from needs an instance name' }
                # '--from main' copies from ~\.claude, the same as --copy-config.
                $copyFrom = $Argv[$i]
                break
            }
            '^(--force|-f|-Force)$' { $force = $true; break }
            '^(--no-badge|-NoBadge)$' { $badge = $false; break }
            '^(-h|--help)$' { Show-Help; exit 0 }
            '^-' { Stop-WithError "unknown option '$a'" }
            default {
                if ($name) { Stop-WithError "unexpected argument '$a'" }
                $name = $a
            }
        }
    }
    Assert-Name $name

    if (-not (Get-Command claude -ErrorAction SilentlyContinue)) {
        Stop-WithError 'claude is not on PATH. Install Claude Code first.'
    }

    foreach ($p in @((Get-CmdLauncher $name), (Get-ShLauncher $name))) {
        if ((Test-Path -LiteralPath $p) -and -not $force) {
            if (Test-Managed $p) {
                Stop-WithError "instance '$name' already exists (use --force to rewrite its launcher)"
            }
            Stop-WithError "$p already exists and was not created by claude-instances (use --force to replace it)"
        }
    }

    $src = $null
    if ($copyFrom) {
        if ($copyFrom -eq 'main') { $src = $MainCfg }
        else { Assert-Name $copyFrom; $src = Get-ConfigDir $copyFrom }
        if (-not (Test-Path -LiteralPath $src -PathType Container)) {
            Stop-WithError "source config folder not found: $src"
        }
    }

    Write-Launchers $name
    Set-Tag $name
    $cfgDir = Get-ConfigDir $name

    Write-Host "Created instance '$name'"
    Write-Host "  command: claude-$name"
    Write-Host "  config:  $cfgDir"

    if ($src) {
        Write-Host "Copying config from $src"
        Copy-Config $src $cfgDir
        if ($copyFrom -ne 'main') { Move-Badge $copyFrom $name }
    }
    if ($badge) { Add-Badge $name }

    if (-not (Test-OnPath $BinDir)) {
        Write-Host ''
        Write-Host "Warning: $BinDir is not on your PATH, so 'claude-$name' will not be found."
    }
    Write-Host ''
    Write-Host "Run 'claude-$name' (or: claude-instances run $name). It will ask you to log in."
}

function Invoke-Clone([string[]]$Argv) {
    $pos = @($Argv | Where-Object { $_ -notmatch '^-' })
    $opts = @($Argv | Where-Object { $_ -match '^-' })
    if ($pos.Count -ne 2) { Stop-WithError 'usage: claude-instances clone <src> <new>' }
    Invoke-Create (@($pos[1], '--from', $pos[0]) + $opts)
}

function Invoke-List([string[]]$Argv) {
    $all = $false; $quiet = $false
    foreach ($a in $Argv) {
        switch -Regex ($a) {
            '^(-a|--all)$' { $all = $true; break }
            '^(-q|--quiet)$' { $quiet = $true; break }
            '^(-aq|-qa)$' { $all = $true; $quiet = $true; break }
            '^(-h|--help)$' { Show-Help; exit 0 }
            default { Stop-WithError "unknown option '$a'" }
        }
    }
    $names = @(Get-Instances)
    $orphans = if ($all) { @(Get-Orphans) } else { @() }

    if ($quiet) {
        foreach ($n in $names + $orphans) { Write-Output $n }
        return
    }
    $fmt = '{0,-14} {1,-20} {2,-30} {3,-17} {4}'
    Write-Host ($fmt -f 'NAME', 'COMMAND', 'ACCOUNT', 'LAST USED', 'CONFIG')
    $m = Get-Info $MainName
    $acct = if ($m.Account) { $m.Account } else { '-' }
    Write-Host ($fmt -f $MainName, $m.Command, $acct, (Format-Time $m.LastUsed), $m.Config)
    foreach ($n in $names) {
        $i = Get-Info $n
        $acct = if ($i.Account) { $i.Account } else { '-' }
        Write-Host ($fmt -f $n, $i.Command, $acct, (Format-Time $i.LastUsed), $i.Config)
    }
    foreach ($n in $orphans) {
        $i = Get-Info $n
        $acct = if ($i.Account) { $i.Account } else { '-' }
        Write-Host ($fmt -f $n, '(removed)', $acct, (Format-Time $i.LastUsed), $i.Config)
    }
    if ($names.Count -eq 0 -and $orphans.Count -eq 0) {
        Write-Host ''
        Write-Host "No instances yet. Create one with: claude-instances create <name>"
    }
}

function Invoke-Run([string[]]$Argv) {
    if ($Argv.Count -lt 1) { Stop-WithError 'usage: claude-instances run <name> [claude args...]' }
    $name = $Argv[0]
    if (-not (Test-Main $name)) { Assert-Instance $name }
    # @() matters: 'if' unrolls a one-item array into a string, and splatting
    # a string passes each character as a separate argument.
    $rest = @()
    if ($Argv.Count -gt 1) { $rest = @($Argv[1..($Argv.Count - 1)]) }
    if ($rest.Count -gt 0 -and $rest[0] -eq '--') {
        $rest = if ($rest.Count -gt 1) { @($rest[1..($rest.Count - 1)]) } else { @() }
        $rest = @($rest)
    }
    if (Test-Main $name) {
        # Unset rather than pointed at ~\.claude: with CLAUDE_CONFIG_DIR set,
        # Claude Code looks for its state file in another place.
        Remove-Item Env:\CLAUDE_CONFIG_DIR, Env:\CLAUDE_INSTANCE -ErrorAction SilentlyContinue
    } else {
        $env:CLAUDE_CONFIG_DIR = Get-ConfigDir $name
        $env:CLAUDE_INSTANCE = $name
    }
    & claude @rest
    exit $LASTEXITCODE
}

function Invoke-Inspect([string[]]$Argv) {
    $name = $null; $json = $false
    foreach ($a in $Argv) {
        switch -Regex ($a) {
            '^--json$' { $json = $true; break }
            '^(-h|--help)$' { Show-Help; exit 0 }
            '^-' { Stop-WithError "unknown option '$a'" }
            default {
                if ($name) { Stop-WithError "unexpected argument '$a'" }
                $name = $a
            }
        }
    }
    if (-not (Test-Main $name)) { Assert-Name $name }
    $i = Get-Info $name
    if (-not $i.Managed -and -not (Test-Path -LiteralPath $i.Config)) {
        Stop-WithError "no instance named '$name' (see: claude-instances ls -a)"
    }
    $size = Get-FolderSize $i.Config
    if ($json) {
        $obj = [ordered]@{
            name      = $i.Name
            command   = if ($i.Managed) { $i.Command } else { $null }
            main      = $i.Main
            config    = $i.Config
            launchers = @($i.Launchers)
            account   = $i.Account
            org       = $i.Org
            lastUsed  = if ($i.LastUsed) { $i.LastUsed.ToString('o') } else { $null }
            sizeBytes = $size
        }
        Write-Output (New-Object PSObject -Property $obj | ConvertTo-Json -Depth 3)
        return
    }
    $acct = if ($i.Account) { $i.Account } else { 'not logged in' }
    if ($i.Org) { $acct = "$acct ($($i.Org))" }
    Write-Host ("Name:       {0}" -f $i.Name)
    Write-Host ("Command:    {0}" -f $(if ($i.Managed) { $i.Command } else { '(removed)' }))
    if ($i.Main) { Write-Host 'Managed:    no (your main Claude Code; never changed or removed by claude-instances)' }
    Write-Host ("Config:     {0}" -f $i.Config)
    foreach ($l in $i.Launchers) { Write-Host ("Launcher:   {0}" -f $l) }
    Write-Host ("Account:    {0}" -f $acct)
    Write-Host ("Last used:  {0}" -f (Format-Time $i.LastUsed))
    Write-Host ("Size:       {0}" -f (Format-Size $size))
}

function Invoke-Rename([string[]]$Argv) {
    if ($Argv.Count -ne 2) { Stop-WithError 'usage: claude-instances rename <old> <new>' }
    $old = $Argv[0]; $new = $Argv[1]
    Assert-NotMain $old 'rename'
    Assert-Instance $old
    Assert-Name $new
    foreach ($p in @((Get-CmdLauncher $new), (Get-ShLauncher $new), (Get-ConfigDir $new))) {
        if (Test-Path -LiteralPath $p) { Stop-WithError "$p already exists" }
    }
    $oldCfg = Get-ConfigDir $old
    if (Test-Path -LiteralPath $oldCfg) {
        New-Item -ItemType Directory -Force -Path $InstancesDir | Out-Null
        try { Move-Item -LiteralPath $oldCfg -Destination (Get-ConfigDir $new) }
        catch { Stop-WithError "could not move $oldCfg (is claude-$old still running?): $($_.Exception.Message)" }
    }
    Write-Launchers $new
    Set-Tag $new
    Move-Badge $old $new
    foreach ($p in @((Get-CmdLauncher $old), (Get-ShLauncher $old))) {
        if (Test-Managed $p) { Remove-Item -LiteralPath $p -Force }
    }
    Write-Host "Renamed '$old' to '$new'"
    Write-Host "  command: claude-$new"
    Write-Host "  config:  $(Get-ConfigDir $new)"
}

function Invoke-Remove([string[]]$Argv) {
    $names = @(); $purge = $false; $yes = $false
    foreach ($a in $Argv) {
        switch -Regex ($a) {
            '^(--purge|-Purge)$' { $purge = $true; break }
            '^(--yes|-y|-Yes)$' { $yes = $true; break }
            '^(-h|--help)$' { Show-Help; exit 0 }
            '^-' { Stop-WithError "unknown option '$a'" }
            default { $names += $a }
        }
    }
    if ($names.Count -eq 0) { Stop-WithError 'missing instance name (see: claude-instances help)' }
    foreach ($n in $names) { Assert-NotMain $n 'remove'; Assert-Instance $n }

    foreach ($name in $names) {
        foreach ($p in @((Get-CmdLauncher $name), (Get-ShLauncher $name))) {
            if (Test-Managed $p) { Remove-Item -LiteralPath $p -Force }
        }
        Write-Host "Removed command 'claude-$name'"

        $cfgDir = Get-ConfigDir $name
        if (-not (Test-Path -LiteralPath $cfgDir)) { continue }
        if (-not $purge) {
            Set-Tag $name
            Write-Host "Kept config folder $cfgDir (delete later with: claude-instances prune)"
            continue
        }
        if (-not $yes -and -not (Confirm-Action "Delete $cfgDir (login, history, settings)? Type '$name' to confirm" $name)) {
            Set-Tag $name
            Write-Host "Kept config folder $cfgDir"
            continue
        }
        Remove-Item -LiteralPath $cfgDir -Recurse -Force
        Write-Host "Deleted $cfgDir"
    }
}

function Invoke-Prune([string[]]$Argv) {
    $yes = $false
    foreach ($a in $Argv) {
        switch -Regex ($a) {
            '^(--yes|-y)$' { $yes = $true; break }
            '^(-h|--help)$' { Show-Help; exit 0 }
            default { Stop-WithError "unknown option '$a'" }
        }
    }
    $orphans = @(Get-Orphans)
    if ($orphans.Count -eq 0) { Write-Host 'Nothing to prune.'; return }
    Write-Host 'Config folders of removed instances:'
    foreach ($n in $orphans) { Write-Host "  $(Get-ConfigDir $n)" }
    if (-not $yes -and -not (Confirm-Action 'Delete these folders (logins, history, settings)? Type yes to confirm' 'yes')) {
        Stop-WithError 'aborted, nothing deleted'
    }
    foreach ($n in $orphans) {
        Remove-Item -LiteralPath (Get-ConfigDir $n) -Recurse -Force
        Write-Host "Deleted $(Get-ConfigDir $n)"
    }
}

function Invoke-Env([string[]]$Argv) {
    $name = $null; $unset = $false
    $shell = if ($env:CLAUDE_INSTANCES_SHELL) { $env:CLAUDE_INSTANCES_SHELL } else { 'powershell' }
    for ($i = 0; $i -lt $Argv.Count; $i++) {
        $a = $Argv[$i]
        switch -Regex ($a) {
            '^(-u|--unset)$' { $unset = $true; break }
            '^--shell$' {
                $i++
                if ($i -ge $Argv.Count) { Stop-WithError '--shell needs a value' }
                $shell = $Argv[$i]
                break
            }
            '^(-h|--help)$' { Show-Help; exit 0 }
            '^-' { Stop-WithError "unknown option '$a'" }
            default {
                if ($name) { Stop-WithError "unexpected argument '$a'" }
                $name = $a
            }
        }
    }
    # 'env main' points plain claude back at ~\.claude: the same as --unset.
    if (Test-Main $name) { $unset = $true }
    if (-not $unset) { Assert-Instance $name }
    $cfg = if ($name) { Get-ConfigDir $name } else { $null }
    switch ($shell) {
        { $_ -in 'powershell', 'pwsh', 'ps' } {
            if ($unset) { Write-Output 'Remove-Item Env:\CLAUDE_CONFIG_DIR, Env:\CLAUDE_INSTANCE -ErrorAction SilentlyContinue' }
            else {
                Write-Output "`$env:CLAUDE_CONFIG_DIR = '$cfg'; `$env:CLAUDE_INSTANCE = '$name'"
                Write-Output "# Run: claude-instances env $name | Invoke-Expression"
            }
        }
        'cmd' {
            if ($unset) { Write-Output 'set CLAUDE_CONFIG_DIR=& set CLAUDE_INSTANCE=' }
            else { Write-Output "set `"CLAUDE_CONFIG_DIR=$cfg`"& set `"CLAUDE_INSTANCE=$name`"" }
        }
        { $_ -in 'sh', 'bash', 'zsh' } {
            if ($unset) { Write-Output 'unset CLAUDE_CONFIG_DIR CLAUDE_INSTANCE' }
            else {
                Write-Output "export CLAUDE_CONFIG_DIR='$($cfg -replace '\\', '/')' CLAUDE_INSTANCE='$name'"
                Write-Output "# Run: eval `"`$(claude-instances env $name)`""
            }
        }
        default { Stop-WithError "unknown shell '$shell' (use powershell, cmd or sh)" }
    }
}

# ---- main -------------------------------------------------------------------

$argv = @($args | ForEach-Object { [string]$_ })
$command = if ($argv.Count -gt 0) { $argv[0] } else { 'help' }
$rest = if ($argv.Count -gt 1) { [string[]]$argv[1..($argv.Count - 1)] } else { [string[]]@() }

switch -Regex ($command) {
    '^(create|add|new)$'           { Invoke-Create $rest; break }
    '^(ls|list|ps)$'               { Invoke-List $rest; break }
    '^(run|start)$'                { Invoke-Run $rest; break }
    '^inspect$'                    { Invoke-Inspect $rest; break }
    '^(rename|mv)$'                { Invoke-Rename $rest; break }
    '^(clone|cp)$'                 { Invoke-Clone $rest; break }
    '^(rm|remove)$'                { Invoke-Remove $rest; break }
    '^prune$'                      { Invoke-Prune $rest; break }
    '^env$'                        { Invoke-Env $rest; break }
    '^(help|-h|--help)$'           { Show-Help; break }
    '^(version|-v|--version)$'     { Write-Output "claude-instances $Version"; break }
    default                        { Stop-WithError "unknown command '$command' (see: claude-instances help)" }
}
