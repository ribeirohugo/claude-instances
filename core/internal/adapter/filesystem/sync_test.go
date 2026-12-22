package filesystem

import (
	"os"
	"path/filepath"
	"testing"
)

func TestReplaceKeepsTheOldItemWhenTheCopyFails(t *testing.T) {
	c := configsIn(t)
	dir, src := c.Dir("work"), t.TempDir()
	old := filepath.Join(dir, "skills", "review", "SKILL.md")
	if err := os.MkdirAll(filepath.Dir(old), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(old, []byte("mine"), 0o600); err != nil {
		t.Fatal(err)
	}

	// The source is gone by the time it is copied.
	if err := c.Replace(src, "work", "skills/review"); err == nil {
		t.Fatal("no error")
	}
	if data, err := os.ReadFile(old); err != nil || string(data) != "mine" {
		t.Fatalf("the old skill was lost: %q, %v", data, err)
	}
	entries, err := os.ReadDir(dir)
	if err != nil || len(entries) != 1 {
		t.Fatalf("left behind: %v, %v", entries, err)
	}
	if err := c.Replace(src, "work", "../x"); err == nil {
		t.Fatal("wrote outside the config folder")
	}
}
