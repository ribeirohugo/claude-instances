#!/bin/sh
# Security audit, run by CI (.github/workflows/test-and-lint.yml) and by
# .githooks/pre-commit. This tool handles Claude Code logins, so it fails when:
#
#   1. git tracks (or has staged) a Claude Code login, state or config folder:
#      .credentials.json, .claude.json, an instance's .claude-instance tag,
#      anything under .claude/ or .claude-*/, an .env file or a signing key;
#   2. a tracked file contains an Anthropic API key or OAuth token, a Claude
#      Code access/refresh token or a private key (only file:line is printed,
#      never the secret itself);
#   3. a locked npm package of the desktop app has a published high or critical
#      security advisory (npm audit). The remaining moderate ones are reported
#      but do not fail.
#
# Usage: sh scripts/audit.sh [--no-npm]

set -u

root=$(git rev-parse --show-toplevel) || exit 1
cd "$root" || exit 1

npm_audit=1
[ "${1:-}" != "--no-npm" ] || npm_audit=0
status=0

# ---- 1. files that must never be committed ---------------------------------

secret_files=$(git ls-files --cached |
    grep -E '(^|/)(\.credentials\.json|\.claude\.json|\.claude-instance)$|(^|/)\.claude(-[^/]*)?/|(^|/)\.env(\.[^/]*)?$|\.(pfx|p12|p8|pem|key)$' |
    grep -vE '(^|/)\.env\.example$')
if [ -n "$secret_files" ]; then
    echo "audit: Claude Code logins, config or secrets are tracked by git:" >&2
    printf '%s\n' "$secret_files" | sed 's/^/  /' >&2
    echo "Remove them from the index (git rm --cached <file>) and keep them ignored." >&2
    status=1
else
    echo "audit: no Claude Code logins, config or secret files tracked."
fi

# ---- 2. secrets inside tracked files ----------------------------------------

secret_pattern='sk-ant-[a-z]+[0-9]*-[A-Za-z0-9_-]{20,}|"(accessToken|refreshToken)"[[:space:]]*:[[:space:]]*"[^"]{20,}"|-----BEGIN ([A-Z]+ )?PRIVATE KEY-----'
leaks=$(git grep --cached -I -n -E "$secret_pattern" -- . ':!desktop-client/package-lock.json' | cut -d: -f1,2)
if [ -n "$leaks" ]; then
    echo "audit: possible keys or tokens found (file:line):" >&2
    printf '%s\n' "$leaks" | sed 's/^/  /' >&2
    echo "Remove them, and revoke any real key or token that was committed." >&2
    status=1
else
    echo "audit: no keys or tokens found in tracked files."
fi

# ---- 3. npm advisories --------------------------------------------------------

if [ "$npm_audit" -eq 1 ]; then
    if command -v npm >/dev/null 2>&1; then
        echo "audit: checking the desktop app's locked npm packages..."
        if ! (cd desktop-client && npm audit --audit-level=high); then
            echo "audit: npm audit reported high or critical advisories." >&2
            echo "Update the affected packages (cd desktop-client && npm audit fix, or an override in package.json)." >&2
            status=1
        fi
    else
        echo "audit: npm not found on PATH. Skipping the npm audit." >&2
    fi
fi

exit $status
