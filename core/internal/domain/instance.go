package domain

import (
	"errors"
	"fmt"
	"time"
)

// Instance is one Claude Code instance: the main one, a managed one with a
// command, or the config folder a removed one left behind.
type Instance struct {
	Name Name
	// Main is true for the original Claude Code.
	Main bool
	// Removed is true when only the config folder is left (no command).
	Removed bool
	// ConfigDir is the folder Claude Code reads (CLAUDE_CONFIG_DIR).
	ConfigDir string
	// Launchers are the files that start the instance.
	Launchers []string
	Account   Account
	// LastUsed is zero when the instance was never used.
	LastUsed time.Time
	// SizeBytes is the size of the config folder; only filled by inspect.
	SizeBytes int64
	// Shares is true when the instance loads SharePath. Always false for main.
	Shares bool
}

// Command is the command that starts the instance, or "" when removed.
func (i Instance) Command() string {
	if i.Removed {
		return ""
	}
	return i.Name.Command()
}

// Account is the login Claude Code keeps in its state file.
type Account struct {
	Email string
	Org   string
}

// CopyItems are copied by create --copy-config / --from and clone. Logins,
// history and sessions are never copied.
var CopyItems = []string{"CLAUDE.md", "settings.json", "keybindings.json", "skills", "agents", "commands"}

// With CLAUDE_CONFIG_DIR set, Claude Code no longer reads ~/.claude/CLAUDE.md.
// An instance loads it through ShareLine in its own ShareFile.
const (
	// ShareFile is the instructions file of main that instances can share.
	ShareFile = "CLAUDE.md"
	// SharePath is ShareFile of main, as the user knows it.
	SharePath = "~/.claude/" + ShareFile
	// ShareLine is the import line that loads SharePath. Claude Code expands
	// ~ itself, so the line works on every system.
	ShareLine = "@" + SharePath
)

var (
	// ErrNotFound means there is no instance with that name.
	ErrNotFound = errors.New("not found")
	// ErrExists means the instance, or a file in its place, already exists.
	ErrExists = errors.New("already exists")
	// ErrMainProtected means the action would change the main Claude Code.
	ErrMainProtected = errors.New("main is protected")
	// ErrClaudeMissing means 'claude' is not on PATH.
	ErrClaudeMissing = errors.New("claude is not on PATH. Install Claude Code first.") //nolint:staticcheck // shown to users as a sentence.
	// ErrAborted means the user did not confirm.
	ErrAborted = errors.New("aborted, nothing deleted")
)

// Error is an error with a message for the user and a kind to test with
// errors.Is.
type Error struct {
	Kind error
	Msg  string
}

func (e *Error) Error() string { return e.Msg }
func (e *Error) Unwrap() error { return e.Kind }

// Errorf builds an Error of the given kind.
func Errorf(kind error, format string, args ...any) error {
	return &Error{Kind: kind, Msg: fmt.Sprintf(format, args...)}
}
