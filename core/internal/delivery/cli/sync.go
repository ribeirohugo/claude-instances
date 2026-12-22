package cli

import (
	"errors"
	"strings"

	"github.com/spf13/cobra"

	"github.com/ribeirohugo/claude-instances/core/internal/domain"
	"github.com/ribeirohugo/claude-instances/core/internal/usecase"
)

const syncHelp = `Without anything to copy, it compares <from> with <to> and changes nothing.
It lists only what it can copy, the same files as 'create --copy-config',
and each skill, agent or command on its own:

  different  both have it, and they differ
  missing    only <from> has it; copying adds it to <to>
  extra      only <to> has it; sync leaves it alone
  same       nothing to copy

Name items to copy them, or use --all for every one that is different or
missing. Each replaces what <to> had. <from> is an instance or main, your
original Claude Code; <to> is never main. Logins, history and sessions are
never copied, and <to> keeps its own name badge and whether it loads your
main ~/.claude/CLAUDE.md.

  claude-instances sync main work
  claude-instances sync main work settings.json skills/review
  claude-instances sync work home --all`

func (a *App) syncCmd(s *streams) *cobra.Command {
	var all, asJSON bool
	c := &cobra.Command{
		Use:   "sync <from> <to> [item...] | --all",
		Short: "Compare two instances, and copy settings, skills or agents between them",
		Long:  "Compare two instances, and copy settings, skills, agents and commands from\none to the other.\n\n" + syncHelp,
		Args: func(_ *cobra.Command, args []string) error {
			if len(args) < 2 {
				return errors.New("usage: claude-instances sync <from> <to> [item...] | --all")
			}
			return nil
		},
		ValidArgsFunction: a.completeSync,
		RunE: func(_ *cobra.Command, args []string) error {
			from, to, items := args[0], args[1], args[2:]
			if !all && len(items) == 0 {
				plan, err := a.Instances.SyncPlan(from, to)
				if err != nil {
					return err
				}
				if asJSON {
					return writeJSON(s, syncPlanJSON(plan))
				}
				printSyncPlan(s, plan)
				return nil
			}
			copied, err := a.Instances.Sync(from, to, items, all)
			if asJSON && err == nil {
				if copied == nil {
					copied = []string{}
				}
				return writeJSON(s, struct {
					Copied []string `json:"copied"`
				}{copied})
			}
			switch {
			case len(copied) > 0:
				s.printf("Copied from %s to %s: %s\n", from, to, strings.Join(copied, ", "))
				if err == nil {
					s.printf("Running sessions of %s see the change when they start again.\n", to)
				}
			case err == nil:
				s.printf("Nothing to copy: %s has the same already.\n", to)
			}
			return err
		},
	}
	c.Flags().BoolVarP(&all, "all", "a", false, "copy everything that is different or missing")
	c.Flags().BoolVar(&asJSON, "json", false, "print as JSON")
	return c
}

func printSyncPlan(s *streams, plan *usecase.SyncPlan) {
	s.printf("%s -> %s (what sync can copy: %s; never logins or history)\n\n", plan.From, plan.To, strings.Join(domain.CopyItems, ", "))
	if len(plan.Items) == 0 {
		s.printf("  Neither has any of these.\n")
		return
	}
	for _, i := range plan.Items {
		s.printf("  %-10s %s\n", i.State, i.Path)
	}
	copyable := plan.Copyable()
	if len(copyable) == 0 {
		s.printf("\nNothing to copy: %s has the same already.\n", plan.To)
		return
	}
	s.printf("\nCopy with: claude-instances sync %s %s %s\n", plan.From, plan.To, strings.Join(copyable, " "))
	if len(copyable) > 1 {
		s.printf("       or: claude-instances sync %s %s --all\n", plan.From, plan.To)
	}
}

type syncItemJSON struct {
	Path  string `json:"path"`
	State string `json:"state"`
}

func syncPlanJSON(plan *usecase.SyncPlan) any {
	items := make([]syncItemJSON, len(plan.Items))
	for i, it := range plan.Items {
		items[i] = syncItemJSON{Path: it.Path, State: string(it.State)}
	}
	return struct {
		From  string         `json:"from"`
		To    string         `json:"to"`
		Items []syncItemJSON `json:"items"`
	}{string(plan.From), string(plan.To), items}
}

// completeSync completes the source (an instance or main), then another
// instance, then what differs between them.
func (a *App) completeSync(_ *cobra.Command, args []string, _ string) ([]cobra.Completion, cobra.ShellCompDirective) {
	switch len(args) {
	case 0:
		return a.names(nameSet{main: true}, nil), cobra.ShellCompDirectiveNoFileComp
	case 1:
		return a.names(nameSet{}, args), cobra.ShellCompDirectiveNoFileComp
	}
	plan, err := a.Instances.SyncPlan(args[0], args[1])
	if err != nil {
		return nil, cobra.ShellCompDirectiveNoFileComp
	}
	var out []cobra.Completion
	for _, i := range plan.Items {
		if i.State.Copyable() {
			out = append(out, i.Path+"\t"+string(i.State))
		}
	}
	return out, cobra.ShellCompDirectiveNoFileComp
}
