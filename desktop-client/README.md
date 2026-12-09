# Claude Instances (desktop app)

A desktop app to manage your Claude Code instances visually: a GUI for the
[`claude-instances`](../README.md) command line tool, in the style of Docker
Desktop.

Built with the same stack as Docker Desktop: **Electron + React + TypeScript +
Material UI (MUI)**. Runs on Windows, macOS and Linux (tested on Windows 11
and Ubuntu 24.04; macOS not tested yet).

## Features

- **Instances list**: status (running / idle), account and organization,
  last use and size on disk, with search (`Ctrl+K`), sorting, a "running only"
  filter and bulk delete.
- **Create, clone, rename and delete** instances, with the same options as the
  CLI (copy your main `~/.claude` setup or another instance, name badge,
  `--purge`). Every dialog shows the equivalent command.
- **Open in terminal**: starts the instance in Windows Terminal (or a Command
  Prompt window), Terminal.app on macOS, or your terminal on Linux. "Open with
  options" picks the project folder, `-c` (continue) and extra `claude` args.
- **Instance page** with tabs: Overview, `settings.json`, `CLAUDE.md` and
  keybindings editors (with JSON validation), Shell (the `env` lines for
  PowerShell, cmd and bash) and Inspect (raw JSON).
- **Removed**: config folders kept by `rm`, with Restore and Prune.
- **Terminal panel** (Ctrl+backtick): shows every `claude-instances` command the
  app runs and its output, and lets you type any command (`ls -a`,
  `inspect work`, `run work -c`, ...).
- Light and dark theme (follows the system by default).

## How it works

The app does not reimplement anything: every change goes through the
`claude-instances` CLI, so the app and your terminal always agree.

| What                | How                                                                     |
|---------------------|-------------------------------------------------------------------------|
| List                | `claude-instances ls -a -q`, then `inspect <name> --json` for each        |
| Create / clone      | `create <name> [--copy-config \| --from <x>] [--no-badge]`, `clone`      |
| Rename / delete     | `rename <old> <new>`, `rm <name>... [--purge --yes]`                      |
| Restore / prune     | `create <name>` (reuses the kept folder), `prune --yes`                  |
| Shell lines         | `env <name> --shell <powershell\|cmd\|sh>`                                |
| Open in terminal    | Runs the instance's launcher (`claude-<name>`) in a new terminal window |
| Running status      | Finds Claude Code processes started by an instance's launcher           |
| Config file editors | Reads and writes the files in `~/.claude-instances/<name>/` directly     |

The app finds the CLI in this order: the path set in Settings, the installed
CLI (`~\.local\share\claude-instances\claude-instances.ps1` on Windows,
`claude-instances` on PATH or in `~/.local/bin` elsewhere), then the copy
bundled with the app. So the app works even before the CLI is installed.

On Windows, starting PowerShell takes a second or two, so the app lists all
instances in a single PowerShell process and keeps one PowerShell process open
for the running-status check (every 8 seconds while the window is visible).

**Running status** is detected from processes: on Linux and macOS from the
`CLAUDE_INSTANCE` variable the launchers set; on Windows from the process that
started `claude` (`claude-<name>.cmd`, the Git Bash launcher, or
`claude-instances run <name>`). An instance started some other way (for
example plain `claude` after `claude-instances env`) shows as idle.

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
Linux, macOS ones on a Mac.

**Linux notes**

- "Open in terminal" uses the first of `x-terminal-emulator`, `gnome-terminal`,
  `konsole`, `xfce4-terminal`, `kitty`, `alacritty`, `wezterm` or `xterm` it finds.
- On Ubuntu 24.04 and later, AppArmor blocks Electron's sandbox for AppImages
  (a general Electron issue): start the AppImage with `--no-sandbox`, or add an
  AppArmor profile for it.
- On a minimal system (e.g. WSL), Electron needs `libnss3` and `libasound2`.

The CLI scripts from `../src` are bundled into the package (`resources/cli`).
Builds are unsigned; add an app icon at `build/icon.png` (512x512) to replace
the default Electron icon.

## Project layout

```
src/
  main/          Electron main process
    cli.ts         finds and runs the claude-instances CLI
    processes.ts   running-status detection
    terminal.ts    opens an instance in a terminal window
    settings.ts    app preferences (stored in Electron's userData folder)
    index.ts       window and IPC handlers
  preload/       the window.api bridge (context-isolated)
  shared/        types and name rules used by both sides
  renderer/      React + MUI user interface
    src/components/  pages, dialogs, terminal panel, status bar
```

For screenshots and debugging, `CLAUDE_INSTANCES_DESKTOP_VIEW` opens a given
page (e.g. `instance/work/settings&console`) and
`CLAUDE_INSTANCES_DESKTOP_SCREENSHOT=<file.png>` saves a screenshot of the
window after it loads, then quits.

Not affiliated with Anthropic or Docker.
