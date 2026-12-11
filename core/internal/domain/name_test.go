package domain

import (
	"errors"
	"testing"
)

func TestParseName(t *testing.T) {
	valid := []string{"work", "personal", "client-a", "a", "0", "a1-b2"}
	for _, s := range valid {
		if _, err := ParseName(s); err != nil {
			t.Errorf("ParseName(%q) = %v, want ok", s, err)
		}
	}

	tests := []struct {
		in   string
		want error
	}{
		{"", ErrMissingName},
		{"main", ErrReservedName},
		{"code", ErrReservedName},
		{"instance", ErrReservedName},
		{"instances", ErrReservedName},
		{"../evil", ErrInvalidName},
		{"a/b", ErrInvalidName},
		{`a\b`, ErrInvalidName},
		{"Work", ErrInvalidName},
		{"a b", ErrInvalidName},
		{"a;touch x", ErrInvalidName},
		{"$(id)", ErrInvalidName},
		{".hidden", ErrInvalidName},
		{"-rf", ErrInvalidName},
		{"work.cmd", ErrInvalidName},
		{"wörk", ErrInvalidName},
	}
	for _, tt := range tests {
		if _, err := ParseName(tt.in); !errors.Is(err, tt.want) {
			t.Errorf("ParseName(%q) = %v, want %v", tt.in, err, tt.want)
		}
	}
}

func TestParseTargetAllowsMain(t *testing.T) {
	n, err := ParseTarget("main")
	if err != nil || !n.IsMain() {
		t.Fatalf("ParseTarget(main) = %q, %v", n, err)
	}
	if _, err := ParseTarget("code"); err == nil {
		t.Fatal("ParseTarget(code) should fail")
	}
}

func TestCommand(t *testing.T) {
	if got := Name("work").Command(); got != "claude-work" {
		t.Errorf("Command() = %q", got)
	}
	if got := Name(MainName).Command(); got != "claude" {
		t.Errorf("main Command() = %q", got)
	}
	if got := (Instance{Name: "work", Removed: true}).Command(); got != "" {
		t.Errorf("removed Command() = %q", got)
	}
}
