# 📖 CLI reference

Everything `claude-instances` can do. Run `claude-instances <command> --help` for the same information in your terminal.

```
claude-instances create <name> [--copy-config | --from <name>] [--force] [--no-badge] [--no-share]
claude-instances clone <src> <new> [--force] [--no-badge] [--no-share]
claude-instances ls [-a] [-q] [-s] [--json]
claude-instances run <name> [claude args...]
claude-instances inspect <name> [--json]
claude-instances rename <old> <new>
claude-instances rm <name>... | --all [--purge] [--yes]
claude-instances prune [--yes]
claude-instances share <name>... | --all
claude-instances unshare <name>... | --all
claude-instances sync <from> <to> [<item>... | --all] [--json]
claude-instances env <name> [--unset] [--shell sh|powershell|cmd]
claude-instances sessions [ls] [<name>] [-a] [-s <text>] [-p <folder> | --here] [-n <count>] [--json]
claude-instances sessions show <name> <id> [--tools] [--thinking] [--full] [--json]
claude-instances sessions resume <name> <id> [--fork] [-- claude args...]
claude-instances sessions rm <name> <id>... [--yes]
claude-instances hi <name>... | --all [--message <text>] [--force]
claude-instances doctor [--json]
claude-instances completion bash|zsh|fish|powershell
claude-instances self status | install | uninstall
claude-instances help | version
```

