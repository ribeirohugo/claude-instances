package cli

import (
	"github.com/spf13/cobra"

	"github.com/ribeirohugo/claude-instances/core/internal/usecase"
)

// ---- shell completion -------------------------------------------------------------
// Completions are worked out when <Tab> is pressed (cobra calls the program
// with __complete), so new and renamed instances complete straight away.

// nameSet says which names a completion offers.
type nameSet struct {
	main    bool // 'main', the original Claude Code
	removed bool // config folders kept by rm
}

// names lists instance names for completion, leaving out those already on
// the command line.
func (a *App) names(set nameSet, args []string) []cobra.Completion {
	var out []cobra.Completion
	if set.main {
		out = append(out, "main\tyour original claude (~/.claude)")
	}
	names, _ := a.Instances.Names(set.removed)
	for _, n := range names {
		taken := false
		for _, arg := range args {
			taken = taken || arg == string(n)
		}
		if !taken {
			out = append(out, string(n))
		}
	}
	return out
}

// completeNames completes the first max positional arguments with names
// (max < 0: any number), and nothing after them.
func (a *App) completeNames(set nameSet, maxArgs int) cobra.CompletionFunc {
	return func(_ *cobra.Command, args []string, _ string) ([]cobra.Completion, cobra.ShellCompDirective) {
		if maxArgs >= 0 && len(args) >= maxArgs {
			return nil, cobra.ShellCompDirectiveNoFileComp
		}
		return a.names(set, args), cobra.ShellCompDirectiveNoFileComp
	}
}

// completeRun completes the instance name of 'run', then leaves the rest,
// which belongs to claude, to the shell's own completion (files).
func (a *App) completeRun(_ *cobra.Command, args []string, _ string) ([]cobra.Completion, cobra.ShellCompDirective) {
	if len(args) == 0 {
		return a.names(nameSet{main: true}, nil), cobra.ShellCompDirectiveNoFileComp
	}
	return nil, cobra.ShellCompDirectiveDefault
}

func noCompletion(*cobra.Command, []string, string) ([]cobra.Completion, cobra.ShellCompDirective) {
	return nil, cobra.ShellCompDirectiveNoFileComp
}

// completeFixed completes a flag with fixed values.
func completeFixed(values ...string) cobra.CompletionFunc {
	return func(*cobra.Command, []string, string) ([]cobra.Completion, cobra.ShellCompDirective) {
		return values, cobra.ShellCompDirectiveNoFileComp
	}
}

const completionHelp = `Print a script that completes commands and instance names with <Tab>.
Instance names are looked up when you press <Tab>, so they are always current.

  bash:        echo 'eval "$(claude-instances completion bash)"' >> ~/.bashrc
  zsh:         echo 'eval "$(claude-instances completion zsh)"' >> ~/.zshrc
  fish:        claude-instances completion fish > ~/.config/fish/completions/claude-instances.fish
  PowerShell:  Add-Content $PROFILE 'claude-instances completion powershell | Out-String | Invoke-Expression'

Open a new terminal afterwards.`

// wireCompletion turns on the completion command and completes names for
// the commands that take them.
func (a *App) wireCompletion(root *cobra.Command) {
	root.SetCompletionCommandGroupID("tool")
	root.InitDefaultCompletionCmd()
	for _, c := range root.Commands() {
		switch c.Name() {
		case "completion":
			c.Short = "Print the shell completion script (bash, zsh, fish, powershell)"
			c.Long = completionHelp
		case "create":
			c.ValidArgsFunction = noCompletion
			_ = c.RegisterFlagCompletionFunc("from", a.completeNames(nameSet{main: true}, -1))
		case "clone":
			c.ValidArgsFunction = a.completeNames(nameSet{main: true}, 1)
		case "inspect":
			c.ValidArgsFunction = a.completeNames(nameSet{main: true, removed: true}, 1)
		case "env":
			c.ValidArgsFunction = a.completeNames(nameSet{main: true}, 1)
			_ = c.RegisterFlagCompletionFunc("shell", completeFixed("sh", "bash", "zsh", "powershell", "pwsh", "cmd"))
		case "rename":
			c.ValidArgsFunction = a.completeNames(nameSet{}, 1)
		case "rm", "share", "unshare":
			c.ValidArgsFunction = a.completeNames(nameSet{}, -1)
		case "hi":
			c.ValidArgsFunction = a.completeNames(nameSet{main: true}, -1)
		case "run":
			c.ValidArgsFunction = a.completeRun
		case "sessions":
			a.wireSessionCompletion(c)
		case "ls", "prune", "doctor", "version":
			c.ValidArgsFunction = noCompletion
		}
	}
}

// wireSessionCompletion completes instance names, then session ids, for
// 'sessions' and its commands.
func (a *App) wireSessionCompletion(c *cobra.Command) {
	readable := nameSet{main: true, removed: true}
	c.ValidArgsFunction = a.completeNames(readable, 1)
	for _, sub := range c.Commands() {
		switch sub.Name() {
		case "ls":
			sub.ValidArgsFunction = a.completeNames(readable, 1)
		case "show", "rm":
			sub.ValidArgsFunction = a.completeSessions(readable, sub.Name() == "rm")
		case "resume":
			sub.ValidArgsFunction = a.completeSessions(nameSet{main: true}, false)
		}
	}
}

// completeSessions completes an instance name, then the ids of its sessions
// (any number of them when many is set), with their titles.
func (a *App) completeSessions(set nameSet, many bool) cobra.CompletionFunc {
	return func(_ *cobra.Command, args []string, _ string) ([]cobra.Completion, cobra.ShellCompDirective) {
		if len(args) == 0 {
			return a.names(set, nil), cobra.ShellCompDirectiveNoFileComp
		}
		if len(args) > 1 && !many {
			return nil, cobra.ShellCompDirectiveNoFileComp
		}
		list, err := a.Instances.ListSessions(usecase.SessionQuery{Instance: args[0]})
		if err != nil {
			return nil, cobra.ShellCompDirectiveNoFileComp
		}
		out := make([]cobra.Completion, 0, len(list))
		for _, r := range list {
			out = append(out, cobra.CompletionWithDesc(r.ShortID(), clipRight(r.Title, 60)))
		}
		return out, cobra.ShellCompDirectiveNoFileComp | cobra.ShellCompDirectiveKeepOrder
	}
}
