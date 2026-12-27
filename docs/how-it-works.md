# 🧠 How it works

claude-instances has no daemon, no proxy and no patches. It builds on one feature of Claude Code, the `CLAUDE_CONFIG_DIR` environment variable, and adds small, clearly marked files around it.

**Contents:** [The idea](#the-idea) · [Launchers](#launchers) · [Config folders](#config-folders) · [What is separate](#what-is-separate-and-what-is-shared) · [The main instance](#the-main-instance) · [Safety](#safety-rules) · [Architecture](#architecture) · [App ↔ CLI](#how-the-desktop-app-uses-the-cli)

---

## The idea

Claude Code keeps everything that makes it *yours* (login, settings, memory, history, MCP servers, plugins) in one config folder, `~/.claude` by default. When `CLAUDE_CONFIG_DIR` is set, it uses that folder instead.

So an "instance" is just **a command that sets `CLAUDE_CONFIG_DIR` to its own folder and then runs `claude`**:

```mermaid
sequenceDiagram
    autonumber
    actor You
    participant L as claude-work (launcher)
    participant C as claude (Claude Code)
    participant D as ~/.claude-instances/work
    You->>L: claude-work -c
    L->>L: set CLAUDE_CONFIG_DIR, CLAUDE_INSTANCE=work
    L->>C: exec claude -c
    C->>D: read login, settings, memory, history
    C-->>You: Claude Code, signed in as your work account
```

Because launchers call `claude` **by name**, they keep working after every Claude Code update, and every instance always runs the same, current version.

## Launchers

Launchers live in `~/.local/bin`, the same folder the native Claude Code installer uses for `claude`, so they are on your `PATH` already.

<table>
<tr><th>macOS · Linux · Git Bash: <code>claude-work</code></th></tr>
<tr><td>

```sh
#!/bin/sh
# claude-instance-managed
# Claude Code instance 'work'. Manage with: claude-instances
CLAUDE_INSTANCE=work CLAUDE_CONFIG_DIR="$HOME/.claude-instances/work" exec claude "$@"
```

</td></tr>
<tr><th>Windows (PowerShell, cmd): <code>claude-work.cmd</code></th></tr>
<tr><td>

```bat
@echo off
rem claude-instance-managed
rem Claude Code instance 'work'. Manage with: claude-instances
set "CLAUDE_CONFIG_DIR=%USERPROFILE%\.claude-instances\work"
set "CLAUDE_INSTANCE=work"
claude %*
```

</td></tr>
</table>

On Windows both files are written, so the instance works in PowerShell, cmd **and** Git Bash. The `claude-instance-managed` marker is how claude-instances recognizes its own files (see [Safety](#safety-rules)).

## Config folders

```
~/.claude-instances/
├── work/
│   ├── .claude-instance     ← tag: "created by claude-instances"
│   ├── .claude.json         ← Claude Code state (account, last use)
│   ├── .credentials.json    ← the login (never copied)
│   ├── settings.json        ← incl. the name badge
│   ├── CLAUDE.md
│   ├── skills/ agents/ commands/
│   └── projects/ todos/ ... ← history and sessions
└── personal/
    └── ...
```

- **Account and last use** come from the instance's `.claude.json`. Its modified time is "last used".
- **`--copy-config` / `--from` / `clone`** copy only `CLAUDE.md`, `settings.json`, `keybindings.json`, `skills/`, `agents/` and `commands/`.
- **`rm`** deletes the launchers but keeps the folder. `create <name>` reuses it, and `prune` deletes it.

## What is separate, and what is shared

| 🔒 Separate per instance | 🤝 Shared by all instances |
|---|---|
| Login / account | The Claude Code program itself, and its updates |
| `settings.json`, permissions, hooks | Project files, including `<project>/.claude/` and `<project>/CLAUDE.md` |
| Global `CLAUDE.md`, skills, agents, commands | Anything outside the config folder |
| MCP servers, plugins | |
| History, sessions, memory | |

Project-level config is shared on purpose: when two instances open the same repository, they see the same project settings and `CLAUDE.md`, just as two people on a team would.

## The main instance

Your original Claude Code (plain `claude`, `~/.claude`, and its state file `~/.claude.json`) appears in every list as **`main`**. You can `inspect`, `run`, `env` and `clone` it, but claude-instances **does not manage it**: it never writes to it (the desktop app does only when you save a file of it, change its skills and agents, or stop trusting a folder), and `rm main` and `rename main` are refused. `main` is also a reserved name.

## Safety rules

| Rule | How it's enforced |
|---|---|
| Only touch our own launchers | `ls`, `rm` and `rename` only act on files that contain `claude-instance-managed`. A `claude-foo` that you or another tool created is left alone, and `create` refuses to overwrite it without `--force` |
| Only delete our own folders | `prune` and `rm --purge` only delete folders that have the `.claude-instance` tag |
| Never modify `main` | `~/.claude` is read only. `main` can't be removed, renamed or used as a name |
| Never copy logins | Copying is an allowlist of setup files. `.credentials.json`, `.claude.json` and history are never in it |
| Safe names | Names must match `^[a-z0-9][a-z0-9-]*$`, so a name can't contain a path |
| Deletes are deliberate | `rm` keeps data by default. `--purge` asks you to type the name. `prune` asks first |
| No downgrades | `self install` refuses to replace a newer version without `--force` |

Each rule has end-to-end tests. They build the real binary and a fake `claude`, then run every command in a throwaway home folder on Linux.

## Architecture

```mermaid
flowchart TB
    subgraph app["desktop-client/ (Electron)"]
        R["Renderer<br/>React + MUI"] <-->|IPC via preload| MP["Main process<br/>cli.ts · account.ts · processes.ts"]
    end
    subgraph core["core/ (Go)"]
        CLI["delivery/cli<br/>cobra commands"] --> UC["usecase<br/>create, ls, rm, self install…"]
        UC --> DOM["domain<br/>names, instances, versions"]
        UC -.ports.-> AD["adapter<br/>filesystem · claude · selfinstall"]
    end
    MP -->|"runs claude-instances … --json"| CLI
    MP -->|"claude auth status"| CC["Claude Code"]
    AD -->|"writes"| FS[("~/.local/bin<br/>~/.claude-instances")]
    AD -->|"exec"| CC
```

The Go core follows **Clean Architecture**: dependencies point inwards only, and each layer can be tested without the outer ones.

```
core/
├── cmd/claude-instances/   main: wires adapters into use cases and the CLI (+ end-to-end tests)
├── internal/
│   ├── domain/             entities and rules: names, instances, versions. No dependencies
│   ├── usecase/            what the tool does, and the ports (interfaces) it needs
│   ├── adapter/
│   │   ├── filesystem/     launchers, config folders, name badge, state file
│   │   ├── claude/         finds and runs Claude Code (exec on Unix, child process on Windows)
│   │   └── selfinstall/    installs the program into the bin folder
│   ├── delivery/cli/       cobra commands: parse arguments, call use cases, print results
│   ├── platform/           folders per OS
│   └── release/            build version, set at release time
└── test/fakeclaude/        a stand-in for claude, used by the end-to-end tests
```

## How the desktop app uses the CLI

The app reimplements nothing. Each feature maps to a CLI call or a Claude Code command:

| Feature | Under the hood |
|---|---|
| List | `claude-instances ls -a --size --json` (main, instances and removed ones, in one run) |
| Create / clone | `create <name> [--copy-config \| --from <x>] [--no-badge] [--no-share]`, `clone` |
| Shared instructions | `share <name>`, `unshare <name>` |
| Compare and copy | `sync <from> <to> --json`, `sync <from> <to> <item>...` |
| Health | `doctor --json`. Its fixes are checked against a fixed list: `create <name> --force`, `share`, `prune --yes`, `run` |
| Rename / delete | `rename <old> <new>`, `rm <name>... [--purge --yes]` |
| Restore / prune | `create <name>` (reuses the kept folder), `prune --yes` |
| Shell lines | `env <name> --shell <powershell\|cmd\|sh>` |
| Open in terminal | Runs the launcher (`claude-<name>`, or `claude` for main) in a new terminal window |
| Login | `claude auth status --json` with the instance's `CLAUDE_CONFIG_DIR` |
| Plan usage | The endpoint `/usage` reads, with the instance's OAuth token |
| Actions | `claude <args>` from a fixed allowlist, with the instance's `CLAUDE_CONFIG_DIR` |
| Config editors | Reads and writes the files in the config folder directly. A save is refused when the file changed since it was read, and replaces the file in one step |
| Install the CLI | `self status --json` and `self install --json` with the bundled copy |
