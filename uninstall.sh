#!/bin/sh
# Removes the claude-instances command on macOS / Linux.
# Instances you created (claude-<name> commands and their folders in ~/.claude-instances)
# are left alone; remove those first with 'claude-instances rm <name>'.
set -eu

BIN_DIR="${CLAUDE_INSTANCE_BIN:-$HOME/.local/bin}"
for f in claude-instances claude-instance; do
    if [ -f "$BIN_DIR/$f" ]; then
        rm -f "$BIN_DIR/$f"
        echo "Removed $BIN_DIR/$f"
    fi
done
echo "claude-instances uninstalled. Existing claude-<name> commands still work."
