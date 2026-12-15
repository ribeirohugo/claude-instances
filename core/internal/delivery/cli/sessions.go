package cli

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/spf13/cobra"

	"github.com/ribeirohugo/claude-instances/core/internal/domain"
	"github.com/ribeirohugo/claude-instances/core/internal/usecase"
)

// ---- sessions ---------------------------------------------------------------------

const sessionsHelp = `List, read, continue and delete the conversations (sessions) Claude Code
kept for an instance. They live in its config folder, under projects/.

  claude-instances sessions                   every instance, newest first
  claude-instances sessions work -s "docker"  sessions of work that mention docker
  claude-instances sessions show work 6f21    read one (the id, or its start)
  claude-instances sessions resume work 6f21  continue it in this terminal
  claude-instances sessions rm work 6f21      delete it

'resume' starts the instance in the folder the session ran in, with
'claude --resume <id>', so it works from anywhere.`

// defaultTextLimit is how much of a tool input or result 'show' prints.
const defaultTextLimit = 2000

// sessionListOptions are the flags of 'sessions' and 'sessions ls'.
type sessionListOptions struct {
	q       usecase.SessionQuery
	here    bool
	asJSON  bool
	project string
}

func (o *sessionListOptions) bind(c *cobra.Command) {
	f := c.Flags()
	f.BoolVarP(&o.q.Removed, "all", "a", false, "also look in the config folders of removed instances")
	f.StringVarP(&o.q.Search, "search", "s", "", "only sessions whose prompts or replies contain this text (reads them in full)")
	f.StringVarP(&o.project, "project", "p", "", "only sessions that ran in this folder or below it")
	f.BoolVar(&o.here, "here", false, "only sessions that ran in the current folder or below it")
	f.IntVarP(&o.q.Limit, "limit", "n", 0, "show only the newest n")
	f.BoolVar(&o.asJSON, "json", false, "print as JSON")
}

func (a *App) sessionsCmd(s *streams) *cobra.Command {
	var opts sessionListOptions
	c := &cobra.Command{
		Use:     "sessions [<name>] | sessions <command>",
		Aliases: []string{"session", "history"},
		Short:   "List, read, resume and delete an instance's conversations",
		Long:    sessionsHelp,
		Args:    noExtraArgs(1),
		RunE: func(_ *cobra.Command, args []string) error {
			return a.listSessions(s, &opts, firstArg(args))
		},
	}
	opts.bind(c)
	c.AddCommand(a.sessionsListCmd(s), a.sessionsShowCmd(s), a.sessionsResumeCmd(), a.sessionsRemoveCmd(s))
	return c
}

func (a *App) sessionsListCmd(s *streams) *cobra.Command {
	var opts sessionListOptions
	c := &cobra.Command{
		Use:     "ls [<name>]",
		Aliases: []string{"list"},
		Short:   "List sessions, newest first (every instance when no name is given)",
		Args:    noExtraArgs(1),
		RunE: func(_ *cobra.Command, args []string) error {
			return a.listSessions(s, &opts, firstArg(args))
		},
	}
	opts.bind(c)
	return c
}

func (a *App) listSessions(s *streams, o *sessionListOptions, name string) error {
	o.q.Instance = name
	if o.q.Limit < 0 {
		return errors.New("--limit must be 0 or more")
	}
	switch {
	case o.here && o.project != "":
		return errors.New("give --project or --here, not both")
	case o.here:
		wd, err := os.Getwd()
		if err != nil {
			return err
		}
		o.q.Project = wd
	case o.project != "":
		abs, err := filepath.Abs(o.project)
		if err != nil {
			return err
		}
		o.q.Project = abs
	}
	list, err := a.Instances.ListSessions(o.q)
	if err != nil {
		return err
	}
	if o.asJSON {
		out := make([]sessionJSON, len(list))
		for i, r := range list {
			out[i] = toSessionJSON(r.Session, o.q.Search != "", r.SearchHit)
		}
		return writeJSON(s, out)
	}
	a.printSessions(s, list, o.q.Search != "")
	return nil
}

