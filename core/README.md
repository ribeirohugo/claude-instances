# claude-instances core (Go)

> 📚 Looking for user documentation? See the [docs](../docs/README.md): [getting started](../docs/getting-started.md), [CLI reference](../docs/cli-reference.md) and [how it works](../docs/how-it-works.md).

The `claude-instances` command: one Go program for Linux, macOS and Windows.
It replaced the earlier shell and PowerShell scripts and manages the same
files (launchers, config folders, tags, name badge), so instances made by
the scripts keep working, and `self install` replaces a script install.

```sh
claude-instances create work       # creates the command: claude-work
claude-instances ls                # list them (and your main claude)
claude-work                        # Claude Code, work login and settings
```

## Install

Core can be installed on its own, or by the desktop app (see below).

```sh
# Linux / macOS
curl -fsSL https://raw.githubusercontent.com/ribeirohugo/claude-instances/main/install.sh | sh
```

```powershell
# Windows
irm https://raw.githubusercontent.com/ribeirohugo/claude-instances/main/install.ps1 | iex
```

Both (`install.sh` and `install.ps1` at the repository root) download the release for the system, check its checksum and run
`claude-instances self install`. From a clone:

```sh
cd core
go run ./cmd/claude-instances self install
```

## Commands

| Command                     | What it does                                                            |
|-----------------------------|-------------------------------------------------------------------------|
| `create <name>`             | Create `claude-<name>` (`--copy-config`, `--from <name>`, `--force`, `--no-badge`, `--no-share`) |
| `clone <src> <new>`         | Create `<new>` with the config of `<src>` (no login/history)            |
| `ls`                        | List instances, `main` first (`-a` removed too, `-q` names, `--json`)   |
| `inspect <name>`            | Details: command, config, account, size, last use (`--json`)            |
| `run <name> [args]`         | Start an instance; extra args go to `claude`                            |
| `rename <old> <new>`        | Rename an instance, config folder included                              |
| `rm <name>...`              | Remove commands; config kept unless `--purge` (`-y` to not ask); `--all` for every instance |
| `prune`                     | Delete config folders of removed instances (`-y`)                       |
| `share <name>...`           | Load `~/.claude/CLAUDE.md` in instances (`unshare`, `--all`)            |
| `sync <from> <to> [item]`   | Compare two instances, and copy settings, skills or agents (`--all`, `--json`) |
| `hi <name>...`              | Start the 5-hour session of a Claude plan, if none is running (`--all`, `--message`, `--force`) |
| `env <name>`                | Print the line that points `claude` in this shell at an instance (`-u`, `--shell sh\|powershell\|cmd`) |
| `version`                   | Print the version (`--json`)                                            |
| `self status`               | Show the installed `claude-instances` and if it is older (`--json`)     |
| `self install`              | Install this program as `claude-instances` (`--force`, `--json`)        |
| `self uninstall`            | Remove the command; instances are kept                                  |

Aliases: `add`/`new` = create, `list`/`ps` = ls, `remove` = rm, `start` = run,
`mv` = rename, `cp` = clone.

Environment: `CLAUDE_INSTANCES_DIR` (config folders, default
`~/.claude-instances`), `CLAUDE_INSTANCE_BIN` (launchers and the command,
default `~/.local/bin`), `CLAUDE_INSTANCES_SHELL` (default shell for `env`).

## Desktop app and core

People can install **core alone** or **the desktop app with core**. The app
ships a copy of the core binary for its platform and installs it only when
needed:

1. The app runs its bundled binary: `claude-instances self status --json`.

   ```json
   {
     "version": "0.2.0",
     "installed": { "path": "/home/me/.local/bin/claude-instances", "version": "0.1.0", "kind": "binary" },
     "self": false,
     "outdated": true,
     "binDir": "/home/me/.local/bin",
     "binDirOnPath": true
   }
   ```

2. `installed` is `null`: core is not installed yet, so the app offers to
   install it (`self install --json`).
3. `outdated` is `true`: the installed one is older, or one of the old
   scripts, so the app offers to update it (`self install --json`).
4. Otherwise core is already installed, at the same or a newer version, and
   the app leaves it alone. `self install` refuses to downgrade unless it is
   given `--force`.

`self install` never touches instances, and it removes the wrappers the
PowerShell installer left in `~/.local/bin`, so the new `claude-instances.exe`
is not hidden behind them.

`ls -a --json` returns every instance in one call (no sizes), and
`inspect <name> --json` returns one with its size. Both use the keys the app
reads today (`name`, `command`, `main`, `config`, `launchers`, `account`,
`org`, `lastUsed`, `sizeBytes`), with `lastUsed` in RFC 3339.

## Architecture

Clean Architecture: dependencies point inwards only, and each layer can be
tested without the outer ones.

```
cmd/claude-instances/      main: wires adapters into use cases and the CLI (and end-to-end tests)
internal/
  domain/                  entities and rules: names, instances, versions. No dependencies.
  usecase/                 what the tool does (create, ls, rm, self install...),
                           and the ports (interfaces) it needs: ports.go
  adapter/
    filesystem/            launchers, config folders, name badge, state file
    claude/                finds and runs Claude Code (exec on Unix, child process on Windows)
    selfinstall/           installs the program into the bin folder
  delivery/cli/            cobra commands: parse arguments, call use cases, print results
  platform/                folders per OS (home, ~/.local/bin, ~/.claude-instances)
  release/                 build version, set at release time
test/fakeclaude/           a stand-in for claude, used by the end-to-end tests
```

## Development

Requires Go 1.27.

```sh
cd core
go test ./...                 # unit and end-to-end tests
golangci-lint run ./...       # lint (v2 config: .golangci.yml)
go run ./cmd/claude-instances ls
goreleaser release --snapshot --clean   # build every platform into dist/
```

The end-to-end tests (`cmd/claude-instances/main_test.go`) build the program
and a fake `claude`, then run every command in a temporary home folder. CI runs
them on Linux.

Releases: pushing a `v*` tag runs `.github/workflows/release-core.yml`,
which publishes the binaries and `checksums.txt` that the install scripts
download, each with a signed build provenance attestation.
