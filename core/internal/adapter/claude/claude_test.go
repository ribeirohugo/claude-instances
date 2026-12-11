package claude

import (
	"slices"
	"testing"

	"github.com/ribeirohugo/claude-instances/core/internal/usecase"
)

func TestEnviron(t *testing.T) {
	base := []string{"PATH=/bin", "CLAUDE_CONFIG_DIR=/old", "CLAUDE_INSTANCE=old"}

	got := Environ(base, usecase.RunTarget{ConfigDir: "/cfg/work", Instance: "work"})
	want := []string{"PATH=/bin", "CLAUDE_CONFIG_DIR=/cfg/work", "CLAUDE_INSTANCE=work"}
	if !slices.Equal(got, want) {
		t.Fatalf("instance: %v, want %v", got, want)
	}

	// main runs with the variables unset.
	if got := Environ(base, usecase.RunTarget{}); !slices.Equal(got, []string{"PATH=/bin"}) {
		t.Fatalf("main: %v", got)
	}
}
