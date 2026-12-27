<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/banner-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/banner-light.svg">
  <img alt="claude-instances: run independent Claude Code instances side by side" src="docs/assets/banner-light.svg" width="100%">
</picture>

<br/>

[![Tests](https://img.shields.io/github/actions/workflow/status/ribeirohugo/claude-instances/test-and-lint.yml?branch=main&style=flat-square&label=tests&logo=githubactions&logoColor=white)](https://github.com/ribeirohugo/claude-instances/actions/workflows/test-and-lint.yml)
[![Release](https://img.shields.io/github/v/release/ribeirohugo/claude-instances?include_prereleases&style=flat-square&color=3456e0&logo=github)](https://github.com/ribeirohugo/claude-instances/releases)
[![Go](https://img.shields.io/github/go-mod/go-version/ribeirohugo/claude-instances?filename=core%2Fgo.mod&style=flat-square&logo=go&logoColor=white&color=00ADD8)](core/go.mod)
[![Platforms](https://img.shields.io/badge/platforms-Windows%20%C2%B7%20macOS%20%C2%B7%20Linux-7a91ee?style=flat-square)](#-install)
[![License: MIT](https://img.shields.io/badge/license-MIT-b3c0f6?style=flat-square)](LICENSE)

**[Why?](#-why-not-just-an-alias)** · **[Install](#-install)** · **[Quick start](#-quick-start)** · **[Desktop app](#%EF%B8%8F-desktop-app)** · **[How it works](#-how-it-works)** · **[Commands](#-commands)** · **[Docs](docs/README.md)** · **[FAQ](docs/faq.md)**

</div>

<br/>

**claude-instances** runs several fully independent [Claude Code](https://claude.com/claude-code) instances on one machine, for example a work account and a personal account. Each one gets its own short command, login, settings, MCP servers, plugins, memory and history. Your original `claude` stays exactly as it is.

A handful of familiar commands manage everything: `create`, `ls`, `run`, `inspect`, `rename`, `rm`, `prune`. It comes as one small Go binary for every platform, plus an optional desktop app.

<p align="center">
  <img src="docs/assets/terminal.svg" alt="Terminal session: claude-instances create work, create personal, ls, then claude-work" width="860">
</p>

## ✨ Highlights

<table>
<tr>
<td width="33%" valign="top">

### 🔐 Truly separate
Every instance has its own login, `settings.json`, permissions, hooks, global `CLAUDE.md`, skills, agents, MCP servers, plugins, sessions and memory.

</td>
<td width="33%" valign="top">

### ⚡ One command each
`claude-work`, `claude-personal`, `claude-client-a`… Run them **at the same time** in different terminals. Each takes the same arguments as `claude`.

</td>
<td width="33%" valign="top">

### 🧩 Zero patching
It uses Claude Code's own `CLAUDE_CONFIG_DIR`. Launchers call `claude` by name, so they **keep working through every Claude Code update**.

</td>
</tr>
<tr>
<td valign="top">

### 🏷️ Know where you are
Each instance shows its name in Claude Code's status line and startup message, and sets `CLAUDE_INSTANCE` for your own scripts and prompts.

</td>
<td valign="top">

### 🖥️ Desktop app
A visual dashboard showing status, accounts, plan usage, login state, config editors and Claude Code actions. Every change goes through the CLI.

</td>
<td valign="top">

### 🛡️ Safe by design
It only touches files it created, never copies logins, never modifies your main `~/.claude`, and asks before deleting anything.

</td>
</tr>
</table>

## 🤔 Why not just an alias?

You can! `alias claude-work='CLAUDE_CONFIG_DIR=~/.claude-work claude'` is the core of it, and claude-instances uses that same variable. If one alias does the job for you, keep it. claude-instances is for the rest:

| | A shell alias | claude-instances |
|---|---|---|
| Works in bash, zsh, PowerShell, cmd and Git Bash, and from scripts and other tools | One shell, interactive only | ✅ Real commands on your `PATH` |
| Which account does each one use? | Start each, run `/status` | ✅ `claude-instances ls` |
| Start from your current setup without copying your login | `cp -r` and hope | ✅ `--copy-config` / `clone` copy an allowlist, never credentials |
| Which instance am I in right now? | – | ✅ Name in the status line |
| Rename, remove, restore | By hand | ✅ Only touches its own files, asks before deleting |
| Two instances on one account, `PATH` problems, stale launchers | – | ✅ `claude-instances doctor` |
| Plan usage of every account at a glance | – | ✅ Desktop app |

## 📦 Install

> [!NOTE]
> Requires [Claude Code](https://claude.com/claude-code) to be installed already (`claude` on your `PATH`).

<table>
<tr><th>🪟 Windows (PowerShell)</th><th>🍎 macOS · 🐧 Linux</th></tr>
<tr>
<td>

```powershell
irm https://raw.githubusercontent.com/ribeirohugo/claude-instances/main/install.ps1 | iex
```

</td>
<td>

```sh
curl -fsSL https://raw.githubusercontent.com/ribeirohugo/claude-instances/main/install.sh | sh
```

</td>
</tr>
</table>

**Windows, from cmd or Explorer:** download [`install.bat`](install.bat) and double-click it, or run this in cmd:
```bat
curl -fsSLO https://raw.githubusercontent.com/ribeirohugo/claude-instances/main/install.bat && install.bat
```
It runs `install.ps1` for you, so it does exactly the same thing.

The installer downloads the release for your system, **verifies its checksum**, and puts `claude-instances` in `~/.local/bin`, the same folder the native Claude Code installer uses. Open a new terminal afterwards.

- **Update:** run the installer again. It never replaces a newer version.
- **Pin a version:** set `CLAUDE_INSTANCES_VERSION=v0.1.0` before running it.
- **From source** (Go 1.27): `cd core && go run ./cmd/claude-instances self install`
- **Desktop app:** it bundles the CLI and offers to install or update it for you. See [Desktop app](#%EF%B8%8F-desktop-app).
- **Rather not pipe a script into your shell?** Read [`install.sh`](install.sh) / [`install.ps1`](install.ps1) first (they're short), or download the archive for your system from [Releases](https://github.com/ribeirohugo/claude-instances/releases) yourself. Each release file comes with a signed [build provenance attestation](https://docs.github.com/en/actions/security-for-github-actions/using-artifact-attestations), so you can check it was built by this repository's release workflow and not changed since:
  ```sh
  gh attestation verify claude-instances_linux_amd64.tar.gz --repo ribeirohugo/claude-instances
  ```

Upgrading from the earlier shell/PowerShell scripts? The installer replaces them and **keeps all your instances**.

## 🚀 Quick start

```sh
# 1. Create two instances
claude-instances create work                    # → claude-work
claude-instances create personal --copy-config  # → claude-personal, starting from your ~/.claude setup

# 2. Start one. The first run asks you to log in.
claude-work

# 3. See everything at a glance
claude-instances ls
```

```
NAME           COMMAND              ACCOUNT                        LAST USED         CONFIG
main           claude               me@example.com                 2026-12-11 09:35  ~/.claude
personal       claude-personal      me@example.org                 2026-12-10 21:14  ~/.claude-instances/personal
work           claude-work          me@acme.dev                    2026-12-11 14:52  ~/.claude-instances/work
```

> [!TIP]
> Want plain `claude` to use an instance in the current shell only?
> `claude-instances env work | iex` (PowerShell) or `eval "$(claude-instances env work)"` (bash/zsh). Then `env main` switches back.

Names use lowercase letters, digits and dashes: `work`, `personal`, `client-a`. New instances start with a fresh login. **Logins, history and project data are never copied.**

More in the **[Getting started guide →](docs/getting-started.md)**

## 🖥️ Desktop app

A visual home for all your instances. It is built with Electron, React and Material UI, and runs on Windows, macOS and Linux. It's optional: the CLI does everything on its own.

**Download** the Windows installer (or portable `.exe`) and the Linux AppImage from [Releases](https://github.com/ribeirohugo/claude-instances/releases). They aren't code-signed yet, so Windows SmartScreen asks you to confirm (**More info → Run anyway**). On macOS, [build it from source](docs/desktop-app.md#get-the-app) for now.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/instances-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/screenshots/instances-light.png">
  <img alt="Claude Instances desktop app: the instances list with status, account, plan, last use and size" src="docs/assets/screenshots/instances-light.png">
</picture>

<table>
<tr>
<td width="33%"><img src="docs/assets/screenshots/instance-dark.png" alt="Instance page: details, login, plan and how to run it"></td>
<td width="33%"><img src="docs/assets/screenshots/create-dark.png" alt="Create instance dialog with the equivalent CLI command"></td>
<td width="33%"><img src="docs/assets/screenshots/actions-dark.png" alt="Claude Code actions: log in, log out, doctor, MCP servers"></td>
</tr>
<tr>
<td align="center"><sub><b>Instance overview</b>: account, plan, launchers</sub></td>
<td align="center"><sub><b>Create &amp; clone</b>: shows the equivalent command</sub></td>
<td align="center"><sub><b>Actions</b>: login, doctor, MCP, plugins</sub></td>
</tr>
</table>

- **At a glance:** running/idle status, which sessions are working or need you, account, plan and organization, login state, plan usage (session and weekly limits), last use and disk size.
- **Ask the assistant** in the sidebar about the app, its settings and your instances. It has no tools: it suggests changes, and you click to make them.
- **Start the 5-hour session** of a Claude plan with one click, or automatically if you turn that on. It sends a tiny message, only when no session is running.
- **Manage:** create, clone, rename, delete and restore instances. Every dialog shows the equivalent CLI command.
- **Open in terminal:** Windows Terminal, Terminal.app or your Linux terminal, with an optional project folder, `-c` (continue) and extra arguments, or the model, effort, permission mode, a Git worktree, Chrome and Remote Control.
- **Projects:** find the Git repositories in the folders your instances trust, or add folders yourself. Keep a task list for each, and open any instance there with the model, effort and task you pick. Schedule a prompt for a set time, or for when your next 5-hour session or week starts.
- **Folder rules:** give each instance a start folder, and link folders to instances: the app asks before it opens the wrong one there.
- **Compare** two instances, and copy settings, skills or agents between them.
- **Skills & agents:** list, create, edit, delete and turn off the skills, agents and commands of your instances, all in one page or one instance at a time, and see about how much context they take in every session.
- **Trusted folders:** see where each instance starts without asking, and make it ask again.
- **Health:** what `claude-instances doctor` finds, with buttons to fix it.
- **Tray and notifications:** keep it running with the window closed, and get told when a session needs you, at 80% of a plan limit, when it resets, or when a login expires.
- **Edit:** `settings.json` (with JSON validation), `CLAUDE.md` and keybindings for each instance.
- **Built-in terminal panel** (<kbd>Ctrl</kbd>+<kbd>`</kbd>): shows every command the app runs, and lets you type your own.
- **Light and dark** themes that follow your system.

The login and usage checks never send a prompt, so they never use tokens. Only starting a 5-hour session does, when you click it or turn on doing it automatically, the prompts you schedule, and the assistant, when you ask it something. The usage check is the only network request the app makes on its own, and you can turn it off in **Settings**. Read the **[Desktop app guide →](docs/desktop-app.md)**

## 🧠 How it works

Claude Code reads its configuration from the folder in `CLAUDE_CONFIG_DIR`. Each instance is a tiny launcher script that sets that variable to its own folder, then runs the normal `claude`:

```mermaid
flowchart LR
    M["<b>claude</b>"] --> CM[("~/.claude")]
    W["<b>claude-work</b>"] -- "CLAUDE_CONFIG_DIR" --> CW[("~/.claude-instances/work")]
    P["<b>claude-personal</b>"] -- "CLAUDE_CONFIG_DIR" --> CP[("~/.claude-instances/personal")]
    CM -.- CC{{"one Claude Code install<br/>shared program and updates"}}
    CW -.- CC
    CP -.- CC
```

| 🔒 Separate per instance | 🤝 Shared by all instances |
|---|---|
| Login / account | The Claude Code program itself (and its updates) |
| `settings.json`, permissions, hooks | Your project files, including `<project>/.claude/` and `<project>/CLAUDE.md` |
| Global `CLAUDE.md`, skills, agents, commands | |
| MCP servers, plugins | |
| History, sessions, memory | |

Deep dive: **[How it works →](docs/how-it-works.md)**

## 📖 Commands

| Command | What it does |
|---|---|
| `create <name>` | Create `claude-<name>` with a fresh config folder. Options: `--copy-config`, `--from <name>`, `--no-badge`, `--no-share`, `--force` |
| `clone <src> <new>` | New instance with the config of another one (no login or history) |
| `ls` | List instances, `main` first. Options: `-a` (also removed ones), `-s` (sizes), `-q` (names only), `--json` |
| `run <name> [args…]` | Start an instance. Extra arguments go to `claude`, e.g. `run work -c` |
| `inspect <name>` | Launchers, config folder, account and org, last use, size (`--json`) |
| `rename <old> <new>` | Rename the command and move the config folder |
| `rm <name>…` | Remove the commands but keep the config folders. `--purge` deletes them too, `--all` takes every instance |
| `prune` | Delete config folders kept by earlier `rm`s |
| `share <name>…` | Load your `~/.claude/CLAUDE.md` in an instance too (new instances do by default). `unshare` stops it, `--all` takes every instance |
| `sync <from> <to> [item…]` | Compare the setup of two instances, and copy settings, skills or agents between them (`--all` for everything that differs). Never logins or history |
| `env <name>` | Print the line that points plain `claude` at an instance in the current shell |
| `sessions [<name>]` | List, search, read (`show`), continue (`resume`) and delete (`rm`) the conversations of an instance, or of all of them. `resume` opens the session in the folder it ran in |
| `hi <name>…` | Start the 5-hour session of the plan with a tiny message, only if none is running. `--all` takes every instance |
| `doctor` | Check the setup and say how to fix it: `claude` and launchers on `PATH`, stale launchers, two instances on one account |
| `completion <shell>` | <kbd>Tab</kbd> completion for bash, zsh, fish and PowerShell, instance names included |
| `self status \| install \| uninstall` | Manage the `claude-instances` command itself |

Aliases: `add`/`new` → `create` · `list`/`ps` → `ls` · `remove` → `rm` · `start` → `run` · `mv` → `rename` · `cp` → `clone` · `history` → `sessions`

Every flag, JSON output and environment variable is in the **[CLI reference →](docs/cli-reference.md)**

## 🏷️ Seeing which instance you are in

`create` adds two settings to the instance's `settings.json`, so each instance shows its name inside Claude Code:

```json
{
  "statusLine": { "type": "command", "command": "echo claude-work" },
  "companyAnnouncements": ["Claude Code instance: work"]
}
```

A setting is only added if it isn't there already, so your own status line is kept. Use `--no-badge` to skip both. Launchers also export `CLAUDE_INSTANCE=<name>` for your own scripts, for example `echo "[$CLAUDE_INSTANCE] $(pwd)"` in a status line script.

## 🛡️ Safety guarantees

- ✅ **Your main Claude Code is never modified.** `main` (plain `claude`, `~/.claude`) is listed and can be inspected, run or cloned, but `rm main` and `rename main` are refused. The only change it makes in `~/.claude` is deleting sessions you name with `sessions rm main <id>`.
- ✅ **It only touches its own files.** Launchers carry a `claude-instance-managed` marker and config folders a `.claude-instance` tag. `ls`, `rm`, `rename` and `prune` ignore everything else.
- ✅ **Logins are never copied.** `--copy-config` and `clone` copy setup only (`CLAUDE.md`, settings, keybindings, skills, agents, commands).
- ✅ **Deletes are deliberate.** `rm` keeps the config folder by default, and `--purge` asks you to type the name.
- ✅ **No telemetry.** The CLI never uses the network itself; only `hi` has Claude Code send a message, when you run it. The only request the desktop app makes on its own is the optional plan usage check, sent to `api.anthropic.com` and nowhere else. Starting sessions automatically is off by default.
- ✅ **Tested for all of this.** The end-to-end tests run the real binary against a throwaway home folder on Linux, on every push.

> [!IMPORTANT]
> **For accounts you're entitled to.** claude-instances keeps separate accounts apart: work and personal, or one per client or organization. It never pools usage or switches accounts for you, and it isn't a way around plan limits. Each account remains subject to [Anthropic's terms](https://www.anthropic.com/legal).

## 🗂️ Where things live

| | Location |
|---|---|
| `claude-instances` | `~/.local/bin/claude-instances` (`.exe` on Windows) |
| Launchers | `~/.local/bin/claude-<name>` (+ `claude-<name>.cmd` on Windows) |
| Instance config | `~/.claude-instances/<name>/` |

Override them with `CLAUDE_INSTANCE_BIN` (launchers and the command) and `CLAUDE_INSTANCES_DIR` (config folders).

## 🧑‍💻 Development

The repo has two parts:

| Folder | What | Stack |
|---|---|---|
| [`core/`](core/README.md) | The `claude-instances` CLI | Go 1.27, Cobra, Clean Architecture |
| [`desktop-client/`](desktop-client/README.md) | The desktop app | Electron, React, TypeScript, MUI |

```sh
cd core && go test ./...                                      # CLI: unit + end-to-end tests
cd desktop-client && npm install && npm run build:core && npm run dev   # desktop app with hot reload
```

Read **[CONTRIBUTING.md](CONTRIBUTING.md)** for the full workflow: lint, the security audit, pre-commit hooks and releases.

## 🧹 Uninstall

```sh
claude-instances rm work --purge     # optional, per instance
claude-instances self uninstall      # removes the command, existing claude-<name> launchers keep working
```

To delete **every** instance, with its login and history, run `claude-instances rm --all --purge` first. Your main `claude` is never touched.

**Desktop app on Windows:** uninstall it from Windows Settings. It removes only the app, unless you tick **Delete my instances** or **Remove the claude-instances command**.

## 📄 License

[MIT](LICENSE) © Hugo Ribeiro

<sub>claude-instances is an independent project. It is not affiliated with or endorsed by Anthropic. "Claude" and "Claude Code" are trademarks of Anthropic.</sub>
