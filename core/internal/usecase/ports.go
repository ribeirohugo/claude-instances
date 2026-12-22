// Package usecase holds what claude-instances does: create, list, inspect,
// rename, remove and run instances, and install itself. It talks to the file
// system and to Claude Code only through the interfaces in this file, which
// the adapter packages implement.
package usecase

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/ribeirohugo/claude-instances/core/internal/domain"
)

// Launchers manages the small files that start instances (claude-<name>).
// Only files that carry the claude-instances marker count as managed.
type Launchers interface {
	// Paths returns every launcher file name would have on this system,
	// whether it exists or not.
	Paths(name domain.Name) []string
	// Existing returns the launcher files of name that exist.
	Existing(name domain.Name) []string
	// IsManaged reports whether the file at path was written by claude-instances.
	IsManaged(path string) bool
	// Write writes (or rewrites) the launchers of name, pointing at configDir.
	Write(name domain.Name, configDir string) error
	// Misdirected returns the managed launchers of name that point Claude
	// Code at a folder other than configDir.
	Misdirected(name domain.Name, configDir string) []string
	// Remove deletes the managed launchers of name. Other files are kept.
	Remove(name domain.Name) error
	// List returns the names that have a managed launcher, sorted.
	List() ([]domain.Name, error)
}

// BadgeResult says what adding the name badge did.
type BadgeResult int

// Outcomes of Configs.AddBadge.
const (
	BadgeAdded BadgeResult = iota
	// BadgeKept means settings.json already had a status line and
	// announcements, so it was left alone.
	BadgeKept
)

// Configs manages instance config folders.
type Configs interface {
	// Dir is the config folder of name.
	Dir(name domain.Name) string
	// Exists reports whether anything exists where the config folder of name goes.
	Exists(name domain.Name) bool
	// DirExists reports whether path is a folder.
	DirExists(path string) bool
	// FileExists reports whether path is a file.
	FileExists(path string) bool
	// Tag marks the config folder as made by claude-instances, so prune
	// never deletes folders that something else put there.
	Tag(name domain.Name) error
	// Tagged returns the names of tagged config folders, sorted.
	Tagged() ([]domain.Name, error)
	// Copy copies items (files or folders) from srcDir into the config
	// folder of name and returns the ones it found and copied.
	Copy(srcDir string, name domain.Name, items []string) ([]string, error)
	// Move renames a config folder.
	Move(from, to domain.Name) error
	// Delete removes the config folder of name and everything in it.
	Delete(name domain.Name) error
	// Size is the total size of the files under dir, in bytes.
	Size(dir string) int64
	// AddBadge shows the instance name inside Claude Code, through keys in
	// settings.json that are not set yet. It returns the settings file.
	AddBadge(name domain.Name) (string, BadgeResult, error)
	// MoveBadge rewrites a badge written for from so it shows to.
	MoveBadge(from, to domain.Name) error
	// Shares reports whether name loads main's instructions: its
	// domain.ShareFile has domain.ShareLine.
	Shares(name domain.Name) bool
	// AddShare puts domain.ShareLine at the top of name's domain.ShareFile,
	// creating it. It returns the file, and false when the line was there
	// already.
	AddShare(name domain.Name) (string, bool, error)
	// RemoveShare takes domain.ShareLine out of name's domain.ShareFile, and
	// deletes the file when nothing else is left. It returns the file, and
	// false when the line was not there.
	RemoveShare(name domain.Name) (string, bool, error)
	// Entries lists, sorted, the items in dir that are files, and the
	// entries inside those that are folders (skills/review), as
	// slash-separated paths.
	Entries(dir string, items []string) ([]string, error)
	// SameItem reports whether item (a path from Entries) is the same in
	// fromDir, the config folder of from, and in the config folder of to.
	// The name badges of from and to, and the share line, do not count.
	SameItem(from domain.Name, fromDir string, to domain.Name, item string) (bool, error)
	// Replace replaces item in the config folder of name with a copy of it
	// from srcDir. It refuses to write outside that folder, through a link.
	Replace(srcDir string, name domain.Name, item string) error
	// HasBadge reports whether the settings.json of name shows its badge.
	HasBadge(name domain.Name) bool
}

// State reads Claude Code's state file (.claude.json).
type State interface {
	// Read returns the account in the state file and when it last changed.
	// A missing file gives a zero account and time.
	Read(path string) (domain.Account, time.Time)
}

// RunTarget is what Claude.Run points Claude Code at.
type RunTarget struct {
	// ConfigDir and Instance are set for an instance and empty for main,
	// which runs with CLAUDE_CONFIG_DIR unset.
	ConfigDir string
	Instance  string
	// Dir is the folder claude starts in; empty keeps the current one.
	Dir string
}

// SearchHit says how often a session mentions what was searched for.
type SearchHit struct {
	Matches int
	// Snippet is the text around the first match.
	Snippet string
}

// SessionStore reads and deletes the conversations Claude Code keeps in a
// config folder.
type SessionStore interface {
	// List returns the sessions in configDir, newest first, without their
	// entries. Instance is not set.
	List(configDir string) ([]domain.Session, error)
	// Read returns the entries of the transcript at file. Tool inputs and
	// results are cut to maxText characters (0: never).
	Read(file string, maxText int) ([]domain.Entry, error)
	// Search looks for query (case ignored) in the prompts and replies of
	// the transcript at file.
	Search(file, query string) (SearchHit, error)
	// Delete removes a session and what Claude Code keeps about it in
	// configDir, and returns the paths it deleted.
	Delete(configDir string, s domain.Session) ([]string, error)
}

// Output is what a finished run of Claude Code printed.
type Output struct {
	Code   int
	Stdout string
	Stderr string
}

// problem is the first line it printed, to say why it failed.
func (o Output) problem() string {
	for _, text := range []string{o.Stdout, o.Stderr} {
		if line, _, _ := strings.Cut(strings.TrimSpace(text), "\n"); line != "" {
			return strings.TrimSpace(line)
		}
	}
	return fmt.Sprintf("Claude Code ended with exit code %d", o.Code)
}

// Claude is Claude Code itself.
type Claude interface {
	// Available reports whether 'claude' is on PATH.
	Available() bool
	// Run starts claude with args and waits for it; it returns its exit code.
	Run(ctx context.Context, target RunTarget, args []string) (int, error)
	// Output runs claude in the background with stdin as its input, and
	// returns what it printed. A non-zero exit code is not an error.
	Output(ctx context.Context, target RunTarget, args []string, stdin string) (Output, error)
}

// Confirm asks the user to type expected to go on.
type Confirm func(prompt, expected string) bool
