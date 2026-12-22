package filesystem

import (
	"bytes"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"github.com/ribeirohugo/claude-instances/core/internal/domain"
)

// ---- sync ---------------------------------------------------------------------------
// What 'claude-instances sync' compares and copies between config folders.

// Entries lists the items in dir that are files, and the entries of those
// that are folders, as slash-separated paths.
func (c Configs) Entries(dir string, items []string) ([]string, error) {
	var out []string
	for _, item := range items {
		st, err := os.Stat(filepath.Join(dir, item))
		if errors.Is(err, fs.ErrNotExist) {
			continue
		}
		if err != nil {
			return nil, err
		}
		if !st.IsDir() {
			if st.Mode().IsRegular() {
				out = append(out, item)
			}
			continue
		}
		entries, err := os.ReadDir(filepath.Join(dir, item))
		if err != nil {
			return nil, err
		}
		for _, e := range entries {
			out = append(out, item+"/"+e.Name())
		}
	}
	slices.Sort(out)
	return out, nil
}

// SameItem compares item in fromDir and in the config folder of to.
func (c Configs) SameItem(from domain.Name, fromDir string, to domain.Name, item string) (bool, error) {
	if !filepath.IsLocal(filepath.FromSlash(item)) {
		return false, fmt.Errorf("not a path in a config folder: %s", item)
	}
	a, err := treeFiles(filepath.Join(fromDir, filepath.FromSlash(item)))
	if err != nil {
		return false, err
	}
	b, err := treeFiles(filepath.Join(c.Dir(to), filepath.FromSlash(item)))
	if err != nil {
		return false, err
	}
	if len(a) != len(b) {
		return false, nil
	}
	for rel, data := range a {
		other, ok := b[rel]
		if !ok {
			return false, nil
		}
		switch filepath.ToSlash(filepath.Join(filepath.FromSlash(item), rel)) {
		case "settings.json":
			// The badge of each names the instance, and sync keeps that of to.
			data, other = withoutBadge(data, from), withoutBadge(other, to)
		case domain.ShareFile:
			data, other = withoutShareLine(data), withoutShareLine(other)
		}
		if !bytes.Equal(bytes.ReplaceAll(data, []byte("\r\n"), []byte("\n")), bytes.ReplaceAll(other, []byte("\r\n"), []byte("\n"))) {
			return false, nil
		}
	}
	return true, nil
}

// withoutBadge is settings.json without the lines AddBadge writes for name.
func withoutBadge(data []byte, name domain.Name) []byte {
	lines := strings.Split(strings.ReplaceAll(string(data), "\r\n", "\n"), "\n")
	lines = slices.DeleteFunc(lines, func(l string) bool {
		l = strings.TrimSuffix(strings.TrimSpace(l), ",")
		return l == badgeStatus(name) || l == badgeNotice(name)
	})
	return []byte(strings.Join(lines, "\n"))
}

// withoutShareLine is the text of an instructions file as it would be
// without the share line (and the blank line AddShare puts after it).
func withoutShareLine(data []byte) []byte {
	lines := strings.Split(strings.ReplaceAll(string(data), "\r\n", "\n"), "\n")
	for i, l := range lines {
		if isShareLine(l) {
			lines = slices.Delete(lines, i, i+1)
			if i < len(lines) && strings.TrimSpace(lines[i]) == "" {
				lines = slices.Delete(lines, i, i+1)
			}
			break
		}
	}
	return []byte(strings.Join(lines, "\n"))
}

// treeFiles reads a file, or every file under a folder, by path relative to
// it ("." for a file).
func treeFiles(root string) (map[string][]byte, error) {
	out := map[string][]byte{}
	err := filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() && path != root {
			return nil
		}
		st, err := os.Stat(path) // follows links, like copyTree does
		if err != nil || !st.Mode().IsRegular() {
			return nil //nolint:nilerr // a broken link or a socket is not config.
		}
		data, err := os.ReadFile(path) //nolint:gosec // the user's own config.
		if err != nil {
			return err
		}
		rel, err := filepath.Rel(root, path)
		if err != nil {
			return err
		}
		out[filepath.ToSlash(rel)] = data
		return nil
	})
	if errors.Is(err, fs.ErrNotExist) {
		return out, nil
	}
	return out, err
}

// Replace replaces item in the config folder of name with a copy from srcDir.
func (c Configs) Replace(srcDir string, name domain.Name, item string) error {
	rel := filepath.FromSlash(item)
	if !filepath.IsLocal(rel) {
		return fmt.Errorf("not a path in a config folder: %s", item)
	}
	dir := c.Dir(name)
	dst := filepath.Join(dir, rel)
	if err := os.MkdirAll(filepath.Dir(dst), 0o700); err != nil {
		return err
	}
	// A folder of the instance may be a link to another one (skills shared
	// with main): writing there would change that one too.
	realDir, err := filepath.EvalSymlinks(dir)
	if err != nil {
		return err
	}
	realParent, err := filepath.EvalSymlinks(filepath.Dir(dst))
	if err != nil {
		return err
	}
	if r, err := filepath.Rel(realDir, realParent); err != nil || !filepath.IsLocal(r) {
		return fmt.Errorf("%s is a link to %s, outside the config folder of '%s'; sync does not write there", filepath.Dir(dst), realParent, name)
	}
	// Copied next to it first, so that a copy that fails leaves the old one.
	tmp, err := os.MkdirTemp(dir, ".sync-*")
	if err != nil {
		return err
	}
	keep := false
	defer func() {
		if !keep {
			_ = os.RemoveAll(tmp)
		}
	}()
	fresh := filepath.Join(tmp, filepath.Base(rel))
	if err := copyTree(filepath.Join(srcDir, rel), fresh); err != nil {
		return err
	}
	// A link itself is moved, never what it points at.
	old := filepath.Join(tmp, "old")
	if filepath.Base(rel) == "old" {
		old += "-1"
	}
	if err := os.Rename(dst, old); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	if err := os.Rename(fresh, dst); err != nil {
		if back := os.Rename(old, dst); back != nil && !errors.Is(back, fs.ErrNotExist) {
			keep = true
			return fmt.Errorf("%w; what '%s' had is in %s", err, name, old)
		}
		return err
	}
	return nil
}

// HasBadge reports whether settings.json shows the badge of name.
func (c Configs) HasBadge(name domain.Name) bool {
	data, err := os.ReadFile(filepath.Join(c.Dir(name), "settings.json"))
	return err == nil && strings.Contains(string(data), `"echo claude-`+string(name)+`"`)
}
