package platform

import (
	"path/filepath"
	"strings"
	"testing"
)

func TestNewDefaultsAndOverrides(t *testing.T) {
	home := filepath.Join("x", "home")
	p := New("linux", home, func(string) string { return "" })
	if p.BinDir != filepath.Join(home, ".local", "bin") || p.InstancesDir != filepath.Join(home, ".claude-instances") {
		t.Fatalf("defaults: %+v", p)
	}
	env := map[string]string{EnvBinDir: "/b", EnvInstancesDir: "/i"}
	p = New("linux", home, func(k string) string { return env[k] })
	if p.BinDir != "/b" || p.InstancesDir != "/i" {
		t.Fatalf("overrides: %+v", p)
	}
}

func TestOnPath(t *testing.T) {
	dir := t.TempDir()
	sep := string(filepath.ListSeparator)
	p := Paths{OS: "linux"}
	if !p.OnPath(dir, strings.Join([]string{"/nope", dir + string(filepath.Separator)}, sep)) {
		t.Fatal("trailing separator should not matter")
	}
	if p.OnPath(dir, "/nope"+sep+sep) {
		t.Fatal("not on PATH")
	}
	w := Paths{OS: "windows"}
	if !w.OnPath(strings.ToUpper(dir), dir) {
		t.Fatal("Windows paths ignore case")
	}
}
