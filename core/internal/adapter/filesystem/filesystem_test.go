package filesystem

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/ribeirohugo/claude-instances/core/internal/domain"
	"github.com/ribeirohugo/claude-instances/core/internal/platform"
	"github.com/ribeirohugo/claude-instances/core/internal/usecase"
)

func TestCmdLauncher(t *testing.T) {
	got := CmdLauncher("work", `C:\Users\me\.claude-instances\work`, `C:\Users\me`)
	want := "@echo off\r\nrem claude-instance-managed\r\nrem Claude Code instance 'work'. Manage with: claude-instances\r\n" +
		"set \"CLAUDE_CONFIG_DIR=%USERPROFILE%\\.claude-instances\\work\"\r\nset \"CLAUDE_INSTANCE=work\"\r\nclaude %*\r\n"
	if got != want {
		t.Fatalf("got:\n%q\nwant:\n%q", got, want)
	}
	// Outside the profile folder the path is written as it is.
	if got := CmdLauncher("work", `D:\cfg\work`, `C:\Users\me`); !strings.Contains(got, `set "CLAUDE_CONFIG_DIR=D:\cfg\work"`) {
		t.Fatal(got)
	}
}

func TestShLauncher(t *testing.T) {
	got := ShLauncher("work", "/home/me/.claude-instances/work", "/home/me")
	want := "#!/bin/sh\n# claude-instance-managed\n# Claude Code instance 'work'. Manage with: claude-instances\n" +
		"CLAUDE_INSTANCE=work CLAUDE_CONFIG_DIR=\"$HOME/.claude-instances/work\" exec claude \"$@\"\n"
	if got != want {
		t.Fatalf("got:\n%q\nwant:\n%q", got, want)
	}
	if got := ShLauncher("work", "/srv/cfg/work", "/home/me"); !strings.Contains(got, `CLAUDE_CONFIG_DIR="/srv/cfg/work"`) {
		t.Fatal(got)
	}
}

func TestLaunchersPerOS(t *testing.T) {
	for _, goos := range []string{"linux", "darwin", "windows"} {
		home := t.TempDir()
		l := Launchers{Dirs: platform.New(goos, home, func(string) string { return "" })}
		if err := l.Write("work", filepath.Join(home, ".claude-instances", "work")); err != nil {
			t.Fatal(err)
		}
		want := 1
		if goos == "windows" {
			want = 2
		}
		if got := l.Existing("work"); len(got) != want {
			t.Fatalf("%s: launchers %v, want %d", goos, got, want)
		}
		names, err := l.List()
		if err != nil || len(names) != 1 || names[0] != "work" {
			t.Fatalf("%s: List() = %v, %v", goos, names, err)
		}
		if err := l.Remove("work"); err != nil || len(l.Existing("work")) != 0 {
			t.Fatalf("%s: Remove left %v (%v)", goos, l.Existing("work"), err)
		}
	}
}

func configsIn(t *testing.T) Configs {
	t.Helper()
	return Configs{Dirs: platform.New("linux", t.TempDir(), func(string) string { return "" })}
}

func TestAddBadgeKeepsCRLF(t *testing.T) {
	c := configsIn(t)
	f := filepath.Join(c.Dir("work"), "settings.json")
	if err := os.MkdirAll(filepath.Dir(f), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(f, []byte("{\r\n  \"model\": \"opus\"\r\n}\r\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	_, res, err := c.AddBadge("work")
	if err != nil || res != usecase.BadgeAdded {
		t.Fatalf("AddBadge = %v, %v", res, err)
	}
	data, _ := os.ReadFile(f)
	if strings.Contains(strings.ReplaceAll(string(data), "\r\n", ""), "\n") {
		t.Fatalf("mixed line endings: %q", data)
	}
	// A second time there is nothing left to add.
	if _, res, _ := c.AddBadge("work"); res != usecase.BadgeKept {
		t.Fatalf("second AddBadge = %v", res)
	}
}

func TestMoveBadge(t *testing.T) {
	c := configsIn(t)
	if _, _, err := c.AddBadge("new"); err != nil {
		t.Fatal(err)
	}
	f := filepath.Join(c.Dir("new"), "settings.json")
	data, _ := os.ReadFile(f)
	// Pretend it was written for "old".
	_ = os.WriteFile(f, []byte(strings.ReplaceAll(string(data), "new", "old")), 0o600)
	if err := c.MoveBadge("old", "new"); err != nil {
		t.Fatal(err)
	}
	data, _ = os.ReadFile(f)
	if strings.Contains(string(data), "old") {
		t.Fatalf("badge not moved: %s", data)
	}
}

func TestTaggedSkipsForeignFolders(t *testing.T) {
	c := configsIn(t)
	if err := c.Tag("work"); err != nil {
		t.Fatal(err)
	}
	for _, d := range []string{"not-ours", ".hidden", "Upper"} {
		_ = os.MkdirAll(filepath.Join(c.Dirs.InstancesDir, d), 0o700)
	}
	_ = os.WriteFile(filepath.Join(c.Dirs.InstancesDir, "Upper", TagFile), []byte("x"), 0o600)
	got, err := c.Tagged()
	if err != nil || len(got) != 1 || got[0] != domain.Name("work") {
		t.Fatalf("Tagged() = %v, %v", got, err)
	}
}

func TestStateRead(t *testing.T) {
	f := filepath.Join(t.TempDir(), ".claude.json")
	if acct, used := (State{}).Read(f); acct.Email != "" || !used.IsZero() {
		t.Fatal("missing file should give nothing")
	}
	_ = os.WriteFile(f, []byte(`{"oauthAccount": {"emailAddress" : "a@b.c", "organizationName":"Org"}}`), 0o600)
	acct, used := (State{}).Read(f)
	if acct.Email != "a@b.c" || acct.Org != "Org" || time.Since(used) > time.Minute {
		t.Fatalf("Read = %+v, %v", acct, used)
	}
}
