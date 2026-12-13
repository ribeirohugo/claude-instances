# 🚀 Getting started

This guide takes you from nothing to two Claude Code accounts running side by side in about two minutes.

**Contents:** [Requirements](#requirements) · [Install](#1-install) · [Create instances](#2-create-your-instances) · [Log in](#3-log-in) · [Daily use](#4-daily-use) · [Use an instance in the current shell](#5-use-an-instance-in-the-current-shell) · [Tidy up](#6-rename-clone-and-remove) · [Update and uninstall](#update-and-uninstall)

---

## Requirements

- **Claude Code** installed, with `claude` on your `PATH`. Check with `claude --version`.
- **Windows 10/11, macOS or Linux.** On Windows, PowerShell, cmd and Git Bash all work.

## 1. Install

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

The installer:

1. downloads the release for your OS and CPU from GitHub,
2. checks it against the release's `checksums.txt`,
3. runs `claude-instances self install`, which copies it to `~/.local/bin`.

It never replaces a newer version, and it replaces the earlier shell/PowerShell script version of claude-instances (your instances are kept). **Open a new terminal** afterwards, then check:

```sh
claude-instances version
claude-instances doctor      # checks claude and the launcher folder are on PATH
```

Optional: <kbd>Tab</kbd> completion for commands and instance names (see [`completion`](cli-reference.md#completion) for zsh, fish and PowerShell):

```sh
echo 'eval "$(claude-instances completion bash)"' >> ~/.bashrc
```

<details>
<summary><b>Other ways to install</b></summary>

- **A specific release:** set `CLAUDE_INSTANCES_VERSION` first.
  ```sh
  curl -fsSL https://raw.githubusercontent.com/ribeirohugo/claude-instances/main/install.sh | CLAUDE_INSTANCES_VERSION=v0.1.0 sh
  ```
  ```powershell
  $env:CLAUDE_INSTANCES_VERSION = 'v0.1.0'; irm https://raw.githubusercontent.com/ribeirohugo/claude-instances/main/install.ps1 | iex
  ```
- **From a clone** (needs Go 1.27):
  ```sh
  cd core && go run ./cmd/claude-instances self install
  ```
- **With the desktop app:** it ships with its own copy of the CLI and offers to install it when it is missing or older. See [Desktop app](desktop-app.md).
- **Another folder:** set `CLAUDE_INSTANCE_BIN` for both the installer and the command.

</details>

## 2. Create your instances

```sh
claude-instances create work
claude-instances create personal
```

Each `create` makes:

- a command, `claude-<name>`, in `~/.local/bin`,
- a config folder, `~/.claude-instances/<name>`,
- a name badge in that folder's `settings.json`, so the instance shows its name inside Claude Code (see [below](#see-which-instance-you-are-in)).

### Start from an existing setup

A new instance starts empty by default. To reuse the `CLAUDE.md`, settings, keybindings, skills, agents and commands you already have:

```sh
claude-instances create personal --copy-config   # copy from your main ~/.claude
claude-instances create client-b --from client-a # copy from another instance
claude-instances clone client-a client-b         # the same thing
```

> [!IMPORTANT]
> Only setup is copied. **Logins, history and project data are never copied**, so every instance always has its own account.

### Naming rules

Names use lowercase letters, digits and dashes, for example `work`, `personal` or `client-a`. `main` is reserved for your original Claude Code.

## 3. Log in

Start each instance once. Claude Code asks you to log in the first time:

```sh
claude-work        # log in with your work account
claude-personal    # log in with your personal account
```

Then confirm which account each one uses:

```sh
claude-instances ls
```

```
NAME           COMMAND              ACCOUNT                        LAST USED         CONFIG
main           claude               me@example.com                 2026-12-11 09:35  ~/.claude
personal       claude-personal      me@example.org                 2026-12-10 21:14  ~/.claude-instances/personal
work           claude-work          me@acme.dev                    2026-12-11 14:52  ~/.claude-instances/work
```

Inside Claude Code, `/status` shows the same thing. `claude-instances doctor` warns if two instances ended up on the same account.

> [!NOTE]
> **macOS:** Claude Code stores logins in the Keychain. After logging in to two instances, run `/status` in each to make sure they show different accounts. See the [FAQ](faq.md#macos-both-instances-show-the-same-account).

## 4. Daily use

```sh
claude-work                  # start the work instance
claude-work -c               # continue the last conversation (any claude flag works)
claude-instances run work -c # the same, through the CLI
claude                       # your original Claude Code, as always
```

Instances can run **at the same time**, in different terminals or even in the same project folder.

### See which instance you are in

Each instance shows its name in two places:

- **Status line:** `claude-work` stays visible at the bottom of the screen.
- **Startup message:** `Claude Code instance: work` appears when it starts.

Launchers also set `CLAUDE_INSTANCE=<name>`, which you can use in your own status line script, hooks or shell prompt:

```sh
echo "[$CLAUDE_INSTANCE] $(pwd)"
```

Don't want the badge? Create with `--no-badge`, or remove the `statusLine` and `companyAnnouncements` entries from the instance's `settings.json` at any time.

## 5. Use an instance in the current shell

Sometimes you want plain `claude`, or a tool that calls it, to use an instance. `env` prints the line that does it for the current shell only:

```powershell
claude-instances env work | iex          # PowerShell
```

```sh
eval "$(claude-instances env work)"      # bash / zsh / Git Bash
```

```sh
claude                                   # now uses the work instance
claude-instances env main | iex          # (or eval) switch back to ~/.claude
```

## 6. Rename, clone and remove

```sh
claude-instances rename client-a acme    # close the instance first
claude-instances clone acme acme-staging # same setup, fresh login
claude-instances rm acme-staging         # removes the command, keeps the config folder
claude-instances ls -a                   # kept folders show as (removed)
claude-instances create acme-staging     # brings it back, reusing the kept folder
claude-instances prune                   # deletes kept folders (asks first)
claude-instances rm acme --purge         # removes the command and deletes the config (asks you to type the name)
```

## Update and uninstall

**Update:** run the installer again. `self status` tells you whether the installed version is older.

**Uninstall:**

```sh
claude-instances rm work --purge     # optional, per instance
claude-instances self uninstall      # removes claude-instances itself
```

Existing `claude-<name>` launchers keep working after the tool is uninstalled. Remove them with `rm` first if you want them gone: `claude-instances rm --all --purge` deletes every instance, with its login and history.

The Windows uninstaller of the desktop app can do both for you. See [Desktop app](desktop-app.md#uninstall).

---

**Next:** [CLI reference](cli-reference.md) · [Desktop app](desktop-app.md) · [How it works](how-it-works.md)
