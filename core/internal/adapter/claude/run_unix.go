//go:build !windows

package claude

import (
	"context"
	"os"
	"os/exec"
	"syscall"

	"github.com/ribeirohugo/claude-instances/core/internal/usecase"
)

// Run replaces this process with claude, as the sh launchers do with exec:
// claude gets the terminal, signals and exit code directly. It only returns
// when claude cannot be started.
func (Claude) Run(_ context.Context, target usecase.RunTarget, args []string) (int, error) {
	path, err := exec.LookPath(Program)
	if err != nil {
		return 127, err
	}
	if target.Dir != "" {
		if err := os.Chdir(target.Dir); err != nil {
			return 1, err
		}
	}
	argv := append([]string{Program}, args...)
	return 126, syscall.Exec(path, argv, environ(target)) //nolint:gosec // running claude is the point.
}
