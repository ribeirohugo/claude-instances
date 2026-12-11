package cli

import (
	"fmt"
	"path/filepath"
	"strings"

	"github.com/ribeirohugo/claude-instances/core/internal/usecase"
)

type shellKind int

const (
	shellSh shellKind = iota
	shellPowerShell
	shellCmd
)

func parseShell(s string) (shellKind, error) {
	switch strings.ToLower(s) {
	case "sh", "bash", "zsh":
		return shellSh, nil
	case "powershell", "pwsh", "ps":
		return shellPowerShell, nil
	case "cmd":
		return shellCmd, nil
	}
	return 0, fmt.Errorf("unknown shell '%s' (use sh, powershell or cmd)", s)
}

// envLines are the lines 'env' prints for a shell to run.
func envLines(sh shellKind, t usecase.EnvTarget) string {
	switch sh {
	case shellPowerShell:
		if t.Unset {
			return "Remove-Item Env:\\CLAUDE_CONFIG_DIR, Env:\\CLAUDE_INSTANCE -ErrorAction SilentlyContinue\n"
		}
		return fmt.Sprintf("$env:CLAUDE_CONFIG_DIR = %s; $env:CLAUDE_INSTANCE = %s\n# Run: claude-instances env %s | Invoke-Expression\n",
			psQuote(t.ConfigDir), psQuote(string(t.Name)), t.Name)
	case shellCmd:
		if t.Unset {
			return "set CLAUDE_CONFIG_DIR=& set CLAUDE_INSTANCE=\n"
		}
		return fmt.Sprintf("set \"CLAUDE_CONFIG_DIR=%s\"& set \"CLAUDE_INSTANCE=%s\"\n", t.ConfigDir, t.Name)
	default:
		if t.Unset {
			return "unset CLAUDE_CONFIG_DIR CLAUDE_INSTANCE\n"
		}
		return fmt.Sprintf("export CLAUDE_CONFIG_DIR=%s CLAUDE_INSTANCE=%s\n# Run: eval \"$(claude-instances env %s)\"\n",
			shQuote(filepath.ToSlash(t.ConfigDir)), shQuote(string(t.Name)), t.Name)
	}
}

func shQuote(s string) string { return "'" + strings.ReplaceAll(s, "'", `'\''`) + "'" }

func psQuote(s string) string { return "'" + strings.ReplaceAll(s, "'", "''") + "'" }
