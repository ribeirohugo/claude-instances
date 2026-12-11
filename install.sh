#!/bin/sh
# Installs the claude-instances command on macOS / Linux.
#
# Works from a clone of the repo or straight from the web:
#   curl -fsSL https://raw.githubusercontent.com/ribeirohugo/claude-instances/main/install.sh | sh
#
# Safe to run again to update. Does not create any Claude Code instance.
set -eu

case "$(uname -s)" in
    MINGW*|MSYS*|CYGWIN*)
        echo "On Windows, run install.ps1 from PowerShell instead." >&2
        exit 1
        ;;
esac

REPO_RAW=https://raw.githubusercontent.com/ribeirohugo/claude-instances
REF="${CLAUDE_INSTANCES_REF:-main}"
BIN_DIR="${CLAUDE_INSTANCE_BIN:-$HOME/.local/bin}"
target="$BIN_DIR/claude-instances"
mkdir -p "$BIN_DIR"

src=""
case "$0" in
    */install.sh|install.sh)
        here=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
        [ -f "$here/src/claude-instances.sh" ] && src="$here/src/claude-instances.sh"
        ;;
esac

if [ -n "$src" ]; then
    cp "$src" "$target.tmp"
else
    url="$REPO_RAW/$REF/src/claude-instances.sh"
    echo "Downloading $url"
    if command -v curl >/dev/null 2>&1; then
        curl -fsSL "$url" -o "$target.tmp"
    elif command -v wget >/dev/null 2>&1; then
        wget -qO "$target.tmp" "$url"
    else
        echo "Need curl or wget to download." >&2
        exit 1
    fi
fi
chmod +x "$target.tmp"
mv "$target.tmp" "$target"

# 'claude-instance' (singular) is kept as an alias for 1.0 users.
printf '#!/bin/sh\nexec claude-instances "$@"\n' >"$BIN_DIR/claude-instance"
chmod +x "$BIN_DIR/claude-instance"

echo "Installed $target (alias: claude-instance)"
# shellcheck disable=SC2016 # $PATH is printed for the user to paste, not expanded here.
case ":$PATH:" in
    *":$BIN_DIR:"*) ;;
    *) printf '\nWarning: %s is not on your PATH. Add this to your shell profile:\n  export PATH="%s:$PATH"\n' "$BIN_DIR" "$BIN_DIR" ;;
esac
printf '\nNext: claude-instances create work\n'
