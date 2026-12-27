# Claude Instances (desktop app)

> 📚 For the user guide with screenshots, see [docs/desktop-app.md](../docs/desktop-app.md). This README is for developers.

A desktop app to manage your Claude Code instances visually: a GUI for the
[`claude-instances`](../README.md) command line tool, in the style of Docker
Desktop.

Built with the same stack as Docker Desktop: **Electron + React + TypeScript +
Material UI (MUI)**. Runs on Windows, macOS and Linux (tested on Windows 11
and Ubuntu 24.04; macOS not tested yet).

## Features

- **Instances list**: status (running / idle), account, plan and organization,
  login state, plan usage (session and weekly limits), last use and size on
  disk, with search (`Ctrl+K`), sorting, a "running only" filter and bulk
  delete.
- **Login and usage**: whether each instance is really logged in (not logged
  in, expired, or rejected by the server), and its plan usage as Claude Code's
  `/usage` shows it, with reset times. **Recheck** on the instance page checks
  again now. Neither check sends a prompt, so neither uses tokens.
- **Start 5-hour session**: sends a tiny message when no session of the plan
  is running, on a click or automatically (off by default).
- **Create, clone, rename and delete** instances, with the same options as the
  CLI (copy your main `~/.claude` setup or another instance, name badge,
  `--purge`). Every dialog shows the equivalent command.
- **Open in terminal**: starts the instance in Windows Terminal (or a Command
  Prompt window), Terminal.app on macOS, or your terminal on Linux. "Open with
  options" picks the project folder, `-c` (continue) and extra `claude` args.
- **Your main Claude Code** (plain `claude`, `~/.claude`) is listed first as
  `main`, with its login, usage and running status. It can be opened, cloned
  and its files edited, but never renamed or deleted.
- **Instance page** with tabs: Overview, `settings.json`, `CLAUDE.md` and
  keybindings editors (with JSON validation), Shell (the `env` lines for
  PowerShell, cmd and bash) and Inspect (raw JSON).
- **Claude Code actions** (Actions tab, and Log in / Log out in the ⋮ menu and
  on the Overview): log in, log out, show login details, create a long-lived
  token, run `doctor`, list MCP servers and plugins, and show or reset the auto
  mode config, each run with the instance's own config. Log out and reset ask
  first.
- **Removed**: config folders kept by `rm`, with Restore and Prune.
- **Terminal panel** (Ctrl+backtick): shows every `claude-instances` command the
  app runs and its output, and lets you type any command (`ls -a`,
  `inspect work`, `run work -c`, ...).
- **Assistant** (`Ctrl+I`): answers about the app and the instances in a sidebar,
  through Claude Code without tools. It suggests changes as cards, checked
  against a fixed list, and makes none until the user clicks.
- In 18 languages, and light and dark theme (both follow the system by
  default).

## How it works

The app does not reimplement anything: every change goes through the
`claude-instances` CLI, so the app and your terminal always agree.

| What                | How                                                                     |
|---------------------|-------------------------------------------------------------------------|
| List                | `claude-instances ls -a --size --json` (main, instances and removed ones, in one run) |
| Create / clone      | `create <name> [--copy-config \| --from <x>] [--no-badge]`, `clone`      |
| Rename / delete     | `rename <old> <new>`, `rm <name>... [--purge --yes]`                      |
| Restore / prune     | `create <name>` (reuses the kept folder), `prune --yes`                  |
| Shell lines         | `env <name> --shell <powershell\|cmd\|sh>`                                |
| Open in terminal    | Runs the instance's launcher (`claude-<name>`, or `claude` for main) in a new terminal window |
| Running status      | Finds Claude Code processes started by an instance's launcher; any other counts as main |
| Open sessions       | `claude agents --json` with `CLAUDE_CONFIG_DIR` set to the instance (unset for main) |
| Login               | `claude auth status --json` with `CLAUDE_CONFIG_DIR` set to the instance (unset for main) |
| Plan usage          | `GET https://api.anthropic.com/api/oauth/usage` with the instance's login |
| Claude Code actions | `claude <args>` with `CLAUDE_CONFIG_DIR` set to the instance (unset for main); log in and long-lived token open in a terminal through the launcher |
| Config file editors | Reads and writes the files in `~/.claude-instances/<name>/` (or `~/.claude/`) directly |
| Assistant           | `claude -p` without tools, with the login of the instance the user picks (`src/shared/assistant.ts`); it knows the guides in `../docs`, built in |
| Install the command | `self status --json` and `self install` with the copy bundled with the app |

The app ships with its own copy of `claude-instances` (the Go program in
[`../core`](../core/README.md)), so it works before the command is installed.
At start it runs that copy's `self status --json` and picks:

1. the path set in Settings, if any;
2. the installed `claude-instances` (`~/.local/bin`, or on PATH), when it is
   the same version or newer;
3. otherwise its own copy, and it offers to **install** the command (when it
   is missing) or **update** it (when it is older, including the earlier
   shell / PowerShell scripts). An installed command that is up to date is
   left alone.

On Windows, the running-status check keeps one PowerShell process open (it
lists processes every 8 seconds while the window is visible).

**Login and usage.** The login check runs `claude auth status`, which answers
from the instance's own files (no network). It runs when the list loads or
refreshes (including when the window regains focus), every minute for running
instances, and right after an instance's session ends, since that is where
`/login` and `/logout` happen. An instance that was never started is reported
as not logged in without running anything, because running `claude` would
create its `.claude.json` and make it look used; if Claude Code updates
`.claude.json` during the check, the app puts back its modified time, which is
the instance's "last used".