func (a *App) printSessions(s *streams, list []usecase.SessionResult, searched bool) {
	if len(list) == 0 {
		s.printf("No sessions found.\n")
		return
	}
	const row = "%-12s %-8s  %-16s  %8s  %-36s  %s\n"
	s.printf(row, "INSTANCE", "ID", "UPDATED", "SIZE", "FOLDER", "TITLE")
	for _, r := range list {
		title := r.Title
		if r.Live {
			title = "(open) " + title
		}
		s.printf(row, r.Instance, r.ShortID(), r.Updated.Format("2006-01-02 15:04"), formatSize(r.SizeBytes),
			clipLeft(a.shortPath(r.Cwd), 36), clipRight(title, 70))
		if searched {
			matches := "1 match"
			if r.Matches != 1 {
				matches = fmt.Sprintf("%d matches", r.Matches)
			}
			s.printf("    %s: %s\n", matches, clipRight(r.Snippet, 110))
		}
	}
	first := list[0]
	s.printf("\nRead one:     claude-instances sessions show %s %s\n", first.Instance, first.ShortID())
	s.printf("Continue one: claude-instances sessions resume %s %s\n", first.Instance, first.ShortID())
}

// shortPath writes the home folder as ~.
func (a *App) shortPath(p string) string {
	home := a.Paths.Home
	if home == "" || p == "" {
		return p
	}
	if rel, err := filepath.Rel(home, p); err == nil && !strings.HasPrefix(rel, "..") && !filepath.IsAbs(rel) {
		if rel == "." {
			return "~"
		}
		return "~" + string(filepath.Separator) + rel
	}
	return p
}

// clipRight keeps the start of s, clipLeft its end: the end of a path tells
// more than its start.
func clipRight(s string, n int) string {
	if utf8.RuneCountInString(s) <= n {
		return s
	}
	return string([]rune(s)[:n-1]) + "…"
}

func clipLeft(s string, n int) string {
	r := []rune(s)
	if len(r) <= n {
		return s
	}
	return "…" + string(r[len(r)-n+1:])
}

// ---- show ---------------------------------------------------------------------------

func (a *App) sessionsShowCmd(s *streams) *cobra.Command {
	var tools, thinking, full, asJSON bool
	c := &cobra.Command{
		Use:     "show <name> <id>",
		Aliases: []string{"cat", "read"},
		Short:   "Print a session's conversation (the id, or its first characters)",
		Args:    exactArgs(2, "sessions show <name> <id>"),
		RunE: func(_ *cobra.Command, args []string) error {
			limit := defaultTextLimit
			if full {
				limit = 0
			}
			t, err := a.Instances.Transcript(args[0], args[1], limit)
			if err != nil {
				return err
			}
			if asJSON {
				return writeJSON(s, toTranscriptJSON(t))
			}
			a.printTranscript(s, t, tools, thinking)
			return nil
		},
	}
	c.Flags().BoolVarP(&tools, "tools", "t", false, "also show the tools Claude used and what they returned")
	c.Flags().BoolVar(&thinking, "thinking", false, "also show Claude's visible reasoning")
	c.Flags().BoolVar(&full, "full", false, "do not cut long tool inputs and results")
	c.Flags().BoolVar(&asJSON, "json", false, "print as JSON (every entry, tools included)")
	return c
}

