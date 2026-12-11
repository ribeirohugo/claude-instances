// Package claude starts Claude Code itself.
package claude

import (
	"os"
	"os/exec"
	"runtime"
	"strings"

	"github.com/ribeirohugo/claude-instances/core/internal/usecase"
)

// Variables that point Claude Code at one instance.
const (
	EnvConfigDir = "CLAUDE_CONFIG_DIR"
	EnvInstance  = "CLAUDE_INSTANCE"
)

// Program is the command claude-instances runs. Launchers call it by name
// too, so they keep working when Claude Code updates or moves.
const Program = "claude"

// Claude finds and runs the 'claude' command on PATH.
type Claude struct{}

// Available reports whether 'claude' is on PATH.
func (Claude) Available() bool {
	_, err := exec.LookPath(Program)
	return err == nil
}

// Environ returns env with the instance variables set for target, or removed
// when target is the main Claude Code.
func Environ(env []string, target usecase.RunTarget) []string {
	out := make([]string, 0, len(env)+2)
	for _, kv := range env {
		key, _, _ := strings.Cut(kv, "=")
		if sameKey(key, EnvConfigDir) || sameKey(key, EnvInstance) {
			continue
		}
		out = append(out, kv)
	}
	if target.ConfigDir != "" {
		out = append(out, EnvConfigDir+"="+target.ConfigDir, EnvInstance+"="+target.Instance)
	}
	return out
}

func sameKey(a, b string) bool {
	if runtime.GOOS == "windows" {
		return strings.EqualFold(a, b)
	}
	return a == b
}

func environ(target usecase.RunTarget) []string { return Environ(os.Environ(), target) }
