# claude-instances

Run several fully independent [Claude Code](https://claude.com/claude-code)
instances side by side, for example a work account and a personal account,
each with its own short command.

```powershell
claude-instances create work       # creates the command: claude-work
claude-instances create personal   # creates the command: claude-personal
claude-instances ls                # list them (and your main claude), with their accounts

claude-work                        # Claude Code, work login and settings
claude-personal                    # Claude Code, personal login and settings
claude                             # your original Claude Code, untouched
```

Think of it as `docker` for Claude Code instances: `create`, `ls`, `run`,
`inspect`, `rename`, `rm`, `prune`.

All instance config folders live together in `~/.claude-instances`, one
folder per instance.

## How it works

Claude Code reads the `CLAUDE_CONFIG_DIR` environment variable. Each instance
is a tiny launcher script that sets it to its own folder and then runs the
normal `claude`:

| Command           | Config folder                  |
|-------------------|--------------------------------|
| `claude`          | `~/.claude` (unchanged)        |
| `claude-work`     | `~/.claude-instances/work`     |
| `claude-personal` | `~/.claude-instances/personal` |

| Separate per instance                         | Shared by all instances                      |
|-----------------------------------------------|----------------------------------------------|
| Login / account                               | The Claude Code program itself (and updates) |
| `settings.json`, permissions, hooks           | Project files, incl. `<project>/.claude/` and `<project>/CLAUDE.md` |
| Global `CLAUDE.md`, skills, agents, commands  |                                              |
| MCP servers, plugins                          |                                              |
| History, sessions, memory                     |                                              |

Instances can run at the same time. Launchers call `claude` by name, so they
keep working after Claude Code updates.

`claude-instances` is a single Go program for Windows, macOS and Linux (in
[`core/`](core/README.md)). The desktop app in
[`desktop-client/`](desktop-client/README.md) is optional.

## Install

Requires Claude Code already installed (`claude` on your PATH). You can
install the command on its own, or install the [desktop app](#desktop-app),
which ships with it and offers to install it when it is missing or older.

**Windows (PowerShell):**

```powershell
irm https://raw.githubusercontent.com/ribeirohugo/claude-instances/main/install.ps1 | iex
```

**macOS / Linux:**

```sh
curl -fsSL https://raw.githubusercontent.com/ribeirohugo/claude-instances/main/install.sh | sh
```

The installer downloads the release for your system from GitHub, checks its
checksum and runs `claude-instances self install`, which copies it to
`~/.local/bin`. It never replaces a newer version, and it replaces the
earlier shell / PowerShell script version of claude-instances (your
instances are kept). Set `CLAUDE_INSTANCES_VERSION=v0.1.0` for a given
release. Then open a new terminal. Run the installer again any time to update.

From a clone, with Go 1.26: `cd core && go run ./cmd/claude-instances self install`.

## Usage

```
claude-instances create <name> [--copy-config | --from <name>] [--force] [--no-badge]
claude-instances ls [-a] [-q] [-s] [--json]
claude-instances run <name> [claude args...]
claude-instances inspect <name> [--json]
claude-instances rename <old> <new>
claude-instances clone <src> <new>
claude-instances rm <name>... [--purge] [--yes]
claude-instances prune [--yes]
claude-instances env <name> [--unset] [--shell sh|powershell|cmd]
claude-instances self status | install | uninstall
claude-instances help | version
```

| Command                        | What it does                                                         |
|--------------------------------|----------------------------------------------------------------------|
| `create <name>`                | Creates `claude-<name>` with an empty config folder `~/.claude-instances/<name>` |
| `create <name> --copy-config`  | Also copies `CLAUDE.md`, `settings.json`, `keybindings.json`, `skills/`, `agents/`, `commands/` from your main `~/.claude` |
| `create <name> --from <other>` | Copies the same items from another instance instead (same as `clone <other> <name>`) |
| `create <name> --force`        | Rewrites the launcher of an existing instance                        |
| `create <name> --no-badge`     | Does not add the instance name to Claude Code's screen (see below)   |
| `ls`                           | Lists instances: name, command, account, last used, config folder. The first row, `main`, is your original `claude` |
| `ls -a`                        | Also lists config folders kept by `rm` (shown as `(removed)`)        |
| `ls -q`                        | Names only, for scripts (without `main`)                             |
| `ls -s` / `ls --json`          | Adds each config folder's size / prints JSON                         |
| `run <name> [args]`            | Starts the instance; args go to `claude` (e.g. `run work -c`)        |
| `inspect <name>`               | Details: launchers, config folder, account and org, last use, size (`--json` for scripts) |
| `rename <old> <new>`           | Renames the command and moves the config folder (close the instance first) |
| `rm <name>...`                 | Removes the commands, keeps the config folders                       |
| `rm <name> --purge`            | Also deletes its config folder (asks you to type the name; `--yes` skips) |
| `prune`                        | Deletes config folders kept by earlier `rm`s (asks first; `--yes` skips) |
| `env <name>`                   | Prints the line that makes plain `claude` use the instance in the current shell (`env main` undoes it) |
| `self status`                  | Shows the installed `claude-instances` and whether it is older than this one |
| `self install`                 | Installs or updates the command in `~/.local/bin` (never downgrades without `--force`) |
| `self uninstall`               | Removes the command; instances keep working                          |

Aliases: `add`/`new` = `create`, `list`/`ps` = `ls`, `remove` = `rm`,
`start` = `run`, `mv` = `rename`, `cp` = `clone`. The old `claude-instance`
command still works too.

```powershell
claude-instances env work | iex          # PowerShell
eval "$(claude-instances env work)"      # bash / zsh / Git Bash
claude                                   # now uses the work instance
```

Names use lowercase letters, digits and dashes: `work`, `personal`, `client-a`.
Logins, history and project data are never copied.

## The main instance

Your original Claude Code, the plain `claude` command with its config in
`~/.claude`, is listed as `main`:

```
NAME           COMMAND              ACCOUNT                        LAST USED         CONFIG
main           claude               me@example.com                 2026-12-11 09:35  ~/.claude
work           claude-work          me@company.com                 2026-12-11 09:29  ~/.claude-instances/work
```

`inspect main`, `run main` (plain `claude`), `env main` (points `claude` back
at `~/.claude`) and `clone main <new>` (the same as `create <new> --copy-config`)
work like for any instance. claude-instances does not manage it, so `rm main`
and `rename main` are refused, and `main` cannot be used as an instance name.

On first run, each new instance asks you to log in. Use `/status` inside
Claude Code (or `claude-instances ls`) to confirm which account an instance is using.

## Seeing which instance you are in

`create` adds two settings to the instance's `settings.json`, so each
instance shows its name inside Claude Code:

```json
{
  "statusLine": { "type": "command", "command": "echo claude-work" },
  "companyAnnouncements": ["Claude Code instance: work"]
}
```

- **Status line**: `claude-work` stays visible at the bottom of the screen.
- **Startup message**: `Claude Code instance: work` is shown when it starts.

A setting is only added if it is not already there, so a status line of your
own (for example one copied with `--copy-config`) is kept. `rename` and
`clone` update the name in these settings. Use `--no-badge` to skip them, or
edit or delete them in the settings file at any time. Claude Code's banner
and logo themselves cannot be changed.

Launchers also set `CLAUDE_INSTANCE=<name>`, so your own status line script,
hooks or shell prompt can show it, for example in a status line script:
`echo "[$CLAUDE_INSTANCE] $(pwd)"`.

## Where things are installed

| Platform    | Files                                                                 |
|-------------|-----------------------------------------------------------------------|
| Windows     | `~\.local\bin\claude-instances.exe` (PowerShell, cmd and Git Bash) |
| macOS/Linux | `~/.local/bin/claude-instances`                                       |
| Instances   | Launchers `~/.local/bin/claude-<name>` (+ `.cmd` on Windows), config in `~/.claude-instances/<name>` |

`~/.local/bin` is where the native Claude Code installer puts `claude`, so it
is normally on your PATH already. Set `CLAUDE_INSTANCE_BIN` to use another
folder (set it for both the installer and the command). Set
`CLAUDE_INSTANCES_DIR` to keep the config folders somewhere other than
`~/.claude-instances`.

Launchers created by this tool contain the marker `claude-instance-managed`;
`ls`, `rm` and `rename` only ever touch files with that marker. Config folders
get a `.claude-instance` file, and `prune` only deletes folders that have it, so
folders something else puts in `~/.claude-instances` are never touched.

## Desktop app

[`desktop-client/`](desktop-client/README.md) has a desktop app (Electron +
React + Material UI) to manage instances visually, Docker Desktop style: list,
create, clone, rename and delete instances, open them in a terminal, see which
are running and which are logged in, see each one's plan usage (the session and
weekly limits `/usage` shows), and edit their `settings.json` and `CLAUDE.md`.
It also shows your main `claude` (which it never renames or removes). It runs
`claude-instances` for every change.

The app ships with its own copy of `claude-instances`. It uses the installed
command when that is the same version or newer, and otherwise its own copy,
and it offers to install or update the command (Settings, or the banner on
the Instances page). If the command is already installed and up to date, it
is left alone.

```sh
cd desktop-client
npm install
npm run build:core   # builds ../core into core-bin/ (needs Go 1.26)
npm run dev
```

## Development

The [Test and Lint](.github/workflows/test-and-lint.yml) workflow runs on every
push to `main` and every pull request:

| Job                  | What it runs                                                              |
|----------------------|---------------------------------------------------------------------------|
| Lint and audit       | shellcheck and PSScriptAnalyzer (install scripts), oxlint and `tsc` for the desktop app, then `scripts/audit.sh` |
| Lint and audit core  | golangci-lint and govulncheck in `core`                                   |
| Test core            | `go vet`, `go test -race` and a cross-compile of every release target, on Ubuntu, macOS and Windows |
| Test desktop app     | `npm test` (vitest), `npm run build` and `npm run build:core` in `desktop-client` |

The core tests run the real program in a throwaway home folder with a fake
`claude`, so they never touch your instances. They include the safety rules:
unsafe names are refused, files without the marker or tag are never changed or
deleted, `main` is never touched, and logins are never copied.

`scripts/audit.sh` is the security audit. It fails when a Claude Code login,
state or config folder (`.credentials.json`, `.claude.json`, `.claude/`,
`.claude-*/`) or an `.env` / key file is tracked by git; when a tracked file
contains an Anthropic API key, OAuth token or private key; or when a locked npm
package of the desktop app has a high or critical advisory.

```sh
sh scripts/audit.sh                          # security audit
cd core && go test ./... && golangci-lint run ./...
pwsh -File scripts/lint-powershell.ps1       # PSScriptAnalyzer (install.ps1)
cd desktop-client && npm run lint && npm run typecheck && npm test
```

Releases: pushing a `v*` tag runs the [Release core](.github/workflows/release-core.yml)
workflow, which publishes the binaries the install scripts download.

`npm install` in `desktop-client` turns on the pre-commit hook in
[`.githooks/`](.githooks/pre-commit) (or run `git config core.hooksPath
.githooks`). It runs the audit on every commit, and the lint and tests for the
parts you changed. A tool that is not installed (Go, golangci-lint,
shellcheck, PSScriptAnalyzer) is skipped with a warning.

## Uninstall

```sh
claude-instances rm work --purge        # optional, per instance
claude-instances self uninstall
```

Uninstalling the tool leaves existing `claude-<name>` commands working.

## Notes

- Your original `claude` command and `~/.claude` folder are never modified
  (the desktop app writes to `~/.claude` only when you save a file in its
  editor for `main`).
- macOS stores logins in the Keychain. After logging in to two instances,
  check `/status` in each to confirm they show different accounts.
- To make a copy of an instance's setup for a new one:
  `claude-instances clone client-a client-b`.

## License

MIT
