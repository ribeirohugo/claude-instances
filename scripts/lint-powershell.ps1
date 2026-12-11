# Runs PSScriptAnalyzer with PSScriptAnalyzerSettings.psd1, used by CI and by
# .githooks/pre-commit. With no arguments it checks every tracked .ps1/.psd1.
#
# Usage: pwsh -NoProfile -File scripts/lint-powershell.ps1 [file...]

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $root

if (-not (Get-Module -ListAvailable -Name PSScriptAnalyzer)) {
    if ($env:CI) {
        Install-Module PSScriptAnalyzer -Scope CurrentUser -Force -Repository PSGallery
    } else {
        Write-Warning 'PSScriptAnalyzer is not installed (Install-Module PSScriptAnalyzer -Scope CurrentUser). Skipping.'
        exit 0
    }
}
Import-Module PSScriptAnalyzer

$files = if ($args.Count -gt 0) { @($args) } else { @(git ls-files '*.ps1' '*.psd1') }
$settings = Join-Path $root 'PSScriptAnalyzerSettings.psd1'
$results = @($files | ForEach-Object { Invoke-ScriptAnalyzer -Path $_ -Settings $settings })

if ($results.Count -gt 0) {
    $results | Format-Table -AutoSize -Wrap ScriptName, Line, Severity, RuleName, Message | Out-String | Write-Host
    Write-Host "PSScriptAnalyzer: $($results.Count) problem(s) in $($files.Count) file(s)."
    exit 1
}
Write-Host "PSScriptAnalyzer: $($files.Count) file(s) OK."
exit 0
