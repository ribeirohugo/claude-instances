# ❓ FAQ & troubleshooting

**Jump to:** [General](#general) · [Troubleshooting](#troubleshooting) · [Desktop app](#desktop-app)

---

## General

<details>
<summary><b>Does this change or patch Claude Code?</b></summary>

No. It uses Claude Code's own `CLAUDE_CONFIG_DIR` environment variable. Launchers are a few lines of shell or batch script that set it and run `claude`. Uninstall claude-instances and Claude Code is exactly as it was.

</details>

<details>
<summary><b>Will my instances break when Claude Code updates?</b></summary>

No. Launchers call `claude` by name, so they always run the Claude Code you have installed, current version included. All instances share one install and its updates.

</details>

<details>
<summary><b>Can I run two instances at the same time?</b></summary>

Yes, in separate terminals, even in the same project folder. Each one uses its own login and session history.

</details>

<details>
<summary><b>Is my original <code>claude</code> affected?</b></summary>

No. `claude` and `~/.claude` are never modified. They show up as `main` in `ls` and in the app, but `rm main` and `rename main` are refused. The only exception: the desktop app writes to `~/.claude` when you save a file in its editor for `main`.

</details>

<details>
<summary><b>What does <code>--copy-config</code> copy?</b></summary>

`CLAUDE.md`, `settings.json`, `keybindings.json`, `skills/`, `agents/` and `commands/`. **Never** the login, history, sessions or project data.

</details>

<details>
<summary><b>Do project settings (<code>.claude/</code> in a repo) stay separate?</b></summary>

No. Project files, including `<project>/.claude/` and `<project>/CLAUDE.md`, are shared by every instance that opens the project, on purpose. Only user-level config is per instance.

</details>

<details>
<summary><b>Can an instance use an API key instead of a subscription?</b></summary>

Yes. Each instance logs in independently, so one can use a Claude subscription and another the Anthropic Console, an API key or a long-lived token (`claude-<name> setup-token`).

</details>

<details>
<summary><b>Can I keep the config folders somewhere else?</b></summary>

Yes. Set `CLAUDE_INSTANCES_DIR` (default `~/.claude-instances`). To put the launchers somewhere other than `~/.local/bin`, set `CLAUDE_INSTANCE_BIN`, for both the installer and the command.

</details>

## Troubleshooting

<details>
<summary><b><code>claude-work</code>: command not found</b></summary>

1. **Open a new terminal.** Your current one may have started before the install.
2. Check that `~/.local/bin` is on your `PATH`. `claude-instances self status` tells you (`binDirOnPath` in `--json`). `create` also warns when it isn't.
3. Until then, `claude-instances run work` works from anywhere.

</details>

<details>
<summary><b>Plain <code>claude</code> opens with an instance's account</b></summary>

Something in your shell has set `CLAUDE_CONFIG_DIR`, for example an earlier `claude-instances env <name>` or a line in your shell profile. Run `claude-instances env main` (piped to `iex`, or in `eval`) to clear it, or open a new terminal. Launchers always set their own folder, so `claude-<name>` isn't affected. `/status` inside Claude Code shows the account in use.

</details>

<details>
<summary id="macos-both-instances-show-the-same-account"><b>macOS: both instances show the same account</b></summary>

On macOS, Claude Code stores logins in the Keychain instead of the config folder. After logging in to each instance, run `/status` in each to confirm they show different accounts. If one shows the wrong account, run `/login` in it again. The desktop app shows login state on macOS, but not plan usage.

</details>

<details>
<summary><b><code>rename</code> fails on Windows</b></summary>

The instance is probably still running, and Windows keeps its folder locked. Close every `claude-<old>` session and try again.

</details>

<details>
<summary><b><code>create --copy-config</code>: "source config folder not found"</b></summary>

There is no `~/.claude` yet, because the main Claude Code has never been started. Run `claude` once, or create the instance without `--copy-config`.

</details>

<details>
<summary><b>"… already exists and was not created by claude-instances"</b></summary>

A `claude-<name>` file exists in the launcher folder, but it doesn't carry the `claude-instance-managed` marker, so claude-instances won't touch it. Pick another name, or pass `--force` if you're sure you want to replace it.

</details>

<details>
<summary><b>I removed an instance by mistake</b></summary>

Unless you used `--purge`, the config folder (login included) is still there. `claude-instances ls -a` shows it as `(removed)`, and `claude-instances create <name>` brings it back.

</details>

<details>
<summary><b>The status line shows the instance name. Can I remove it?</b></summary>

Yes. Delete the `statusLine` and `companyAnnouncements` entries from `~/.claude-instances/<name>/settings.json`, or create instances with `--no-badge`. Your own status line is never overwritten: the badge is only added if no status line is set.

</details>

## Desktop app

<details>
<summary><b>The plan usage column says "usage unavailable"</b></summary>

The usage comes from the endpoint Claude Code's `/usage` reads, which is not a documented API. If it changes, or you're offline, the app shows "usage unavailable" and everything else keeps working. On macOS usage isn't available, because the login is in the Keychain.

</details>

<details>
<summary><b>An instance shows "access token expired"</b></summary>

The app never renews tokens itself, because doing so could log out a running session. Start the instance once and the status updates.

</details>

<details>
<summary><b>An instance is running but shows as idle</b></summary>

The app recognizes instances started through their launcher (`claude-<name>`) or `claude-instances run`. A plain `claude` started after `claude-instances env <name>` counts as idle for that instance.

</details>

<details>
<summary><b>The AppImage won't start on Ubuntu 24.04</b></summary>

AppArmor blocks Electron's sandbox for AppImages. Start it with `--no-sandbox`, or add an AppArmor profile for it. On minimal systems such as WSL, install `libnss3` and `libasound2`.

</details>

---

Still stuck? [Open an issue](https://github.com/ribeirohugo/claude-instances/issues) with the output of `claude-instances version` and `claude-instances self status`.
