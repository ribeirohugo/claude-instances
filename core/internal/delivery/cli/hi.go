package cli

import (
	"time"

	"github.com/spf13/cobra"

	"github.com/ribeirohugo/claude-instances/core/internal/usecase"
)

const hiHelp = `The 5 hours of a Claude plan's session start with your first message. 'hi' sends
a tiny one, with the Haiku model at low effort, so they start now. It loads no
tools, instructions, plugins or MCP servers, and keeps no conversation.

It first asks Claude Code for the plan's usage, which sends no prompt, and sends
nothing when a session is running, or when it cannot tell (--force sends it
then). Instances that use an API key or token instead of a Claude plan are
never sent anything.

The message uses a little of the plan, the weekly limit included.`

func (a *App) hiCmd(s *streams) *cobra.Command {
	var in usecase.HiInput
	short := "Start the 5-hour session of a Claude plan, if none is running"
	c := &cobra.Command{
		Use:   "hi <name>... | --all",
		Short: short,
		Long:  short + ".\n\n" + hiHelp,
		Example: `  claude-instances hi work
  claude-instances hi --all`,
		RunE: func(cmd *cobra.Command, args []string) error {
			in.Names = args
			ok := true
			err := a.Instances.Hi(cmd.Context(), in, func(o usecase.HiOutcome) {
				s.printf("%-20s %s\n", o.Name, hiText(o, time.Now()))
				switch o.Result {
				case usecase.HiUnknown, usecase.HiFailed:
					ok = false
				case usecase.HiSkipped:
					// With --all, it is normal that some have no plan.
					ok = ok && in.All
				}
			})
			if err == nil && !ok {
				return exitError{1}
			}
			return err
		},
	}
	c.Flags().BoolVarP(&in.All, "all", "a", false, "your main claude and every instance")
	c.Flags().BoolVarP(&in.Force, "force", "f", false, "send also when it cannot tell whether a session is running")
	c.Flags().StringVarP(&in.Message, "message", "m", usecase.DefaultHello, "what to send")
	return c
}

func hiText(o usecase.HiOutcome, now time.Time) string {
	switch o.Result {
	case usecase.HiStarted:
		return "started"
	case usecase.HiRunning:
		at, layout := o.ResetsAt.Local(), "15:04"
		if at.Format(time.DateOnly) != now.Local().Format(time.DateOnly) {
			layout = "2006-01-02 15:04"
		}
		return "already running, resets at " + at.Format(layout)
	case usecase.HiSkipped:
		return "skipped: " + o.Reason
	case usecase.HiUnknown:
		return "not sent: " + o.Reason + " (--force sends anyway)"
	default:
		return "failed: " + o.Reason
	}
}
