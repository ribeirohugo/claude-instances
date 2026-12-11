// Package platform knows where things live on each operating system: the
// home folder, the folder launchers go in and the instance config folders.
package platform

import (
	"os"
	"path/filepath"
	"runtime"
	"strings"
)

// Environment variables that change where claude-instances keeps its files.
const (
	// EnvBinDir is the folder launchers are written to (default ~/.local/bin).
	EnvBinDir = "CLAUDE_INSTANCE_BIN"
	// EnvInstancesDir is the folder instance config folders live in
	// (default ~/.claude-instances).
	EnvInstancesDir = "CLAUDE_INSTANCES_DIR"
)

// Paths are the folders and files claude-instances works with.
type Paths struct {
	// OS is the target operating system, as runtime.GOOS names it.
	OS string
	// Home is the user's home folder.
	Home string
	// BinDir holds the launchers (claude-<name>) and claude-instances itself.
	BinDir string
	// InstancesDir holds one config folder per instance.
	InstancesDir string
	// MainConfigDir is the main Claude Code's config folder, ~/.claude.
	MainConfigDir string
	// MainStateFile is the main Claude Code's state file. Claude Code keeps
	// it next to the config folder, not in it.
	MainStateFile string
}

// Windows reports whether the paths are for Windows.
func (p Paths) Windows() bool { return p.OS == "windows" }

// New builds the paths for the given OS, home folder and environment lookup.
// Tests pass their own values; Detect uses the real ones.
func New(goos, home string, getenv func(string) string) Paths {
	p := Paths{
		OS:            goos,
		Home:          home,
		BinDir:        getenv(EnvBinDir),
		InstancesDir:  getenv(EnvInstancesDir),
		MainConfigDir: filepath.Join(home, ".claude"),
		MainStateFile: filepath.Join(home, ".claude.json"),
	}
	if p.BinDir == "" {
		p.BinDir = filepath.Join(home, ".local", "bin")
	}
	if p.InstancesDir == "" {
		p.InstancesDir = filepath.Join(home, ".claude-instances")
	}
	return p
}

// Detect returns the paths of the running system.
func Detect() (Paths, error) {
	home, err := os.UserHomeDir()
	if err != nil {
		return Paths{}, err
	}
	return New(runtime.GOOS, home, os.Getenv), nil
}

// OnPath reports whether dir is one of the folders in the PATH list.
func (p Paths) OnPath(dir, pathList string) bool {
	want := p.normalize(dir)
	for _, entry := range filepath.SplitList(pathList) {
		if entry != "" && p.normalize(entry) == want {
			return true
		}
	}
	return false
}

func (p Paths) normalize(dir string) string {
	if abs, err := filepath.Abs(dir); err == nil {
		dir = abs
	}
	dir = strings.TrimRight(filepath.Clean(dir), `/\`)
	if p.Windows() {
		dir = strings.ToLower(dir)
	}
	return dir
}
