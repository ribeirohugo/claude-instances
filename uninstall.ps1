<#
.SYNOPSIS
  Removes the claude-instances command on Windows.

.DESCRIPTION
  Removes the claude-instances launchers and script. Instances you created
  (claude-<name> commands and their folders in ~\.claude-instances) are left alone;
  remove those first with 'claude-instances rm <name>' if you want.
#>
$ErrorActionPreference = 'Stop'

$binDir = if ($env:CLAUDE_INSTANCE_BIN) { $env:CLAUDE_INSTANCE_BIN } else { Join-Path $env:USERPROFILE '.local\bin' }
$paths = @(
    (Join-Path $binDir 'claude-instances.cmd'), (Join-Path $binDir 'claude-instances'),
    (Join-Path $binDir 'claude-instance.cmd'),  (Join-Path $binDir 'claude-instance'),
    (Join-Path $env:USERPROFILE '.local\share\claude-instances'),
    (Join-Path $env:USERPROFILE '.local\share\claude-instance')
)
foreach ($p in $paths) {
    if (Test-Path -LiteralPath $p) {
        Remove-Item -LiteralPath $p -Recurse -Force
        Write-Host "Removed $p"
    }
}
Write-Host 'claude-instances uninstalled. Existing claude-<name> commands still work.'
