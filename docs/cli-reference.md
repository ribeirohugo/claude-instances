# 📖 CLI reference

Everything `claude-instances` can do. Run `claude-instances <command> --help` for the same information in your terminal.

```
claude-instances create <name> [--copy-config | --from <name>] [--force] [--no-badge]
claude-instances clone <src> <new> [--force] [--no-badge]
claude-instances ls [-a] [-q] [-s] [--json]
claude-instances run <name> [claude args...]
claude-instances inspect <name> [--json]
claude-instances rename <old> <new>
claude-instances rm <name>... | --all [--purge] [--yes]
claude-instances prune [--yes]
claude-instances env <name> [--unset] [--shell sh|powershell|cmd]
claude-instances doctor [--json]
claude-instances completion bash|zsh|fish|powershell
claude-instances self status | install | uninstall
claude-instances help | version
```

**Commands:** [`create`](#create) · [`clone`](#clone) · [`ls`](#ls) · [`run`](#run) · [`inspect`](#inspect) · [`rename`](#rename) · [`rm`](#rm) · [`prune`](#prune) · [`env`](#env) · [`doctor`](#doctor) · [`completion`](#completion) · [`self`](#self) · [`version`](#version)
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

### `clone`

```sh
claude-instances clone <src> <new>
```

Creates `<new>` with the setup of `<src>`, exactly like `create <new> --from <src>`. `clone main <new>` is the same as `create <new> --copy-config`. Logins and history are never copied. Takes `--force` and `--no-badge`.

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

---

## claude-instances itself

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

It exits with `1` only when something stops instances from working (a **FAIL**). `--json` prints `{"ok": true, "checks": [{"status", "title", "detail", "fix"}]}`. Paste its output when you [open an issue](https://github.com/ribeirohugo/claude-instances/issues).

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
| `ls`, `inspect main`, `run main`, `env main`, `clone main <new>` | `rm main`, `rename main`, `create main` |

claude-instances never writes to `~/.claude`.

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

`ls --json`, `inspect --json`, `self status --json`, `self install --json` and `version --json` print stable JSON for scripts. The desktop app reads the same output.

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
  "sizeBytes": 31000460
}
```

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
