// Package filesystem implements the use case ports on the local file system:
// launchers, config folders, the name badge and Claude Code's state file.
// The files it writes are the same as those of the earlier shell and
// PowerShell versions of claude-instances, so either can manage them.
package filesystem

import (
	"bufio"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"

	"github.com/ribeirohugo/claude-instances/core/internal/domain"
	"github.com/ribeirohugo/claude-instances/core/internal/platform"
)

// Marker is on a line of its own in every launcher claude-instances writes.
const Marker = "claude-instance-managed"

// Launchers writes and finds the claude-<name> launchers. Windows gets a
// .cmd launcher (PowerShell and cmd) plus an sh one (Git Bash); other
// systems get the sh one only.
type Launchers struct {
	Dirs platform.Paths
}

func (l Launchers) cmdPath(name domain.Name) string {
	return filepath.Join(l.Dirs.BinDir, "claude-"+string(name)+".cmd")
}

func (l Launchers) shPath(name domain.Name) string {
	return filepath.Join(l.Dirs.BinDir, "claude-"+string(name))
}

// Paths returns the launcher files of name on this system.
func (l Launchers) Paths(name domain.Name) []string {
	if l.Dirs.Windows() {
		return []string{l.cmdPath(name), l.shPath(name)}
	}
	return []string{l.shPath(name)}
}

// Existing returns the launcher files of name that exist.
func (l Launchers) Existing(name domain.Name) []string {
	var out []string
	for _, p := range l.Paths(name) {
		if _, err := os.Lstat(p); err == nil {
			out = append(out, p)
		}
	}
	return out
}

// IsManaged reports whether path is a file with the marker on a line of its own.
func (l Launchers) IsManaged(path string) bool {
	f, err := os.Open(path) //nolint:gosec // path is a launcher in the bin folder.
	if err != nil {
		return false
	}
	defer func() { _ = f.Close() }()
	if st, err := f.Stat(); err != nil || !st.Mode().IsRegular() {
		return false
	}
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		line := strings.TrimRight(sc.Text(), "\r")
		if line == "# "+Marker || line == "rem "+Marker {
			return true
		}
	}
	return false
}

// Write writes the launchers of name. They call 'claude' by name, resolved
// from PATH at run time, so they keep working when Claude Code updates.
func (l Launchers) Write(name domain.Name, configDir string) error {
	if err := os.MkdirAll(l.Dirs.BinDir, 0o755); err != nil { //nolint:gosec // a bin folder on PATH is readable by all, like ~/.local/bin is.
		return err
	}
	if l.Dirs.Windows() {
		if err := writeFile(l.cmdPath(name), CmdLauncher(name, configDir, l.Dirs.Home), 0o644); err != nil {
			return err
		}
		// Git Bash needs forward slashes.
		return writeFile(l.shPath(name), ShLauncher(name, filepath.ToSlash(configDir), ""), 0o755)
	}
	return writeFile(l.shPath(name), ShLauncher(name, configDir, l.Dirs.Home), 0o755)
}

// CmdLauncher is the Windows launcher. Under the profile folder it refers to
// the config folder through %USERPROFILE%.
func CmdLauncher(name domain.Name, configDir, home string) string {
	ref := configDir
	if home != "" && len(configDir) > len(home) && strings.EqualFold(configDir[:len(home)+1], home+`\`) {
		ref = `%USERPROFILE%` + configDir[len(home):]
	}
	lines := []string{
		"@echo off",
		"rem " + Marker,
		fmt.Sprintf("rem Claude Code instance '%s'. Manage with: claude-instances", name),
		fmt.Sprintf(`set "CLAUDE_CONFIG_DIR=%s"`, ref),
		fmt.Sprintf(`set "CLAUDE_INSTANCE=%s"`, name),
		"claude %*",
	}
	return strings.Join(lines, "\r\n") + "\r\n"
}

// ShLauncher is the sh launcher. Under home (when given) it refers to the
// config folder through $HOME.
func ShLauncher(name domain.Name, configDir, home string) string {
	ref := configDir
	if home != "" && strings.HasPrefix(configDir, home+"/") {
		ref = "$HOME/" + strings.TrimPrefix(configDir, home+"/")
	}
	return fmt.Sprintf("#!/bin/sh\n# %s\n# Claude Code instance '%s'. Manage with: claude-instances\nCLAUDE_INSTANCE=%s CLAUDE_CONFIG_DIR=\"%s\" exec claude \"$@\"\n",
		Marker, name, name, ref)
}

var (
	shConfigDir  = regexp.MustCompile(`CLAUDE_CONFIG_DIR="([^"]*)"`)
	cmdConfigDir = regexp.MustCompile(`(?i)set "CLAUDE_CONFIG_DIR=([^"]*)"`)
	msysDrive    = regexp.MustCompile(`^/([a-zA-Z])(/|$)`)
)

