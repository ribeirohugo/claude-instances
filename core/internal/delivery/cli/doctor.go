package cli

import (
	"github.com/spf13/cobra"

	"github.com/ribeirohugo/claude-instances/core/internal/usecase"
)

func (a *App) doctorCmd(s *streams) *cobra.Command {
	var asJSON bool
	c := &cobra.Command{
		Use:   "doctor",
		Short: "Check the setup: Claude Code, PATH, launchers, accounts, this shell",
		Long: `Check the setup and say how to fix what is wrong: Claude Code on PATH, the
launcher folder on PATH, launchers that use the wrong config folder, instances
logged in to the same account, and whether this shell points plain 'claude'
at an instance. It only reads; nothing is changed.

Exits with 1 when something stops instances from working.`,
		Args: noExtraArgs(0),
		RunE: func(_ *cobra.Command, _ []string) error {
			checks := a.Instances.Doctor(usecase.DoctorInput{
				ConfigDirEnv: a.Getenv("CLAUDE_CONFIG_DIR"),
				InstanceEnv:  a.Getenv("CLAUDE_INSTANCE"),
			})
			failed := false
			for _, c := range checks {
				failed = failed || c.Status == usecase.CheckFail
			}
			if asJSON {
				if err := writeJSON(s, doctorJSON(checks, failed)); err != nil {
					return err
				}
			} else {
				printChecks(s, checks)
			}
			if failed {
				return exitError{1}
			}
			return nil
		},
	}
	c.Flags().BoolVar(&asJSON, "json", false, "print as JSON")
	return c
}

var checkLabels = map[usecase.CheckStatus]string{
	usecase.CheckOK:   "ok",
	usecase.CheckInfo: "info",
	usecase.CheckWarn: "WARN",
	usecase.CheckFail: "FAIL",
}

func printChecks(s *streams, checks []usecase.Check) {
	warnings, failures := 0, 0
	for _, c := range checks {
		s.printf("  %-5s %s\n", checkLabels[c.Status], c.Title)
		if c.Status == usecase.CheckOK {
			continue
		}
		if c.Detail != "" {
			s.printf("        %s\n", c.Detail)
		}
		if c.Fix != "" {
			s.printf("        -> %s\n", c.Fix)
		}
		switch c.Status {
		case usecase.CheckWarn:
			warnings++
		case usecase.CheckFail:
			failures++
		}
	}
	switch {
	case failures > 0:
		s.printf("\n%d problem(s) and %d warning(s).\n", failures, warnings)
	case warnings > 0:
		s.printf("\nNo problems, %d warning(s).\n", warnings)
	default:
		s.printf("\nEverything looks good.\n")
	}
}

type checkJSON struct {
	Status  string   `json:"status"`
	ID      string   `json:"id"`
	Title   string   `json:"title"`
	Detail  string   `json:"detail,omitempty"`
	Fix     string   `json:"fix,omitempty"`
	FixArgs []string `json:"fixArgs,omitempty"`
}

func doctorJSON(checks []usecase.Check, failed bool) any {
	out := make([]checkJSON, len(checks))
	for i, c := range checks {
		out[i] = checkJSON{Status: string(c.Status), ID: c.ID, Title: c.Title, Detail: c.Detail, Fix: c.Fix, FixArgs: c.FixArgs}
	}
	return struct {
		OK     bool        `json:"ok"`
		Checks []checkJSON `json:"checks"`
	}{!failed, out}
}
