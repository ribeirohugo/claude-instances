// Package cli is the command line interface of claude-instances: it parses
// arguments, calls the use cases and prints their results.
package cli

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"io"
	"regexp"
	"strings"

	"github.com/spf13/cobra"

	"github.com/ribeirohugo/claude-instances/core/internal/platform"
	"github.com/ribeirohugo/claude-instances/core/internal/usecase"
)

// App holds what the commands need. main builds it; tests build their own.
type App struct {
	Instances *usecase.Instances
	Self      *usecase.SelfInstall
	Paths     platform.Paths
	Version   string
	// Getenv reads environment variables (CLAUDE_INSTANCES_SHELL, MSYSTEM).
	Getenv func(string) string
}

// exitError ends the program with a code and no message, e.g. the exit
// code of claude after 'run'.
type exitError struct{ code int }

func (e exitError) Error() string { return fmt.Sprintf("exit status %d", e.code) }

// io bundles the streams of one execution. The reader is shared, so several
// prompts can read from the same piped input.
type streams struct {
	in       *bufio.Reader
	out, err io.Writer
}

// Execute runs the command line args (without the program name) and returns
// the exit code.
func (a *App) Execute(ctx context.Context, args []string, stdin io.Reader, stdout, stderr io.Writer) int {
	s := &streams{in: bufio.NewReader(stdin), out: stdout, err: stderr}
	root := a.root(s)
	root.SetArgs(args)
	root.SetIn(stdin)
	root.SetOut(stdout)
	root.SetErr(stderr)
	err := root.ExecuteContext(ctx)
	if err == nil {
		return 0
	}
	var exit exitError
	if errors.As(err, &exit) {
		return exit.code
	}
	_, _ = fmt.Fprintf(stderr, "claude-instances: %s\n", userMessage(err))
	return 1
}

var unknownCommand = regexp.MustCompile(`^unknown command "([^"]*)"`)

// userMessage words cobra's own errors like the rest of the tool's.
func userMessage(err error) string {
	msg := err.Error()
	if m := unknownCommand.FindStringSubmatch(msg); m != nil {
		return fmt.Sprintf("unknown command '%s' (see: claude-instances help)", m[1])
	}
	return msg
}

var (
	unknownShorthand = regexp.MustCompile(`^unknown shorthand flag: '.' in (\S+)`)
	unknownFlag      = regexp.MustCompile(`^unknown flag: (\S+)`)
	needsArgument    = regexp.MustCompile(`^flag needs an argument: (?:'.' in )?(\S+)`)
)

// flagError words pflag's errors like the rest of the tool's.
func flagError(_ *cobra.Command, err error) error {
	msg := err.Error()
	if m := unknownShorthand.FindStringSubmatch(msg); m != nil {
		return fmt.Errorf("unknown option '%s'", m[1])
	}
	if m := unknownFlag.FindStringSubmatch(msg); m != nil {
		return fmt.Errorf("unknown option '%s'", m[1])
	}
	if m := needsArgument.FindStringSubmatch(msg); m != nil {
		return fmt.Errorf("%s needs a value", m[1])
	}
	return err
}

const longHelp = `Run several fully independent Claude Code instances side by side, each with
its own command (claude-<name>) and config folder (~/.claude-instances/<name>):
separate login, settings, history, MCP servers, plugins and memory.

'main' is your original 'claude' with ~/.claude. It is listed and inspected
like an instance, but claude-instances never changes or removes it.

Names: lowercase letters, digits and dashes, e.g. work, personal, client-a.
Logins and history are never copied. Set CLAUDE_INSTANCES_DIR to keep the
config folders somewhere other than ~/.claude-instances, and
CLAUDE_INSTANCE_BIN to put the launchers somewhere other than ~/.local/bin.`

func (a *App) root(s *streams) *cobra.Command {
	root := &cobra.Command{
		Use:           "claude-instances",
		Short:         "Manage independent Claude Code instances",
		Long:          "claude-instances " + a.Version + " - manage independent Claude Code instances\n\n" + longHelp,
		Version:       a.Version,
		SilenceErrors: true,
		SilenceUsage:  true,
		// Shell completion is not offered: instance names change too often
		// for a generated script to keep up.
		CompletionOptions: cobra.CompletionOptions{DisableDefaultCmd: true},
	}
	root.SetVersionTemplate("claude-instances {{.Version}}\n")
	root.Flags().BoolP("version", "v", false, "print the version")
	root.SetFlagErrorFunc(flagError)

	root.AddGroup(
		&cobra.Group{ID: "instances", Title: "Instances:"},
		&cobra.Group{ID: "tool", Title: "claude-instances itself:"},
	)
	for _, c := range []*cobra.Command{
		a.createCmd(s), a.cloneCmd(s), a.listCmd(s), a.inspectCmd(s), a.runCmd(),
		a.renameCmd(s), a.removeCmd(s), a.pruneCmd(s), a.envCmd(s),
	} {
		c.GroupID = "instances"
		root.AddCommand(c)
	}
	for _, c := range []*cobra.Command{a.versionCmd(s), a.selfCmd(s)} {
		c.GroupID = "tool"
		root.AddCommand(c)
	}
	root.SetHelpCommandGroupID("tool")
	return root
}

// noExtraArgs allows up to n positional arguments.
func noExtraArgs(n int) cobra.PositionalArgs {
	return func(_ *cobra.Command, args []string) error {
		if len(args) > n {
			return fmt.Errorf("unexpected argument '%s'", args[n])
		}
		return nil
	}
}

// exactArgs wants exactly n positional arguments.
func exactArgs(n int, usage string) cobra.PositionalArgs {
	return func(_ *cobra.Command, args []string) error {
		if len(args) != n {
			return errors.New("usage: claude-instances " + usage)
		}
		return nil
	}
}

func firstArg(args []string) string {
	if len(args) > 0 {
		return args[0]
	}
	return ""
}

// confirm prints prompt and reads one line; it is true when the line is expected.
func (s *streams) confirm(prompt, expected string) bool {
	_, _ = fmt.Fprint(s.out, prompt+" ")
	line, _ := s.in.ReadString('\n')
	return strings.TrimRight(line, "\r\n") == expected
}

func (s *streams) printf(format string, args ...any) {
	_, _ = fmt.Fprintf(s.out, format, args...)
}