func (a *App) printTranscript(s *streams, t domain.Transcript, tools, thinking bool) {
	sess := t.Session
	s.printf("Session:   %s\n", sess.ID)
	s.printf("Instance:  %s\n", sess.Instance)
	s.printf("Title:     %s\n", sess.Title)
	s.printf("Folder:    %s\n", sess.Cwd)
	if sess.GitBranch != "" && sess.GitBranch != "HEAD" {
		s.printf("Branch:    %s\n", sess.GitBranch)
	}
	if !sess.Started.IsZero() {
		s.printf("Started:   %s\n", sess.Started.Local().Format("2006-01-02 15:04"))
	}
	s.printf("Updated:   %s\n", sess.Updated.Local().Format("2006-01-02 15:04"))
	if sess.Live {
		s.printf("Status:    open in a running Claude Code\n")
	}
	s.printf("File:      %s\n", sess.File)
	s.printf("Continue:  claude-instances sessions resume %s %s\n", sess.Instance, sess.ShortID())

	var lastDay string
	for _, e := range t.Entries {
		when := ""
		if !e.Time.IsZero() {
			local := e.Time.Local()
			when = local.Format("15:04")
			if day := local.Format("2006-01-02"); day != lastDay {
				when, lastDay = local.Format("2006-01-02 15:04"), day
			}
		}
		switch e.Kind {
		case domain.EntryPrompt:
			s.printf("\n── You · %s %s\n%s\n", when, strings.Repeat("─", 40), e.Text)
		case domain.EntryReply:
			s.printf("\n── Claude · %s %s\n%s\n", when, strings.Repeat("─", 40), e.Text)
		case domain.EntryCommand:
			s.printf("\n  %s\n", e.Text)
		case domain.EntryCommandOutput:
			s.printf("  %s\n", indent(e.Text, "  "))
		case domain.EntryNotice:
			s.printf("\n  [%s]\n", oneLine(e.Text))
		case domain.EntrySummary:
			s.printf("\n  [Earlier messages were compacted into a summary]\n")
		case domain.EntryThinking:
			if thinking {
				s.printf("\n  (thinking) %s\n", indent(e.Text, "  "))
			}
		case domain.EntryToolCall:
			if tools {
				s.printf("\n  > %s: %s%s\n", e.Tool, indent(e.Text, "    "), cutMark(e.Truncated))
			}
		case domain.EntryToolResult:
			if tools {
				label := "result"
				if e.IsError {
					label = "error"
				}
				s.printf("  < %s: %s%s\n", label, indent(e.Text, "    "), cutMark(e.Truncated))
			}
		}
	}
}

func cutMark(cut bool) string {
	if cut {
		return " … (cut; --full shows all)"
	}
	return ""
}

func indent(text, prefix string) string {
	return strings.ReplaceAll(strings.TrimRight(text, "\n"), "\n", "\n"+prefix)
}

func oneLine(text string) string { return strings.Join(strings.Fields(text), " ") }

// ---- resume -------------------------------------------------------------------------

func (a *App) sessionsResumeCmd() *cobra.Command {
	var fork bool
	c := &cobra.Command{
		Use:     "resume <name> <id> [-- claude args...]",
		Aliases: []string{"continue", "open"},
		Short:   "Continue a session in this terminal, in the folder it ran in",
		Args: func(cmd *cobra.Command, args []string) error {
			n := len(args)
			if dash := cmd.ArgsLenAtDash(); dash >= 0 {
				n = dash
			}
			if n != 2 {
				return errors.New("usage: claude-instances sessions resume <name> <id> [-- claude args...]")
			}
			return nil
		},
		RunE: func(cmd *cobra.Command, args []string) error {
			code, err := a.Instances.ResumeSession(cmd.Context(), usecase.ResumeInput{
				Instance: args[0], ID: args[1], Fork: fork, Args: args[2:],
			})
			if err != nil {
				return err
			}
			if code != 0 {
				return exitError{code}
			}
			return nil
		},
	}
	c.Flags().BoolVar(&fork, "fork", false, "continue in a new session and leave this one as it is")
	return c
}

// ---- rm -----------------------------------------------------------------------------

