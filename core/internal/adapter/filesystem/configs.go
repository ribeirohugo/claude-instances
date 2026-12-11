package filesystem

import (
	"errors"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"github.com/ribeirohugo/claude-instances/core/internal/domain"
	"github.com/ribeirohugo/claude-instances/core/internal/platform"
	"github.com/ribeirohugo/claude-instances/core/internal/usecase"
)

// TagFile marks a config folder as made by claude-instances.
const TagFile = ".claude-instance"

// Configs manages the instance config folders in the instances folder.
type Configs struct {
	Dirs platform.Paths
}

// Dir is the config folder of name.
func (c Configs) Dir(name domain.Name) string {
	return filepath.Join(c.Dirs.InstancesDir, string(name))
}

// Exists reports whether anything exists where the config folder of name goes.
func (c Configs) Exists(name domain.Name) bool {
	_, err := os.Lstat(c.Dir(name))
	return err == nil
}

// DirExists reports whether path is a folder.
func (c Configs) DirExists(path string) bool {
	st, err := os.Stat(path)
	return err == nil && st.IsDir()
}

// Tag writes the tag file into the config folder of name, creating it.
func (c Configs) Tag(name domain.Name) error {
	dir := c.Dir(name)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	return os.WriteFile(filepath.Join(dir, TagFile), []byte(string(name)+"\n"), 0o600)
}

// Tagged returns the names of tagged config folders, sorted.
func (c Configs) Tagged() ([]domain.Name, error) {
	entries, err := os.ReadDir(c.Dirs.InstancesDir)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var out []domain.Name
	for _, e := range entries {
		name, err := domain.ParseName(e.Name())
		if err != nil || !e.IsDir() {
			continue
		}
		if _, err := os.Lstat(filepath.Join(c.Dir(name), TagFile)); err == nil {
			out = append(out, name)
		}
	}
	slices.Sort(out)
	return out, nil
}

// Copy copies domain.CopyItems from srcDir into the config folder of name.
func (c Configs) Copy(srcDir string, name domain.Name) ([]string, error) {
	dst := c.Dir(name)
	if err := os.MkdirAll(dst, 0o700); err != nil {
		return nil, err
	}
	var copied []string
	for _, item := range domain.CopyItems {
		src := filepath.Join(srcDir, item)
		if _, err := os.Lstat(src); err != nil {
			continue
		}
		if err := copyTree(src, filepath.Join(dst, item)); err != nil {
			return copied, err
		}
		copied = append(copied, item)
	}
	return copied, nil
}

// copyTree copies a file or folder, merging into what is already there.
func copyTree(src, dst string) error {
	return filepath.WalkDir(src, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		rel, err := filepath.Rel(src, path)
		if err != nil {
			return err
		}
		target := filepath.Join(dst, rel)
		switch {
		case d.IsDir():
			return os.MkdirAll(target, 0o700)
		case d.Type()&fs.ModeSymlink != 0:
			link, err := os.Readlink(path)
			if err != nil {
				return err
			}
			_ = os.Remove(target)
			if err := os.Symlink(link, target); err == nil { //nolint:gosec // copying the user's own config into a folder of ours.
				return nil
			}
			// No symlinks allowed (Windows without developer mode): copy what it points at.
			if st, err := os.Stat(path); err == nil && st.Mode().IsRegular() {
				return copyFile(path, target, st.Mode().Perm())
			}
			return nil
		case d.Type().IsRegular():
			info, err := d.Info()
			if err != nil {
				return err
			}
			return copyFile(path, target, info.Mode().Perm())
		}
		return nil // Sockets, devices and such are not config.
	})
}

func copyFile(src, dst string, perm fs.FileMode) error {
	in, err := os.Open(src) //nolint:gosec // copying the user's own config.
	if err != nil {
		return err
	}
	defer func() { _ = in.Close() }()
	out, err := os.OpenFile(dst, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, perm) //nolint:gosec // see above.
	if err != nil {
		return err
	}
	if _, err := io.Copy(out, in); err != nil {
		_ = out.Close()
		return err
	}
	return out.Close()
}

