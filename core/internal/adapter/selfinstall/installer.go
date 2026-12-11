// Package selfinstall puts the claude-instances program in the bin folder
// (~/.local/bin), next to the instance launchers, and finds what is there.
package selfinstall

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"github.com/ribeirohugo/claude-instances/core/internal/platform"
	"github.com/ribeirohugo/claude-instances/core/internal/usecase"
)

// Command is the name of the installed command; Alias is kept for 1.0 users.
const (
	Command = "claude-instances"
	Alias   = "claude-instance"
)

// Installer implements usecase.Installer on the local file system.
type Installer struct {
	Dirs platform.Paths
}

var _ usecase.Installer = Installer{}

func (i Installer) exe(name string) string {
	if i.Dirs.Windows() {
		return name + ".exe"
	}
	return name
}

// Target is where the program is installed.
func (i Installer) Target() string { return filepath.Join(i.Dirs.BinDir, i.exe(Command)) }

// legacyScript is where the PowerShell installer put the script on Windows.
func (i Installer) legacyScript() string {
	return filepath.Join(i.Dirs.Home, ".local", "share", "claude-instances", "claude-instances.ps1")
}

// Find returns the claude-instances in the bin folder: this program, or the
// earlier sh / PowerShell script.
func (i Installer) Find() (usecase.Installation, bool) {
	target := i.Target()
	if isFile(target) {
		if v, ok := scriptVersion(target); ok {
			return usecase.Installation{Path: target, Version: v, Kind: usecase.KindScript}, true
		}
		return usecase.Installation{Path: target, Version: binaryVersion(target), Kind: usecase.KindBinary}, true
	}
	if i.Dirs.Windows() {
		cmd := filepath.Join(i.Dirs.BinDir, Command+".cmd")
		if isFile(cmd) {
			v, _ := scriptVersion(i.legacyScript())
			return usecase.Installation{Path: cmd, Version: v, Kind: usecase.KindScript}, true
		}
	}
	return usecase.Installation{}, false
}

var scriptVersionLine = regexp.MustCompile(`(?i)^\$?Version\s*=\s*['"]?([\w.-]+)['"]?\s*$`)

// scriptVersion reads the version written in a CLI script (VERSION=1.3.0 or
// $Version = '1.3.0'). ok is false when path is not a script.
func scriptVersion(path string) (version string, ok bool) {
	f, err := os.Open(path) //nolint:gosec // a file in the bin folder.
	if err != nil {
		return "", false
	}
	defer func() { _ = f.Close() }()
	r := bufio.NewReader(f)
	head, _ := r.Peek(2)
	isPS := strings.EqualFold(filepath.Ext(path), ".ps1")
	if string(head) != "#!" && !isPS {
		return "", false
	}
	sc := bufio.NewScanner(r)
	for sc.Scan() {
		if m := scriptVersionLine.FindStringSubmatch(strings.TrimSpace(sc.Text())); m != nil {
			return m[1], true
		}
	}
	return "", true
}

var versionOutput = regexp.MustCompile(`claude-instances\s+(\S+)`)

// binaryVersion asks an installed program for its version.
func binaryVersion(path string) string {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	out, err := exec.CommandContext(ctx, path, "version").Output()
	if err != nil {
		return ""
	}
	if m := versionOutput.FindSubmatch(out); m != nil {
		return string(m[1])
	}
	return ""
}

// Install copies src into the bin folder. A running program cannot be
// overwritten on Windows, but it can be renamed: the old copy is moved
// aside first and deleted when possible.
func (i Installer) Install(src string) (string, error) {
	if err := os.MkdirAll(i.Dirs.BinDir, 0o755); err != nil { //nolint:gosec // a bin folder on PATH is readable by all, like ~/.local/bin is.
		return "", err
	}
	target := i.Target()
	tmp := target + ".new"
	if err := copyExecutable(src, tmp); err != nil {
		_ = os.Remove(tmp)
		return "", err
	}
	old := target + ".old"
	_ = os.Remove(old)
	if isFile(target) {
		if err := os.Rename(target, old); err != nil {
			_ = os.Remove(tmp)
			return "", fmt.Errorf("could not replace %s: %w", target, err)
		}
	}
	if err := os.Rename(tmp, target); err != nil {
		_ = os.Rename(old, target)
		_ = os.Remove(tmp)
		return "", err
	}
	_ = os.Remove(old) // Fails while the old copy runs; the next install removes it.

	i.removeLegacy()
	if err := i.writeAliases(); err != nil {
		return target, err
	}
	return target, nil
}

