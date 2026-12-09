// Runs PowerShell code with -EncodedCommand. This avoids Windows command line
// quoting rules entirely and lets the script switch the output to UTF-8 first
// (Windows PowerShell 5.1 otherwise writes in the console code page).

export function psQuote(value: string): string {
  return `'${value.replace(/'/g, "''")}'`
}

export function powershellArgs(script: string): string[] {
  // Progress records would otherwise reach stderr as CLIXML.
  const full =
    "$ProgressPreference = 'SilentlyContinue'\n" +
    '[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false\n' +
    script
  return [
    '-NoLogo',
    '-NoProfile',
    '-NonInteractive',
    '-ExecutionPolicy',
    'Bypass',
    '-EncodedCommand',
    Buffer.from(full, 'utf16le').toString('base64')
  ]
}