// Move renames a config folder.
func (c Configs) Move(from, to domain.Name) error {
	if err := os.MkdirAll(c.Dirs.InstancesDir, 0o700); err != nil {
		return err
	}
	return os.Rename(c.Dir(from), c.Dir(to))
}

// Delete removes the config folder of name.
func (c Configs) Delete(name domain.Name) error {
	return os.RemoveAll(c.Dir(name))
}

// Size is the total size of the regular files under dir.
func (c Configs) Size(dir string) int64 {
	var total int64
	_ = filepath.WalkDir(dir, func(_ string, d fs.DirEntry, err error) error {
		if err != nil {
			return nil //nolint:nilerr // count what can be read.
		}
		if d.Type().IsRegular() {
			if info, err := d.Info(); err == nil {
				total += info.Size()
			}
		}
		return nil
	})
	return total
}

// ---- name badge -----------------------------------------------------------------
// Shows the instance name inside Claude Code: in the status line and as a
// message on the startup screen. Only keys that are not set yet are added,
// so a user's own status line is kept. The file is edited as text, not
// re-encoded, so its formatting and comments stay as they are.

func badgeStatus(name domain.Name) string {
	return `"statusLine": { "type": "command", "command": "echo claude-` + string(name) + `" }`
}

func badgeNotice(name domain.Name) string {
	return `"companyAnnouncements": ["Claude Code instance: ` + string(name) + `"]`
}

// AddBadge adds the name badge to the instance's settings.json.
func (c Configs) AddBadge(name domain.Name) (string, usecase.BadgeResult, error) {
	dir := c.Dir(name)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return "", 0, err
	}
	f := filepath.Join(dir, "settings.json")
	data, err := os.ReadFile(f) //nolint:gosec // the instance's own settings.
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return f, 0, err
	}
	text := string(data)
	if strings.Trim(text, " \t\r\n{}") == "" {
		out := "{\n  " + badgeStatus(name) + ",\n  " + badgeNotice(name) + "\n}\n"
		return f, usecase.BadgeAdded, os.WriteFile(f, []byte(out), 0o600)
	}
	nl := "\n"
	if strings.Contains(text, "\r\n") {
		nl = "\r\n"
	}
	add := ""
	if !strings.Contains(text, `"statusLine"`) {
		add += nl + "  " + badgeStatus(name) + ","
	}
	if !strings.Contains(text, `"companyAnnouncements"`) {
		add += nl + "  " + badgeNotice(name) + ","
	}
	i := strings.IndexByte(text, '{')
	if add == "" || i < 0 {
		return f, usecase.BadgeKept, nil
	}
	// Insert the keys right after the first '{'.
	return f, usecase.BadgeAdded, writeKeepingMode(f, text[:i+1]+add+text[i+1:])
}

// MoveBadge rewrites a badge written for from so it shows to. The settings
// file is the one in the config folder of to.
func (c Configs) MoveBadge(from, to domain.Name) error {
	f := filepath.Join(c.Dir(to), "settings.json")
	data, err := os.ReadFile(f) //nolint:gosec // the instance's own settings.
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	text := strings.NewReplacer(
		`"echo claude-`+string(from)+`"`, `"echo claude-`+string(to)+`"`,
		`"Claude Code instance: `+string(from)+`"`, `"Claude Code instance: `+string(to)+`"`,
	).Replace(string(data))
	if text == string(data) {
		return nil
	}
	return writeKeepingMode(f, text)
}

func writeKeepingMode(path, text string) error {
	perm := fs.FileMode(0o600)
	if st, err := os.Stat(path); err == nil {
		perm = st.Mode().Perm()
	}
	return os.WriteFile(path, []byte(text), perm) //nolint:gosec // the instance's own settings.
}