func copyExecutable(src, dst string) error {
	in, err := os.Open(src) //nolint:gosec // the running program.
	if err != nil {
		return err
	}
	defer func() { _ = in.Close() }()
	out, err := os.OpenFile(dst, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o755) //nolint:gosec // an executable must be executable.
	if err != nil {
		return err
	}
	if _, err := io.Copy(out, in); err != nil {
		_ = out.Close()
		return err
	}
	if err := out.Close(); err != nil {
		return err
	}
	return os.Chmod(dst, 0o755) //nolint:gosec // see above.
}

// writeAliases writes claude-instance, which runs claude-instances.
func (i Installer) writeAliases() error {
	if i.Dirs.Windows() {
		cmd := "@echo off\r\n\"%~dp0" + i.exe(Command) + "\" %*\r\n"
		if err := os.WriteFile(filepath.Join(i.Dirs.BinDir, Alias+".cmd"), []byte(cmd), 0o644); err != nil { //nolint:gosec // a launcher anyone may read.
			return err
		}
		// Git Bash.
		sh := "#!/bin/sh\nexec \"$(dirname \"$0\")/" + i.exe(Command) + "\" \"$@\"\n"
		return os.WriteFile(filepath.Join(i.Dirs.BinDir, Alias), []byte(sh), 0o755) //nolint:gosec // see above.
	}
	sh := "#!/bin/sh\nexec claude-instances \"$@\"\n"
	return os.WriteFile(filepath.Join(i.Dirs.BinDir, Alias), []byte(sh), 0o755) //nolint:gosec // see above.
}

// legacyFiles are what the PowerShell installer left on Windows. They would
// otherwise shadow the program: Git Bash runs 'claude-instances' before
// 'claude-instances.exe'.
func (i Installer) legacyFiles() []string {
	if !i.Dirs.Windows() {
		return nil
	}
	return []string{
		filepath.Join(i.Dirs.BinDir, Command+".cmd"),
		filepath.Join(i.Dirs.BinDir, Command),
	}
}

func (i Installer) legacyDirs() []string {
	share := filepath.Join(i.Dirs.Home, ".local", "share")
	return []string{filepath.Join(share, "claude-instances"), filepath.Join(share, "claude-instance")}
}

// removeLegacy deletes the wrappers and script of a script installation.
// Only files that run claude-instances are touched.
func (i Installer) removeLegacy() []string {
	var removed []string
	for _, p := range i.legacyFiles() {
		if runsUs(p) && os.Remove(p) == nil {
			removed = append(removed, p)
		}
	}
	if i.Dirs.Windows() {
		for _, d := range i.legacyDirs() {
			if isFile(filepath.Join(d, filepath.Base(d)+".ps1")) && os.RemoveAll(d) == nil {
				removed = append(removed, d)
			}
		}
	}
	return removed
}

// runsUs reports whether a small wrapper file starts claude-instances.
func runsUs(path string) bool {
	st, err := os.Stat(path)
	if err != nil || !st.Mode().IsRegular() || st.Size() > 4096 {
		return false
	}
	data, err := os.ReadFile(path) //nolint:gosec // a file in the bin folder.
	return err == nil && strings.Contains(string(data), Command)
}

// Uninstall removes the program, its aliases and any script installation.
func (i Installer) Uninstall() ([]string, error) {
	var removed []string
	var errs []error
	target := i.Target()
	if isFile(target) {
		if err := removeExecutable(target); err != nil {
			errs = append(errs, err)
		} else {
			removed = append(removed, target)
		}
	}
	_ = os.Remove(target + ".old")
	aliases := []string{filepath.Join(i.Dirs.BinDir, Alias)}
	if i.Dirs.Windows() {
		aliases = append(aliases, filepath.Join(i.Dirs.BinDir, Alias+".cmd"))
	}
	for _, p := range aliases {
		if runsUs(p) {
			if err := os.Remove(p); err != nil {
				errs = append(errs, err)
			} else {
				removed = append(removed, p)
			}
		}
	}
	removed = append(removed, i.removeLegacy()...)
	return removed, errors.Join(errs...)
}

// removeExecutable deletes a program that may be running. Windows refuses
// to delete a running program but lets it be moved; it is moved to the temp
// folder, which Windows cleans up.
func removeExecutable(path string) error {
	err := os.Remove(path)
	if err == nil || errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	aside := filepath.Join(os.TempDir(), fmt.Sprintf("%s-%d.old", filepath.Base(path), time.Now().UnixNano()))
	if os.Rename(path, aside) == nil {
		return nil
	}
	if os.Rename(path, path+".old") == nil {
		return nil
	}
	return err
}

// SameFile reports whether a and b are the same file.
func (Installer) SameFile(a, b string) bool {
	sa, errA := os.Stat(a)
	sb, errB := os.Stat(b)
	return errA == nil && errB == nil && os.SameFile(sa, sb)
}

func isFile(p string) bool {
	st, err := os.Stat(p)
	return err == nil && st.Mode().IsRegular()
}