**Commands:** [`create`](#create) · [`clone`](#clone) · [`ls`](#ls) · [`run`](#run) · [`inspect`](#inspect) · [`rename`](#rename) · [`rm`](#rm) · [`prune`](#prune) · [`share`](#share--unshare) · [`sync`](#sync) · [`env`](#env) · [`sessions`](#sessions) · [`hi`](#hi) · [`doctor`](#doctor) · [`completion`](#completion) · [`self`](#self) · [`version`](#version)
**Also:** [Aliases](#aliases) · [Names](#names) · [The `main` instance](#the-main-instance) · [Environment variables](#environment-variables) · [JSON output](#json-output)

---

## Instances

### `create`

Creates the command `claude-<name>` and the config folder `~/.claude-instances/<name>`.

```sh
claude-instances create work
claude-instances create personal --copy-config
claude-instances create client-b --from client-a
```

| Flag | Description |
|---|---|
| `--copy-config` | Copy `CLAUDE.md`, `settings.json`, `keybindings.json`, `skills/`, `agents/` and `commands/` from your main `~/.claude` |
| `--from <name>` | Copy the same items from another instance instead (`main` means `~/.claude`) |
| `-f`, `--force` | Rewrite the launcher if it already exists |
| `--no-badge` | Don't show the instance name in Claude Code (see [name badge](#name-badge)) |
| `--no-share` | Don't load your main `~/.claude/CLAUDE.md` (see [`share`](#share--unshare)) |

If a config folder kept by an earlier `rm` exists for that name, `create` reuses it, which restores the instance.

#### Name badge

Unless you pass `--no-badge`, `create` adds two settings to the instance's `settings.json`. Each is added only if it isn't set already:

```json
{
  "statusLine": { "type": "command", "command": "echo claude-work" },
  "companyAnnouncements": ["Claude Code instance: work"]
}
```

`rename` and `clone` keep the name in these settings up to date.

#### Shared instructions

A new instance loads your main `~/.claude/CLAUDE.md`, unless you pass `--no-share`: `create` puts the line `@~/.claude/CLAUDE.md` in the instance's own `CLAUDE.md`. With `--copy-config`, that file is then loaded rather than copied, so its instructions don't appear twice. A config folder kept by an earlier `rm` is reused as it is. See [`share`](#share--unshare).

### `clone`

```sh
claude-instances clone <src> <new>
```

Creates `<new>` with the setup of `<src>`, exactly like `create <new> --from <src>`. `clone main <new>` is the same as `create <new> --copy-config`. Logins and history are never copied. Takes `--force`, `--no-badge` and `--no-share`.

### `ls`

Lists your instances, with your main `claude` as the first row.

```sh
claude-instances ls
```

```
NAME           COMMAND              ACCOUNT                        LAST USED         CONFIG
main           claude               me@example.com                 2026-12-11 09:35  ~/.claude
personal       claude-personal      me@example.org                 2026-12-10 21:14  ~/.claude-instances/personal
work           claude-work          me@acme.dev                    2026-12-11 14:52  ~/.claude-instances/work
```

| Flag | Description |
|---|---|
| `-a`, `--all` | Also list config folders left behind by `rm`, shown as `(removed)` |
| `-s`, `--size` | Add a `SIZE` column with each config folder's size |
| `-q`, `--quiet` | Names only, one per line, without `main`. Handy in scripts |
| `--json` | Print JSON (see [JSON output](#json-output)) |

```sh
# Example: run doctor in every instance
for i in $(claude-instances ls -q); do claude-instances run "$i" doctor; done
```

### `run`

```sh
claude-instances run <name> [claude args...]
```

Starts an instance. Everything after the name goes to `claude`, so `run work -c` continues the last conversation. `run main` runs plain `claude`. The exit code is Claude Code's.

`claude-work` does the same thing directly. `run` is useful in scripts and when the launcher folder isn't on your `PATH`.

### `inspect`

```sh
claude-instances inspect work
```

```
Name:       work
Command:    claude-work
Config:     ~/.claude-instances/work
Launcher:   ~/.local/bin/claude-work
Account:    me@acme.dev (Acme Inc.)
Last used:  2026-12-11 14:52
Size:       29.6 MB
```

`--json` prints the same as one [JSON object](#json-output).

### `rename`

```sh
claude-instances rename <old> <new>
```

Renames the command and moves the config folder. **Close the instance first.** On Windows, a running instance keeps its folder locked. `rename main` is refused.

### `rm`

```sh
claude-instances rm <name>...
claude-instances rm --all
```

Removes the commands of one or more instances. **The config folders are kept**, so you can bring an instance back with `create <name>`, or delete it for good later with `prune`.

| Flag | Description |
|---|---|
| `-a`, `--all` | Every instance instead of the named ones. With `--purge`, also the config folders kept by earlier `rm`s; it lists them all and asks once |
| `--purge` | Also delete the config folder (login, history, settings). Asks you to type the name |
| `-y`, `--yes` | Don't ask for confirmation |

`rm main` is refused.

### `prune`

```sh
claude-instances prune [--yes]
```

Deletes the config folders kept by earlier `rm`s. It asks first (`-y` skips the question), and it only deletes folders that carry the `.claude-instance` tag.

### `share` / `unshare`

```sh
claude-instances share work            # load ~/.claude/CLAUDE.md in claude-work
claude-instances share --all           # in every instance
claude-instances unshare work          # stop loading it
```

With `CLAUDE_CONFIG_DIR` set, Claude Code no longer reads your `~/.claude/CLAUDE.md`, so an instance does not get the instructions you gave your main Claude Code. `share` puts the line `@~/.claude/CLAUDE.md` at the top of the instance's own `CLAUDE.md`, creating the file if needed. Claude Code then loads your main file as well, so you edit it in one place and every instance that shares it follows. `unshare` takes the line out again, and deletes the file if nothing else is left in it. The rest of the instance's `CLAUDE.md` is never changed.

New instances share by default. `inspect` and `doctor` say which instances don't.

### `sync`

```sh
claude-instances sync main work                              # compare, change nothing
claude-instances sync main work settings.json skills/review  # copy these
claude-instances sync work home --all                        # copy everything that differs
```

Compares the setup of two instances, and copies parts of it from `<from>` to `<to>`. It works with the same files as [`--copy-config`](#create), and with each skill, agent or command on its own:

```
main -> work (what sync can copy: CLAUDE.md, settings.json, keybindings.json, skills, agents, commands; never logins or history)

  different  settings.json
  missing    skills/review
  extra      agents/triage.md

Copy with: claude-instances sync main work settings.json skills/review
       or: claude-instances sync main work --all
```

| State | Meaning |
|---|---|
| `different` | Both have it, and they differ |
| `missing` | Only `<from>` has it. Copying adds it to `<to>` |
| `extra` | Only `<to>` has it. `sync` leaves it alone |
| `same` | Nothing to copy |

Each item you copy **replaces** what `<to>` had; nothing is merged. `<to>` keeps its own name badge, and whether it loads your main `~/.claude/CLAUDE.md`. `<from>` can be `main`, `<to>` never can. Logins, history and sessions are never copied. If a folder of `<to>` is a link to a place outside its config folder, `sync` refuses to write there.

### `env`

Prints the shell line that makes plain `claude` use an instance in the **current shell only**:

```powershell
claude-instances env work | iex            # PowerShell
```

```sh
eval "$(claude-instances env work)"        # bash, zsh, Git Bash
```

```bat
for /f "delims=" %i in ('claude-instances env work --shell cmd') do %i
```

| Flag | Description |
|---|---|
| `--shell <sh\|powershell\|cmd>` | The shell to print for. Defaults to this system's shell (Git Bash counts as `sh`), or to `CLAUDE_INSTANCES_SHELL` |
| `-u`, `--unset` | Print the line that undoes it |

It sets `CLAUDE_CONFIG_DIR` and `CLAUDE_INSTANCE`. `env main` (or `--unset`) points `claude` back at `~/.claude`.

### `sessions`

Lists, reads, continues and deletes the conversations Claude Code kept for an instance. Claude Code stores each one as a transcript in the instance's config folder (`projects/<folder>/<session id>.jsonl`); this command reads them, and changes nothing unless you run `sessions rm`.

```sh
claude-instances sessions                      # every instance, newest first
claude-instances sessions work -s docker       # sessions of work that mention docker
claude-instances sessions show work 6f21       # read one: the id, or its first characters
claude-instances sessions resume work 6f21     # continue it in this terminal
claude-instances sessions rm work 6f21         # delete it
```

```
INSTANCE     ID        UPDATED               SIZE  FOLDER                                TITLE
work         6f2184d9  2026-12-15 15:17  350.0 KB  ~/code/api                            (open) Fix the flaky login test
main         d32b739d  2026-12-15 00:04   47.8 MB  ~/code/game                           Robot fight characters
```

The title is the name you gave with `/rename`, else the one Claude Code generated, else the first prompt. **(open)** means a running Claude Code has the session open.

| Command | What it does |
|---|---|
| `sessions [ls] [<name>]` | List sessions, newest first. Without a name: `main` and every instance |
| `sessions show <name> <id>` | Print the conversation: your prompts, Claude's replies, slash commands and notes |
| `sessions resume <name> <id>` | Start the instance **in the folder the session ran in** with `claude --resume <id>`, so it works from anywhere. Arguments after `--` go to `claude` |
| `sessions rm <name> <id>...` | Delete sessions for good. It asks first |

| Flag | Command | Description |
|---|---|---|
| `-a`, `--all` | `ls` | Also list the sessions of removed instances |
| `-s`, `--search <text>` | `ls` | Only sessions whose prompts or replies contain the text (case ignored). Reads every transcript in full, so it takes a few seconds on a large history |
| `-p`, `--project <folder>` | `ls` | Only sessions that ran in this folder or below it |
| `--here` | `ls` | The same, for the current folder |
| `-n`, `--limit <count>` | `ls` | Only the newest `count` |
| `-t`, `--tools` | `show` | Also show the tools Claude used and what they returned (cut to 2000 characters) |
| `--thinking` | `show` | Also show Claude's visible reasoning |
| `--full` | `show` | Do not cut tool inputs and results |
| `--fork` | `resume` | Continue in a new session (`--fork-session`) and leave this one as it is |
| `-y`, `--yes` | `rm` | Do not ask for confirmation |
| `--json` | `ls`, `show` | Print as JSON |

A session id can be shortened to its first characters (at least 4), as long as only one session of that instance starts with them. `rm` deletes the transcript, the folder next to it (subagent transcripts, large tool results) and what Claude Code keeps about the session elsewhere in the config folder (`file-history/<id>`, `session-env/<id>`, `todos/<id>-*.json`). It refuses sessions that a running Claude Code has open. Sessions of a removed instance can be listed, read and deleted, but not resumed until you restore it.

---

## claude-instances itself

### `hi`

```sh
claude-instances hi work              # start its 5-hour session, if none is running
claude-instances hi --all             # your main `claude` and every instance
```

```
main                 already running, resets at 20:20
work                 started
```

The 5 hours of a Claude plan's session start with your first message. `hi` sends a tiny one, with the Haiku model at low effort, so they start now. It loads no tools, instructions, plugins or MCP servers, and keeps no conversation. It uses a little of the plan, the weekly limit included. Use it with your system's scheduler to start the day's session at a fixed time.

It first asks Claude Code for the plan's usage (`/usage`), which sends no prompt and uses no tokens, and sends nothing when a session is running or when it can't tell. Instances that use an API key or a token instead of a Claude plan are skipped.

| Option | |
|---|---|
| `-a`, `--all` | Your main `claude` and every instance |
| `-m`, `--message <text>` | What to send instead of `hi`. It can't start with `/` |
| `-f`, `--force` | Send also when it can't tell whether a session is running. Never when one is |

The exit code is 1 when a message could not be sent or it couldn't tell, and for an instance you named that has no plan login. A session that was already running is not an error.

### `doctor`

Checks the setup and says how to fix what's wrong. It only reads, and never changes anything.

```
$ claude-instances doctor
  ok    Claude Code ('claude') is on PATH
  ok    /home/me/.local/bin is on PATH
  ok    2 instance(s), each launcher uses its own config folder
  WARN  personal and work are logged in to the same account (me@example.com)
        Fine if that's on purpose. Otherwise, start one of them and run /login with the other account.
        -> claude-instances run work, then /login
  ok    Plain 'claude' in this shell uses your main ~/.claude

No problems, 1 warning(s).
```

| Check | Result when it's off |
|---|---|
| `claude` is on `PATH` | **FAIL**: no instance can start |
| The launcher folder is on `PATH` | WARN: `claude-<name>` won't be found |
| Each launcher uses its instance's config folder | WARN: e.g. after `CLAUDE_INSTANCES_DIR` changed. Fix with `create <name> --force` |
| Each instance's config folder exists | WARN: it would start with a fresh login |
| No two instances (or `main`) share an account | WARN: usually a login mistake |
| This shell's `CLAUDE_CONFIG_DIR` | INFO: plain `claude` uses an instance here (after `env`) |
| Config folders kept by `rm` | INFO: restore with `create`, or delete with `prune` |

It exits with `1` only when something stops instances from working (a **FAIL**). `--json` prints `{"ok": true, "checks": [{"status", "id", "title", "detail", "fix", "fixArgs"}]}`: `id` names the kind of check and stays the same between versions, and `fixArgs`, when there is one, holds the arguments of the `claude-instances` command that fixes it. Paste its output when you [open an issue](https://github.com/ribeirohugo/claude-instances/issues).

### `completion`

Prints a script that completes commands, flags and **instance names** with <kbd>Tab</kbd>. Names are looked up when you press <kbd>Tab</kbd>, so new and renamed instances complete straight away.

```sh
echo 'eval "$(claude-instances completion bash)"' >> ~/.bashrc     # bash
echo 'eval "$(claude-instances completion zsh)"' >> ~/.zshrc       # zsh
claude-instances completion fish > ~/.config/fish/completions/claude-instances.fish   # fish
```

```powershell
Add-Content $PROFILE 'claude-instances completion powershell | Out-String | Invoke-Expression'
```

Open a new terminal afterwards. `run <name> <Tab>` then falls back to file completion, for the arguments that go to `claude`.

### `self`

| Command | Description |
|---|---|
| `self status [--json]` | Show the installed `claude-instances`: where it is, its version, and whether it is older than this binary |
| `self install [--force] [--json]` | Install or update this binary as `claude-instances` in `~/.local/bin`. Refuses to downgrade unless you pass `--force` |
| `self uninstall` | Remove the command. Instances and their launchers keep working |

`self install` never touches your instances. It also removes the wrappers left by the earlier PowerShell installer, so they can't hide the new binary.

### `version`

```sh
claude-instances version          # claude-instances 0.1.0
claude-instances version --json   # {"arch": "amd64", "os": "windows", "version": "0.1.0"}
```

---

## Aliases

| Alias | Command |
|---|---|
| `add`, `new` | `create` |
| `list`, `ps` | `ls` |
| `remove` | `rm` |
| `start` | `run` |
| `mv` | `rename` |
| `session`, `history` | `sessions` |
| `cat`, `read` | `sessions show` |
| `continue`, `open` | `sessions resume` |
| `remove`, `delete` | `sessions rm` |
| `cp` | `clone` |

The old command name `claude-instance` (singular) still works too.

## Names

- Lowercase letters, digits and dashes, starting with a letter or digit: `work`, `personal`, `client-a`.
- `main` is reserved for your original Claude Code. `instance`, `instances` and `code` are reserved too, because `claude-instance`, `claude-instances` and `claude-code` would clash with existing commands.
- Anything else (uppercase, spaces, dots, slashes) is refused, so a name can never escape its folder.

## The `main` instance

Your original Claude Code, plain `claude` with its config in `~/.claude`, appears as `main`:

| Works | Refused |
|---|---|
| `ls`, `inspect main`, `run main`, `env main`, `clone main <new>`, `sessions main`, `sync main <name>` | `rm main`, `rename main`, `create main`, `sync <name> main` |

claude-instances never writes to `~/.claude`, with one exception you have to ask for: `sessions rm main <id>` deletes those sessions.

## Environment variables

| Variable | Default | Used for |
|---|---|---|
| `CLAUDE_INSTANCES_DIR` | `~/.claude-instances` | Where instance config folders live |
| `CLAUDE_INSTANCE_BIN` | `~/.local/bin` | Where launchers and `claude-instances` are installed. Set it for the installer too |
| `CLAUDE_INSTANCES_SHELL` | this system's shell | Default `--shell` for `env` |
| `CLAUDE_INSTANCES_VERSION` | `latest` | The release the install scripts download |

Set **by launchers**, for Claude Code and your own scripts:

| Variable | Value |
|---|---|
| `CLAUDE_CONFIG_DIR` | The instance's config folder |
| `CLAUDE_INSTANCE` | The instance name, e.g. `work` |

## JSON output

`ls --json`, `inspect --json`, `sessions --json`, `sessions show --json`, `sync --json`, `doctor --json`, `self status --json`, `self install --json` and `version --json` print stable JSON for scripts. The desktop app reads the same output.

<details>
<summary><b><code>inspect work --json</code></b></summary>

```json
{
  "name": "work",
  "command": "claude-work",
  "main": false,
  "config": "/home/me/.claude-instances/work",
  "launchers": ["/home/me/.local/bin/claude-work"],
  "account": "me@acme.dev",
  "org": "Acme Inc.",
  "lastUsed": "2026-12-11T14:52:00.000Z",
  "sizeBytes": 31000460,
  "shares": true
}
```

`shares` says whether the instance loads your main `~/.claude/CLAUDE.md`; it is left out for `main`.

`ls --json` prints an array of the same objects, without `sizeBytes` unless you pass `-s`. A removed instance (`ls -a`) has `"command": null` and no launchers. `lastUsed` is RFC 3339, or `null` if the instance was never started.

</details>

<details>
<summary><b><code>self status --json</code></b></summary>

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

`installed` is `null` when the command isn't installed. `outdated` is `true` when the installed one is older, or is one of the earlier scripts.

</details>
