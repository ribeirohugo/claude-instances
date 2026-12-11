# PSScriptAnalyzer settings for the PowerShell scripts (CI and .githooks/pre-commit).
@{
    Severity     = @('Error', 'Warning', 'Information')
    ExcludeRules = @(
        # The scripts are console tools: Write-Host is how they talk to the user.
        'PSAvoidUsingWriteHost',
        # Internal helpers of a script, not cmdlets: -WhatIf/-Confirm would never be used.
        'PSUseShouldProcessForStateChangingFunctions',
        # Command names such as Get-Instances read better than the singular here.
        'PSUseSingularNouns',
        # Positional calls of the scripts' own small helpers, e.g. Write-TextFile $p $text "`n".
        'PSAvoidUsingPositionalParameters'
    )
}
