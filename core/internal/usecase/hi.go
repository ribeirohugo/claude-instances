package usecase

import (
	"context"
	"encoding/json"
	"errors"
	"path/filepath"
	"strings"
	"time"

	"github.com/ribeirohugo/claude-instances/core/internal/domain"
)

// The 5 hours of a Claude plan's session start with its first message. Hi
// sends a tiny one, when no session is running.

var (
	// loginArgs print the login as JSON, from Claude Code's own files.
	loginArgs = []string{"auth", "status", "--json"}
	// usageArgs run the /usage command given through stdin, which answers
	// without sending a prompt, and print its numbers as JSON.
	usageArgs = []string{"-p", "--output-format", "stream-json", "--verbose", "--safe-mode", "--no-session-persistence"}
	// helloArgs send the message given through stdin as cheaply as possible:
	// the cheapest model at low effort, without the instance's instructions,
	// plugins, MCP servers and tools, and without keeping the conversation.
	helloArgs = []string{"-p", "--model", "haiku", "--effort", "low", "--safe-mode", "--no-session-persistence", "--tools", ""}
)

const (
	usageCommand = "/usage"
	// DefaultHello is what Hi sends unless told otherwise.
	DefaultHello = "hi"
	maxHello     = 200
	helloTimeout = 2 * time.Minute
)

// HiInput are the options of hi.
type HiInput struct {
	Names []string
	// All is every instance, main included.
	All bool
	// Force sends the message also when it is not known whether a session is
	// running; never when one is known to be.
	Force   bool
	Message string
}

// HiResult says what hi did with one instance.
type HiResult int

const (
	// HiStarted means the message was sent.
	HiStarted HiResult = iota
	// HiRunning means a session was running, so nothing was sent.
	HiRunning
	// HiSkipped means the instance has no plan login to start a session of.
	HiSkipped
	// HiUnknown means it could not tell whether a session is running, so
	// nothing was sent.
	HiUnknown
	// HiFailed means the message was not accepted.
	HiFailed
)

// HiOutcome is what hi did with one instance.
type HiOutcome struct {
	Name   domain.Name
	Result HiResult
	// ResetsAt is when the running session ends (HiRunning).
	ResetsAt time.Time
	// Reason says why nothing was started.
	Reason string
}

// Hi starts the 5-hour session of instances with a tiny message, unless one
// is running. It goes one by one, so of two instances with the same account
// the second finds the session of the first, and calls show after each.
func (s *Instances) Hi(ctx context.Context, in HiInput, show func(HiOutcome)) error {
	message, err := helloMessage(in.Message)
	if err != nil {
		return err
	}
	names, err := s.hiNames(in)
	if err != nil {
		return err
	}
	if !s.Claude.Available() {
		return domain.ErrClaudeMissing
	}
	for _, name := range names {
		o := s.hi(ctx, name, message, in.Force)
		o.Name = name
		show(o)
	}
	return nil
}

// helloMessage puts message on one line. A slash command is refused: it may
// not reach the model, so it would not start a session.
func helloMessage(message string) (string, error) {
	m := strings.Join(strings.Fields(message), " ")
	switch {
	case m == "":
		return "", errors.New("the message is empty")
	case strings.HasPrefix(m, "/"):
		return "", errors.New("the message cannot start with '/': a command does not start a session")
	case len([]rune(m)) > maxHello:
		return "", errors.New("the message is too long: a short one is enough to start a session")
	}
	return m, nil
}

func (s *Instances) hiNames(in HiInput) ([]domain.Name, error) {
	switch {
	case in.All && len(in.Names) > 0:
		return nil, errors.New("give instance names or --all, not both")
	case in.All:
		list, err := s.Launchers.List()
		if err != nil {
			return nil, err
		}
		return append([]domain.Name{domain.MainName}, list...), nil
	case len(in.Names) == 0:
		return nil, domain.ErrMissingName
	}
	names := make([]domain.Name, 0, len(in.Names))
	for _, raw := range in.Names {
		if raw == domain.MainName {
			names = append(names, domain.MainName)
			continue
		}
		n, err := s.instance(raw)
		if err != nil {
			return nil, err
		}
		names = append(names, n)
	}
	return names, nil
}

