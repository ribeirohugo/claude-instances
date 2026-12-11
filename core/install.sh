#!/bin/sh
# Installs the claude-instances command (the Go build) on Linux / macOS.
#
#   curl -fsSL https://raw.githubusercontent.com/ribeirohugo/claude-instances/main/core/install.sh | sh
#
# Downloads the release for this system, checks its checksum and runs
# 'claude-instances self install', which puts it in ~/.local/bin unless the
# same or a newer version is installed already. Safe to run again to update.
# Set CLAUDE_INSTANCES_VERSION=v0.1.0 for a given release (default: latest).
set -eu

REPO=ribeirohugo/claude-instances
VERSION="${CLAUDE_INSTANCES_VERSION:-latest}"

case "$(uname -s)" in
    Linux) os=linux ;;
    Darwin) os=darwin ;;
    MINGW*|MSYS*|CYGWIN*)
        echo "On Windows, run core/install.ps1 from PowerShell instead." >&2
        exit 1
        ;;
    *) echo "Unsupported system: $(uname -s)" >&2; exit 1 ;;
esac
case "$(uname -m)" in
    x86_64|amd64) arch=amd64 ;;
    arm64|aarch64) arch=arm64 ;;
    *) echo "Unsupported processor: $(uname -m)" >&2; exit 1 ;;
esac

if [ "$VERSION" = latest ]; then
    base="https://github.com/$REPO/releases/latest/download"
else
    base="https://github.com/$REPO/releases/download/$VERSION"
fi
archive="claude-instances_${os}_${arch}.tar.gz"

download() { # download <url> <file>
    if command -v curl >/dev/null 2>&1; then
        curl -fsSL "$1" -o "$2"
    elif command -v wget >/dev/null 2>&1; then
        wget -qO "$2" "$1"
    else
        echo "Need curl or wget to download." >&2
        exit 1
    fi
}

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT INT TERM

echo "Downloading $base/$archive"
download "$base/$archive" "$tmp/$archive"
download "$base/checksums.txt" "$tmp/checksums.txt"

want=$(grep " $archive\$" "$tmp/checksums.txt" | cut -d' ' -f1)
if command -v sha256sum >/dev/null 2>&1; then
    got=$(sha256sum "$tmp/$archive" | cut -d' ' -f1)
else
    got=$(shasum -a 256 "$tmp/$archive" | cut -d' ' -f1)
fi
if [ -z "$want" ] || [ "$want" != "$got" ]; then
    echo "Checksum mismatch for $archive; nothing installed." >&2
    exit 1
fi

tar -xzf "$tmp/$archive" -C "$tmp" claude-instances
"$tmp/claude-instances" self install "$@"
printf '\nNext: claude-instances create work\n'
