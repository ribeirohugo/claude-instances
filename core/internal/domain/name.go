// Package domain holds the core rules of claude-instances: what an instance
// is and which names it may have. It depends on nothing else in the module.
package domain

import (
	"errors"
	"fmt"
	"regexp"
)

// MainName is the original Claude Code ('claude', ~/.claude). It is listed and
// inspected like an instance, but never created, renamed or removed.
const MainName = "main"

// Name is a validated instance name: lowercase letters, digits and dashes,
// starting with a letter or digit, and not reserved.
type Name string

func (n Name) String() string { return string(n) }

// IsMain reports whether n is the main Claude Code.
func (n Name) IsMain() bool { return n == MainName }

// Command is the command that starts the instance, e.g. claude-work.
func (n Name) Command() string {
	if n.IsMain() {
		return "claude"
	}
	return "claude-" + string(n)
}

var namePattern = regexp.MustCompile(`^[a-z0-9][a-z0-9-]*$`)

// reserved names would clash with the tool's own commands (claude-instances,
// claude-instance) or with Claude Code (claude-code).
var reserved = map[string]bool{"instance": true, "instances": true, "code": true}

var (
	// ErrMissingName is returned for an empty name.
	ErrMissingName = errors.New("missing instance name (see: claude-instances help)")
	// ErrInvalidName is wrapped by errors for names that break the pattern.
	ErrInvalidName = errors.New("invalid name")
	// ErrReservedName is wrapped by errors for reserved names, main included.
	ErrReservedName = errors.New("reserved name")
)

// ParseName validates s as the name of an instance the tool can manage.
// 'main' is refused: use ParseTarget where main is allowed.
func ParseName(s string) (Name, error) {
	switch {
	case s == "":
		return "", ErrMissingName
	case s == MainName:
		return "", &Error{Kind: ErrReservedName, Msg: fmt.Sprintf("'%s' is your main Claude Code ('claude', ~/.claude), pick another name", s)}
	case !namePattern.MatchString(s):
		return "", &Error{Kind: ErrInvalidName, Msg: fmt.Sprintf("invalid name '%s': use lowercase letters, digits and dashes", s)}
	case reserved[s]:
		return "", &Error{Kind: ErrReservedName, Msg: fmt.Sprintf("'%s' is reserved, pick another name", s)}
	}
	return Name(s), nil
}

// ParseTarget is ParseName that also accepts main, for commands that only
// read an instance or start it.
func ParseTarget(s string) (Name, error) {
	if s == MainName {
		return MainName, nil
	}
	return ParseName(s)
}

// IsValidName reports whether s would pass ParseName.
func IsValidName(s string) bool {
	_, err := ParseName(s)
	return err == nil
}
