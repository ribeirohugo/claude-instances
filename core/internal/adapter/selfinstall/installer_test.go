package selfinstall

import (
	"os"
	"path/filepath"
	"testing"
)

func TestScriptVersion(t *testing.T) {
	dir := t.TempDir()
	tests := []struct {
		file, text, want string
		script           bool
	}{
		{"claude-instances", "#!/bin/sh\nset -eu\n\nVERSION=1.3.0\n", "1.3.0", true},
		{"claude-instances.ps1", "$ErrorActionPreference = 'Stop'\r\n$Version   = '1.2.0'\r\n", "1.2.0", true},
		{"claude-instances.exe", "MZ\x90\x00binary", "", false},
	}
	for _, tt := range tests {
		p := filepath.Join(dir, tt.file)
		if err := os.WriteFile(p, []byte(tt.text), 0o600); err != nil {
			t.Fatal(err)
		}
		got, ok := scriptVersion(p)
		if got != tt.want || ok != tt.script {
			t.Errorf("scriptVersion(%s) = %q, %v; want %q, %v", tt.file, got, ok, tt.want, tt.script)
		}
	}
}
