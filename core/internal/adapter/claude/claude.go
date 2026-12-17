// Package claude starts Claude Code itself.
package claude

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"runtime"
	"strings"
	"time"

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

// Output runs claude in the background and collects what it prints.
func (Claude) Output(ctx context.Context, target usecase.RunTarget, args []string, stdin string) (usecase.Output, error) {
	path, err := exec.LookPath(Program)
	if err != nil {
		return usecase.Output{}, err
	}
	var stdout, stderr bytes.Buffer
	cmd := exec.CommandContext(ctx, path, args...) //nolint:gosec // running claude is the point.
	cmd.Stdin, cmd.Stdout, cmd.Stderr = strings.NewReader(stdin), &stdout, &stderr
	cmd.Env = environ(target)
	cmd.Dir = target.Dir
	// Do not wait for processes it left behind once it was stopped.
	cmd.WaitDelay = 5 * time.Second
	err = cmd.Run()
	if ctx.Err() != nil {
		return usecase.Output{}, fmt.Errorf("%s took too long to answer", Program)
	}
	out := usecase.Output{Stdout: stdout.String(), Stderr: stderr.String()}
	var exit *exec.ExitError
	if errors.As(err, &exit) {
		out.Code = exit.ExitCode()
		return out, nil
	}
	return out, err
}
