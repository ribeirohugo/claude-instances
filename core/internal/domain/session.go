package domain

import (
	"errors"
	"regexp"
	"strings"
	"time"
)

// Session is one Claude Code conversation, kept by Claude Code in the
// instance's config folder (projects/<folder>/<id>.jsonl).
type Session struct {
	ID string
	// Instance is the instance the session belongs to.
	Instance Name
	// Cwd is the folder Claude Code ran in. 'claude --resume' finds the
	// session from there.
	Cwd string
	// Title is the name given with /rename, else Claude Code's own title,
	// else the first prompt.
	Title       string
	FirstPrompt string
	LastPrompt  string
	GitBranch   string
	Started     time.Time
	Updated     time.Time
	SizeBytes   int64
	// File is the transcript file.
	File string
	// Live is true while a Claude Code process has the session open.
	Live bool
}

// ShortID is the first part of the ID, enough to tell sessions apart.
func (s Session) ShortID() string {
	if len(s.ID) > 8 {
		return s.ID[:8]
	}
	return s.ID
}

// EntryKind says what an entry of a transcript is.
type EntryKind string

// Kinds of transcript entries.
const (
	// EntryPrompt is a message the user typed.
	EntryPrompt EntryKind = "prompt"
	// EntryReply is text Claude wrote.
	EntryReply EntryKind = "reply"
	// EntryThinking is Claude's visible reasoning.
	EntryThinking EntryKind = "thinking"
	// EntryToolCall is a tool Claude used; Text sums up its input.
	EntryToolCall EntryKind = "tool-call"
	// EntryToolResult is what the tool returned.
	EntryToolResult EntryKind = "tool-result"
	// EntryCommand is a slash command the user ran, e.g. /model.
	EntryCommand EntryKind = "command"
	// EntryCommandOutput is what a slash command printed.
	EntryCommandOutput EntryKind = "command-output"
	// EntryNotice is a note from Claude Code: an interruption, a background task.
	EntryNotice EntryKind = "notice"
	// EntrySummary is the summary that replaced older messages when the
	// conversation was compacted.
	EntrySummary EntryKind = "summary"
)

// Entry is one item of a transcript.
type Entry struct {
	Kind EntryKind
	Time time.Time
	Text string
	// Tool is the tool's name, for tool calls and results.
	Tool string
	// IsError is true for a tool result that reported a failure.
	IsError bool
	// Truncated is true when Text was cut short.
	Truncated bool
}

// IsMessage reports whether the entry is part of the conversation itself
// (a prompt or a reply), not a tool or a note.
func (e Entry) IsMessage() bool { return e.Kind == EntryPrompt || e.Kind == EntryReply }

// Transcript is a session with its entries.
type Transcript struct {
	Session Session
	Entries []Entry
}

// ErrInvalidSession is wrapped by errors for session IDs that are not one.
var ErrInvalidSession = errors.New("invalid session id")

// ErrSessionLive means a Claude Code process has the session open.
var ErrSessionLive = errors.New("session is in use")

// sessionID is a full session ID (a UUID); sessionPrefix is the start of one.
var (
	sessionID     = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)
	sessionPrefix = regexp.MustCompile(`^[0-9a-f][0-9a-f-]{0,35}$`)
)

// IsSessionID reports whether s is a full session ID.
func IsSessionID(s string) bool { return sessionID.MatchString(s) }

// ParseSessionPrefix validates s as a session ID or the start of one (at least
// 4 characters), lowercased.
func ParseSessionPrefix(s string) (string, error) {
	p := strings.ToLower(strings.TrimSpace(s))
	if len(p) < 4 || !sessionPrefix.MatchString(p) {
		return "", Errorf(ErrInvalidSession, "invalid session id '%s': give the id, or its first characters (at least 4)", s)
	}
	return p, nil
}