func (a *App) sessionsRemoveCmd(s *streams) *cobra.Command {
	var yes bool
	c := &cobra.Command{
		Use:     "rm <name> <id>...",
		Aliases: []string{"remove", "delete"},
		Short:   "Delete sessions for good (transcript, checkpoints, subagents)",
		Args: func(_ *cobra.Command, args []string) error {
			if len(args) < 2 {
				return errors.New("usage: claude-instances sessions rm <name> <id> [<id> ...]")
			}
			return nil
		},
		RunE: func(_ *cobra.Command, args []string) error {
			var confirm usecase.Confirm
			if !yes {
				confirm = s.confirm
			}
			show := func(list []domain.Session) {
				if yes {
					return
				}
				s.printf("Sessions:\n")
				for _, sess := range list {
					s.printf("  %s  %s  %s\n", sess.ShortID(), sess.Updated.Format("2006-01-02 15:04"), clipRight(sess.Title, 80))
				}
			}
			deleted, err := a.Instances.DeleteSessions(args[0], args[1:], show, confirm)
			for _, sess := range deleted {
				s.printf("Deleted session %s (%s)\n", sess.ShortID(), clipRight(sess.Title, 80))
			}
			return err
		},
	}
	c.Flags().BoolVarP(&yes, "yes", "y", false, "do not ask for confirmation")
	return c
}

// ---- JSON ---------------------------------------------------------------------------

// sessionJSON is the output of 'sessions --json', which the desktop app reads.
// Keys and types must stay compatible.
type sessionJSON struct {
	Instance    string  `json:"instance"`
	ID          string  `json:"id"`
	Title       string  `json:"title"`
	FirstPrompt string  `json:"firstPrompt"`
	LastPrompt  string  `json:"lastPrompt"`
	Cwd         string  `json:"cwd"`
	GitBranch   *string `json:"gitBranch"`
	Started     *string `json:"started"`
	Updated     string  `json:"updated"`
	SizeBytes   int64   `json:"sizeBytes"`
	File        string  `json:"file"`
	Live        bool    `json:"live"`
	Matches     *int    `json:"matches,omitempty"`
	Snippet     *string `json:"snippet,omitempty"`
}

type entryJSON struct {
	Kind      string  `json:"kind"`
	Time      *string `json:"time"`
	Text      string  `json:"text"`
	Tool      *string `json:"tool,omitempty"`
	IsError   bool    `json:"isError,omitempty"`
	Truncated bool    `json:"truncated,omitempty"`
}

type transcriptJSON struct {
	Session sessionJSON `json:"session"`
	Entries []entryJSON `json:"entries"`
}

const jsonTime = "2006-01-02T15:04:05.000Z07:00"

func optionalTime(t time.Time) *string {
	if t.IsZero() {
		return nil
	}
	v := t.Format(jsonTime)
	return &v
}

func toSessionJSON(sess domain.Session, searched bool, hit usecase.SearchHit) sessionJSON {
	out := sessionJSON{
		Instance:    string(sess.Instance),
		ID:          sess.ID,
		Title:       sess.Title,
		FirstPrompt: sess.FirstPrompt,
		LastPrompt:  sess.LastPrompt,
		Cwd:         sess.Cwd,
		GitBranch:   optional(sess.GitBranch),
		Started:     optionalTime(sess.Started),
		Updated:     sess.Updated.Format(jsonTime),
		SizeBytes:   sess.SizeBytes,
		File:        sess.File,
		Live:        sess.Live,
	}
	if searched {
		out.Matches, out.Snippet = &hit.Matches, &hit.Snippet
	}
	return out
}

func toTranscriptJSON(t domain.Transcript) transcriptJSON {
	out := transcriptJSON{Session: toSessionJSON(t.Session, false, usecase.SearchHit{}), Entries: make([]entryJSON, len(t.Entries))}
	for i, e := range t.Entries {
		out.Entries[i] = entryJSON{
			Kind:      string(e.Kind),
			Time:      optionalTime(e.Time),
			Text:      e.Text,
			Tool:      optional(e.Tool),
			IsError:   e.IsError,
			Truncated: e.Truncated,
		}
	}
	return out
}