**Actions.** The UI sends only an action's id; the arguments come from a fixed
list in `src/shared/actions.ts`, so the app cannot be made to run any other
`claude` command. Actions that print something open the terminal panel with
their output. Like the login check, they keep the instance's "last used" time.

Plan usage comes from the endpoint Claude Code's `/usage` reads, called with
the OAuth access token in the instance's `.credentials.json`. It is fetched for
logged-in instances when missing or older than 5 minutes, right after a
session ends, and on **Recheck**; at most once every 15 seconds per instance. A
`401` answer marks the login as rejected by the server, which the local check
cannot see (for example after signing out of all devices on claude.ai). Notes:

- The endpoint is not a documented API and may change; if it does, the app
  shows "usage unavailable" and everything else keeps working.
- The token is sent only to `api.anthropic.com` and is never logged. The app
  never renews tokens itself (Claude Code rotates them, and renewing from
  outside could log out a running session), so an instance not used for
  about 8 hours shows "access token expired" until it runs again.
- macOS keeps the login in the Keychain, so there the app shows the login
  state but not the usage.

**Running status** is detected from processes: on Linux and macOS from the
`CLAUDE_INSTANCE` variable the launchers set; on Windows from the process that
started `claude` (`claude-<name>.cmd`, the Git Bash launcher, or
`claude-instances run <name>`). An instance started some other way (for
example plain `claude` after `claude-instances env`) shows as idle.

**Languages.** The texts of the UI are in English in the code, inside `t()`
(see `src/renderer/src/i18n.ts`), and their translations in
`src/renderer/src/locales/`. A test fails when a language misses one. To add a
language, add it to `src/shared/languages.ts` and `i18n.ts`, with its file. In
Arabic the window is mirrored: commands, paths and code need `dir="ltr"` (as
`Mono` has).

## Development

Requires Node.js 22 or later.

```sh
cd desktop-client
npm install
npm run dev          # starts the app with hot reload
npm run typecheck
npm run build        # type-checks and builds to out/
npm start            # runs the built app
```

## Packaging

```sh
npm run dist         # installer for the current platform, in dist/
npm run dist:win     # Windows: NSIS installer + portable .exe
npm run dist:mac     # macOS: .dmg
npm run dist:linux   # Linux: AppImage
```

Build each platform's package on that platform (or in CI): Linux packages on
Linux, macOS ones on a Mac. Packaging needs Go 1.27: `npm run build:core`
builds `../core` for the target into `core-bin/`, which is bundled into the
package (`resources/core`). Set `CLAUDE_INSTANCES_VERSION` to stamp a release
version on it. Run `npm run build:core` once before `npm run dev` too.

The Windows uninstaller offers to delete the instances and the command, with a
page added in `build/installer.nsh`. To try it without touching your own
installation, build under another name, and set **both** `CLAUDE_INSTANCE_BIN`
and `CLAUDE_INSTANCES_DIR` to scratch folders in the shell you start it from.
Otherwise the uninstaller can delete your real instances:

```sh
npm run build && npm run build:core
npx electron-builder --win nsis -c.appId=test.installer -c.productName="Installer Test" -c.directories.output=dist/test
```

**Linux notes**

- "Open in terminal" uses the first of `x-terminal-emulator`, `gnome-terminal`,
  `konsole`, `xfce4-terminal`, `kitty`, `alacritty`, `wezterm` or `xterm` it finds.
- On Ubuntu 24.04 and later, AppArmor blocks Electron's sandbox for AppImages
  (a general Electron issue): start the AppImage with `--no-sandbox`, or add an
  AppArmor profile for it.
- On a minimal system (e.g. WSL), Electron needs `libnss3` and `libasound2`.

Builds are unsigned. The app icon is drawn in `build/icon.svg`; after changing
it, run `sh build/make-icons.sh` (needs ImageMagick 7) to regenerate
`build/icon.ico` (Windows) and `build/icon.png` (macOS and Linux).

## Project layout

```
src/
  main/          Electron main process
    cli.ts         finds, runs and installs the claude-instances command
    account.ts     login status and plan usage
    planSession.ts starts the 5-hour session of a Claude plan
    assistant.ts   runs the assistant of the sidebar
    assistantPrompt.ts     what it is told, with the guides in docs/
    assistantProposals.ts  checks what it suggests
    processes.ts   running-status detection
    activity.ts    which sessions are working or need the user
    runClaude.ts   runs claude for a check, and collects its output
    terminal.ts    opens an instance in a terminal window
    settings.ts    app preferences (stored in Electron's userData folder)
    projects.ts    the Projects page: the list, its tasks, and finding Git repositories
    schedules.ts   starts the scheduled prompts of the projects
    recentFolders.ts folders instances were opened in
    configFiles.ts reads and saves config files, without losing a change made elsewhere
    trust.ts       the folders Claude Code trusts: reads them, and takes them off the list
    library.ts     skills, agents and commands: lists, creates, deletes, and turns them off
    jsonEdit.ts    changes one key of settings.json and leaves the rest, for the name badge
    health.ts      reads `doctor --json` and `sync --json`
    monitor.ts     watches logins and usage in the background
    alerts.ts      decides when to notify
    tray.ts        the tray icon and its menu
    index.ts       window and IPC handlers
  preload/       the window.api bridge (context-isolated)
  shared/        types and name rules used by both sides
  renderer/      React + MUI user interface
    src/components/  pages, dialogs, terminal panel, assistant, status bar
```

For screenshots and debugging, `CLAUDE_INSTANCES_DESKTOP_VIEW` opens a given
page (e.g. `instance/work/settings&console`; `&assistant` opens the assistant) and
`CLAUDE_INSTANCES_DESKTOP_SCREENSHOT=<file.png>` saves a screenshot of the
window after it loads, then quits.

Not affiliated with Anthropic or Docker.