// Misdirected returns the managed launchers of name that point Claude Code at
// a folder other than configDir, for example after CLAUDE_INSTANCES_DIR
// changed. A launcher the folder cannot be read from (an older format) is
// not reported.
func (l Launchers) Misdirected(name domain.Name, configDir string) []string {
	want := l.normalize(configDir)
	var out []string
	for _, p := range l.Existing(name) {
		if !l.IsManaged(p) {
			continue
		}
		data, err := os.ReadFile(p) //nolint:gosec // path is a launcher in the bin folder.
		if err != nil {
			continue
		}
		got, ok := l.launcherTarget(string(data), strings.HasSuffix(p, ".cmd"))
		if ok && l.normalize(got) != want {
			out = append(out, p)
		}
	}
	return out
}

// launcherTarget reads the config folder a launcher sets, with $HOME or
// %USERPROFILE% expanded.
func (l Launchers) launcherTarget(text string, cmd bool) (string, bool) {
	if cmd {
		m := cmdConfigDir.FindStringSubmatch(text)
		if m == nil {
			return "", false
		}
		const profile = "%USERPROFILE%"
		if len(m[1]) >= len(profile) && strings.EqualFold(m[1][:len(profile)], profile) {
			return l.Dirs.Home + m[1][len(profile):], true
		}
		return m[1], true
	}
	m := shConfigDir.FindStringSubmatch(text)
	if m == nil {
		return "", false
	}
	dir := m[1]
	for _, v := range []string{"$HOME", "${HOME}"} {
		if rest, ok := strings.CutPrefix(dir, v); ok {
			return l.Dirs.Home + rest, true
		}
	}
	if l.Dirs.Windows() {
		// Git Bash paths such as /c/Users/me.
		dir = msysDrive.ReplaceAllString(dir, "$1:/")
	}
	return dir, true
}

func (l Launchers) normalize(dir string) string {
	dir = filepath.Clean(filepath.FromSlash(dir))
	if l.Dirs.Windows() {
		dir = strings.ToLower(dir)
	}
	return dir
}

// Remove deletes the managed launchers of name.
func (l Launchers) Remove(name domain.Name) error {
	for _, p := range l.Existing(name) {
		if !l.IsManaged(p) {
			continue
		}
		if err := os.Remove(p); err != nil {
			return err
		}
	}
	return nil
}

// List returns the names with a managed launcher in the bin folder, sorted.
func (l Launchers) List() ([]domain.Name, error) {
	entries, err := os.ReadDir(l.Dirs.BinDir)
	if os.IsNotExist(err) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var names []domain.Name
	for _, e := range entries {
		n, ok := strings.CutPrefix(e.Name(), "claude-")
		if !ok || e.IsDir() {
			continue
		}
		if l.Dirs.Windows() {
			n = strings.TrimSuffix(n, ".cmd")
		}
		name, err := domain.ParseName(n)
		if err != nil || slices.Contains(names, name) {
			continue
		}
		if l.IsManaged(filepath.Join(l.Dirs.BinDir, e.Name())) {
			names = append(names, name)
		}
	}
	slices.Sort(names)
	return names, nil
}

// writeFile writes through a temporary file, so a launcher is never left half written.
func writeFile(path, text string, perm os.FileMode) error {
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, []byte(text), perm); err != nil {
		return err
	}
	if err := os.Chmod(tmp, perm); err != nil {
		_ = os.Remove(tmp)
		return err
	}
	if err := os.Rename(tmp, path); err != nil {
		_ = os.Remove(tmp)
		return err
	}
	return nil
}
