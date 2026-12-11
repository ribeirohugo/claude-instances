package cli

import (
	"runtime"

	"github.com/spf13/cobra"

	"github.com/ribeirohugo/claude-instances/core/internal/usecase"
)

func (a *App) versionCmd(s *streams) *cobra.Command {
	var asJSON bool
	c := &cobra.Command{
		Use:   "version",
		Short: "Print the version",
		Args:  noExtraArgs(0),
		RunE: func(_ *cobra.Command, _ []string) error {
			if asJSON {
				return writeJSON(s, map[string]string{
					"version": a.Version,
					"os":      runtime.GOOS,
					"arch":    runtime.GOARCH,
				})
			}
			s.printf("claude-instances %s\n", a.Version)
			return nil
		},
	}
	c.Flags().BoolVar(&asJSON, "json", false, "print as JSON")
	return c
}

// selfCmd installs, updates and removes claude-instances itself. The desktop
// app uses it to install the copy it ships with when the command is missing
// or older, and never to replace a newer one.
func (a *App) selfCmd(s *streams) *cobra.Command {
	self := &cobra.Command{
		Use:   "self",
		Short: "Install, update or remove the claude-instances command",
		Long: `Install, update or remove the claude-instances command itself.

'self install' copies this program to the launcher folder (~/.local/bin),
unless the same or a newer version is installed already. It replaces an
older install, including the earlier sh and PowerShell scripts. Instances
are never touched.`,
	}

	var statusJSON bool
	status := &cobra.Command{
		Use:   "status",
		Short: "Show the installed claude-instances and whether it is older than this one",
		Args:  noExtraArgs(0),
		RunE: func(_ *cobra.Command, _ []string) error {
			st := a.Self.Status()
			if statusJSON {
				return writeJSON(s, selfStatusJSON(st, a.Paths.BinDir))
			}
			s.printf("This program:  claude-instances %s (%s)\n", st.Current, a.Self.Executable)
			if !st.Installed {
				s.printf("Installed:     no (install with: claude-instances self install)\n")
			} else {
				s.printf("Installed:     %s (%s, %s)\n", st.Path, orUnknown(st.Version), st.Kind)
				if st.Outdated {
					s.printf("               older than this program (update with: claude-instances self install)\n")
				}
			}
			if !st.BinDirOnPath {
				s.printf("\nWarning: %s is not on your PATH.\n", a.Paths.BinDir)
			}
			return nil
		},
	}
	status.Flags().BoolVar(&statusJSON, "json", false, "print as JSON")

	var force, installJSON bool
	install := &cobra.Command{
		Use:   "install",
		Short: "Install this program as the claude-instances command",
		Args:  noExtraArgs(0),
		RunE: func(_ *cobra.Command, _ []string) error {
			res, err := a.Self.Install(force)
			if err != nil {
				return err
			}
			if installJSON {
				return writeJSON(s, installJSONOf(res, a.Version))
			}
			switch res.Action {
			case usecase.Skipped:
				s.printf("claude-instances %s is already installed at %s; nothing to do (use --force to reinstall).\n",
					orUnknown(res.Previous.Version), res.Path)
			case usecase.Updated:
				s.printf("Updated %s (%s -> %s)\n", res.Path, orUnknown(res.Previous.Version), a.Version)
			default:
				s.printf("Installed claude-instances %s to %s\n", a.Version, res.Path)
			}
			if !res.BinDirOnPath {
				s.printf("\nWarning: %s is not on your PATH, so 'claude-instances' will not be found.\n", a.Paths.BinDir)
				s.printf("Add it to PATH in your shell profile (or on Windows, your user environment variables).\n")
			}
			return nil
		},
	}
	install.Flags().BoolVarP(&force, "force", "f", false, "reinstall even if the same or a newer version is installed")
	install.Flags().BoolVar(&installJSON, "json", false, "print the result as JSON")

	uninstall := &cobra.Command{
		Use:   "uninstall",
		Short: "Remove the claude-instances command (instances and their commands are kept)",
		Args:  noExtraArgs(0),
		RunE: func(_ *cobra.Command, _ []string) error {
			removed, err := a.Self.Uninstall()
			for _, p := range removed {
				s.printf("Removed %s\n", p)
			}
			if err != nil {
				return err
			}
			if len(removed) == 0 {
				s.printf("claude-instances is not installed in %s.\n", a.Paths.BinDir)
				return nil
			}
			s.printf("claude-instances uninstalled. Existing claude-<name> commands still work.\n")
			return nil
		},
	}

	self.AddCommand(status, install, uninstall)
	return self
}

func orUnknown(v string) string {
	if v == "" {
		return "unknown version"
	}
	return v
}

type installationJSON struct {
	Path    string  `json:"path"`
	Version *string `json:"version"`
	Kind    string  `json:"kind"`
}

func installationOf(i *usecase.Installation) *installationJSON {
	if i == nil {
		return nil
	}
	return &installationJSON{Path: i.Path, Version: optional(i.Version), Kind: string(i.Kind)}
}

// selfStatusJSON is the output of 'self status --json', which the desktop app
// reads to decide whether to offer installing or updating the command.
func selfStatusJSON(st usecase.InstallStatus, binDir string) any {
	var inst *installationJSON
	if st.Installed {
		inst = installationOf(&st.Installation)
	}
	return struct {
		Version      string            `json:"version"`
		Installed    *installationJSON `json:"installed"`
		Self         bool              `json:"self"`
		Outdated     bool              `json:"outdated"`
		BinDir       string            `json:"binDir"`
		BinDirOnPath bool              `json:"binDirOnPath"`
	}{st.Current, inst, st.Self, st.Outdated, binDir, st.BinDirOnPath}
}

func installJSONOf(res usecase.InstallResult, version string) any {
	return struct {
		Action       string            `json:"action"`
		Path         string            `json:"path"`
		Version      string            `json:"version"`
		Previous     *installationJSON `json:"previous"`
		BinDirOnPath bool              `json:"binDirOnPath"`
	}{string(res.Action), res.Path, version, installationOf(res.Previous), res.BinDirOnPath}
}