func (s *Instances) hi(ctx context.Context, name domain.Name, message string, force bool) HiOutcome {
	// Running claude in a folder it never used would make it look used.
	if _, used := s.State.Read(s.stateFile(name)); used.IsZero() {
		return HiOutcome{Result: HiSkipped, Reason: "never used, so not logged in"}
	}
	// In the home folder, away from the settings of a project.
	target := RunTarget{Dir: filepath.Dir(s.MainConfigDir)}
	if !name.IsMain() {
		target.ConfigDir, target.Instance = s.Configs.Dir(name), string(name)
	}
	run := func(args []string, stdin string) (Output, error) {
		ctx, cancel := context.WithTimeout(ctx, helloTimeout)
		defer cancel()
		return s.Claude.Output(ctx, target, args, stdin)
	}

	// An API key or another token would pay for the message, or start the
	// session of another account.
	login, err := run(loginArgs, "")
	if err != nil {
		return HiOutcome{Result: HiFailed, Reason: err.Error()}
	}
	if reason := noPlanLogin(login.Stdout); reason != "" {
		return HiOutcome{Result: HiSkipped, Reason: reason}
	}

	usage, err := run(usageArgs, usageCommand)
	if err != nil {
		return HiOutcome{Result: HiFailed, Reason: err.Error()}
	}
	state, resetsAt := planSession(usage.Stdout, time.Now())
	switch {
	case state == sessionRunning:
		return HiOutcome{Result: HiRunning, ResetsAt: resetsAt}
	case state == sessionUnknown && !force:
		return HiOutcome{Result: HiUnknown, Reason: "Claude Code did not say whether a session is running"}
	}

	sent, err := run(helloArgs, message)
	if err != nil {
		return HiOutcome{Result: HiFailed, Reason: err.Error()}
	}
	if sent.Code != 0 {
		return HiOutcome{Result: HiFailed, Reason: sent.problem()}
	}
	return HiOutcome{Result: HiStarted}
}

// noPlanLogin reads the output of loginArgs, and returns why the login is not
// that of a Claude plan, or "".
func noPlanLogin(out string) string {
	var login struct {
		LoggedIn   bool   `json:"loggedIn"`
		AuthMethod string `json:"authMethod"`
	}
	from, to := strings.Index(out, "{"), strings.LastIndex(out, "}")
	if from < 0 || to < from || json.Unmarshal([]byte(out[from:to+1]), &login) != nil {
		return "could not read its login"
	}
	switch {
	case !login.LoggedIn:
		return "not logged in"
	case login.AuthMethod != "claude.ai":
		return "uses another login (" + login.AuthMethod + "), not a Claude plan"
	}
	return ""
}

type sessionState int

const (
	sessionUnknown sessionState = iota
	sessionRunning
	sessionNotStarted
)

// planSession reads the output of usageArgs: one JSON object per line, one of
// them with the limits of the plan. When a session is running it also returns
// when that ends. Anything unexpected is unknown.
func planSession(out string, now time.Time) (sessionState, time.Time) {
	for line := range strings.Lines(out) {
		var event struct {
			Report *struct {
				RateLimits struct {
					Limits []struct {
						Kind     string     `json:"kind"`
						Percent  *float64   `json:"percent"`
						ResetsAt *time.Time `json:"resets_at"`
					} `json:"limits"`
				} `json:"rate_limits"`
			} `json:"usage_report"`
		}
		if json.Unmarshal([]byte(line), &event) != nil || event.Report == nil {
			continue
		}
		for _, l := range event.Report.RateLimits.Limits {
			if l.Kind != "session" {
				continue
			}
			switch {
			case l.ResetsAt != nil && l.ResetsAt.After(now):
				return sessionRunning, *l.ResetsAt
			case l.ResetsAt != nil, l.Percent != nil && *l.Percent == 0:
				return sessionNotStarted, time.Time{}
			}
		}
	}
	return sessionUnknown, time.Time{}
}
