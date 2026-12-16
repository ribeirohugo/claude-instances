package usecase

import (
	"fmt"
	"path/filepath"
	"slices"
	"strings"

	"github.com/ribeirohugo/claude-instances/core/internal/domain"
)

// CheckStatus is the outcome of one doctor check.
type CheckStatus string

// Outcomes of a doctor check. Only CheckFail makes doctor fail.
const (
	CheckOK   CheckStatus = "ok"
	CheckInfo CheckStatus = "info"
	CheckWarn CheckStatus = "warn"
	CheckFail CheckStatus = "fail"
)

// Check is one finding of doctor.
type Check struct {
	Status CheckStatus
	// Title is one line; Detail and Fix are optional.
	Title  string
	Detail string
	Fix    string
}

// DoctorInput is what doctor needs from the current shell.
type DoctorInput struct {
	// ConfigDirEnv and InstanceEnv are this shell's CLAUDE_CONFIG_DIR and
	// CLAUDE_INSTANCE.
	ConfigDirEnv string
	InstanceEnv  string
}

// Doctor checks the setup and returns what it found, problems first in
// the order they are worth fixing. It reads, and never changes, anything.
func (s *Instances) Doctor(in DoctorInput) []Check {
	var out []Check

	if s.Claude.Available() {
		out = append(out, Check{Status: CheckOK, Title: "Claude Code ('claude') is on PATH"})
	} else {
		out = append(out, Check{
			Status: CheckFail,
			Title:  "Claude Code ('claude') is not on PATH",
			Detail: "Every instance runs the 'claude' command, so none of them can start.",
			Fix:    "Install Claude Code (https://claude.com/claude-code), then open a new terminal.",
		})
	}

	if s.BinDirOnPath == nil || s.BinDirOnPath() {
		out = append(out, Check{Status: CheckOK, Title: s.BinDir + " is on PATH"})
	} else {
		out = append(out, Check{
			Status: CheckWarn,
			Title:  s.BinDir + " is not on PATH",
			Detail: "Terminals will not find the claude-<name> commands.",
			Fix:    "Add it to PATH and open a new terminal. Until then: claude-instances run <name>",
		})
	}

	names, err := s.Launchers.List()
	if err != nil {
		out = append(out, Check{Status: CheckFail, Title: "Could not list instances", Detail: err.Error()})
		return out
	}
	out = append(out, s.checkInstances(names)...)
	out = append(out, s.checkAccounts(names)...)
	out = append(out, s.checkShares(names)...)
	out = append(out, checkShell(in)...)

	if orphans, err := s.Orphans(); err == nil && len(orphans) > 0 {
		list := make([]string, len(orphans))
		for i, n := range orphans {
			list[i] = string(n)
		}
		out = append(out, Check{
			Status: CheckInfo,
			Title:  fmt.Sprintf("%d config folder(s) kept by 'rm': %s", len(orphans), strings.Join(list, ", ")),
			Detail: "Restore one with 'claude-instances create <name>'.",
			Fix:    "To delete them: claude-instances prune",
		})
	}
	return out
}

// checkInstances reports launchers that point at the wrong folder and
// instances whose config folder is gone.
func (s *Instances) checkInstances(names []domain.Name) []Check {
	var out []Check
	for _, n := range names {
		dir := s.Configs.Dir(n)
		for _, p := range s.Launchers.Misdirected(n, dir) {
			out = append(out, Check{
				Status: CheckWarn,
				Title:  fmt.Sprintf("%s does not use the config folder %s", p, dir),
				Detail: "It was probably written before CLAUDE_INSTANCES_DIR changed, so it starts another folder.",
				Fix:    fmt.Sprintf("Rewrite it: claude-instances create %s --force", n),
			})
		}
		if !s.Configs.DirExists(dir) {
			out = append(out, Check{
				Status: CheckWarn,
				Title:  fmt.Sprintf("The config folder of '%s' is missing: %s", n, dir),
				Detail: "It will start with a fresh login and no settings.",
				Fix:    fmt.Sprintf("Recreate it: claude-instances create %s --force", n),
			})
		}
	}
	if len(out) == 0 {
		title := "No instances yet (create one with: claude-instances create <name>)"
		if len(names) > 0 {
			title = fmt.Sprintf("%d instance(s), each launcher uses its own config folder", len(names))
		}
		out = append(out, Check{Status: CheckOK, Title: title})
	}
	return out
}

// checkAccounts reports instances logged in to the same account, which is
// usually a mistake: the reason to have two instances is two accounts.
func (s *Instances) checkAccounts(names []domain.Name) []Check {
	byEmail := map[string][]string{}
	var emails []string
	for _, n := range append([]domain.Name{domain.MainName}, names...) {
		acct, _ := s.State.Read(s.stateFile(n))
		if acct.Email == "" {
			continue
		}
		key := strings.ToLower(acct.Email)
		if _, seen := byEmail[key]; !seen {
			emails = append(emails, key)
		}
		byEmail[key] = append(byEmail[key], string(n))
	}
	slices.Sort(emails)
	var out []Check
	for _, e := range emails {
		if who := byEmail[e]; len(who) > 1 {
			out = append(out, Check{
				Status: CheckWarn,
				Title:  fmt.Sprintf("%s are logged in to the same account (%s)", strings.Join(who, " and "), e),
				Detail: "Fine if that's on purpose. Otherwise, start one of them and run /login with the other account.",
				Fix:    fmt.Sprintf("claude-instances run %s, then /login", who[len(who)-1]),
			})
		}
	}
	return out
}

// checkShell says when this shell points plain 'claude' at an instance.
func checkShell(in DoctorInput) []Check {
	if in.ConfigDirEnv == "" {
		return []Check{{Status: CheckOK, Title: "Plain 'claude' in this shell uses your main ~/.claude"}}
	}
	target := in.ConfigDirEnv
	if in.InstanceEnv != "" {
		target = fmt.Sprintf("instance '%s' (%s)", in.InstanceEnv, in.ConfigDirEnv)
	}
	return []Check{{
		Status: CheckInfo,
		Title:  "CLAUDE_CONFIG_DIR is set in this shell, so plain 'claude' uses " + target,
		Detail: "Launchers (claude-<name>) are not affected: each sets its own folder.",
		Fix:    "To switch plain 'claude' back to ~/.claude: claude-instances env main",
	}}
}

// checkShares reports instances that do not load main's CLAUDE.md, when main
// has one. That can be on purpose, so it is only information.
func (s *Instances) checkShares(names []domain.Name) []Check {
	if !s.Configs.FileExists(filepath.Join(s.MainConfigDir, domain.ShareFile)) {
		return nil
	}
	var without []domain.Name
	for _, n := range names {
		if !s.Configs.Shares(n) {
			without = append(without, n)
		}
	}
	if len(without) == 0 {
		return nil
	}
	list := make([]string, len(without))
	for i, n := range without {
		list[i] = string(n)
	}
	return []Check{{
		Status: CheckInfo,
		Title:  fmt.Sprintf("Not loading your %s: %s", domain.SharePath, strings.Join(list, ", ")),
		Detail: fmt.Sprintf("Claude Code reads it only in main. An instance loads it through the line %s in its own %s.", domain.ShareLine, domain.ShareFile),
		Fix:    "claude-instances share " + strings.Join(list, " "),
	}}
}
