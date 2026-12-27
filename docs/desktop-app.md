# 🖥️ Desktop app

**Claude Instances** is a desktop app for managing your Claude Code instances visually. It is a GUI for the `claude-instances` command: every change goes through the CLI, so the app and your terminal always agree.

Built with **Electron · React · TypeScript · Material UI**. Runs on Windows, macOS and Linux (tested on Windows 11 and Ubuntu 24.04).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/screenshots/instances-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="assets/screenshots/instances-light.png">
  <img alt="The instances list" src="assets/screenshots/instances-light.png">
</picture>

**Contents:** [Get the app](#get-the-app) · [Instances list](#instances-list) · [Instance page](#instance-page) · [Compare and copy](#compare-and-copy) · [Skills and agents](#skills-and-agents) · [Trusted folders](#trusted-folders) · [Projects](#projects) · [Health](#health) · [Claude Code actions](#claude-code-actions) · [Terminal panel](#terminal-panel) · [Assistant](#assistant) · [Login and plan usage](#login-and-plan-usage) · [Starting the 5-hour session](#starting-the-5-hour-session) · [Running status](#running-status) · [Tray and notifications](#tray-and-notifications) · [Privacy](#privacy) · [Language](#language) · [Platform notes](#platform-notes)

---

## Get the app

**Download** it from [Releases](https://github.com/ribeirohugo/claude-instances/releases):

| Platform | File |
|---|---|
| Windows | `Claude Instances Setup <version>.exe` (installer) or `Claude Instances <version>.exe` (portable) |
| Linux | `Claude Instances-<version>.AppImage` |
| macOS | Not yet: build from source (below) |

The builds aren't code-signed yet, so Windows SmartScreen asks you to confirm the first time (**More info → Run anyway**). Each file has a signed build provenance attestation, so you can check it was built by this repository's release workflow:

```sh
gh attestation verify "Claude Instances Setup <version>.exe" --repo ribeirohugo/claude-instances
```

### Build from source

You need Node.js 22 or later, and Go 1.27 for the bundled CLI:

```sh
cd desktop-client
npm install
npm run build:core   # builds ../core into core-bin/
npm run dist         # installer for this platform, in dist/
```

| Platform | Command | Output |
|---|---|---|
| Windows | `npm run dist:win` | NSIS installer + portable `.exe` |
| macOS | `npm run dist:mac` | `.dmg` |
| Linux | `npm run dist:linux` | AppImage |

Build each platform's package on that platform. Builds are unsigned.

### The bundled CLI

The app ships with its own copy of `claude-instances`, so it works before you install the command. At start it picks the CLI to use:

1. the path set in **Settings**, if there is one;
2. the installed `claude-instances`, if it is the same version or newer;
3. otherwise its own copy, and it offers to **install** the command (if it's missing) or **update** it (if it's older, including the earlier shell/PowerShell scripts). An up-to-date installed command is left alone.

### Uninstall

**Windows installer:** uninstall the app from Windows Settings. By default it removes only the app. Tick what else you want gone:

- **Delete my instances:** every instance, with its command, login, settings and history, and the config folders of instances you removed earlier. It names them and asks again first, because this can't be undone.
- **Remove the claude-instances command:** instances you keep go on working without it.

Your main `claude` is never touched. Updating the app never removes anything. Silent uninstalls (`/S`) keep both too; add `/removeinstances` or `/removecli` to remove them without being asked.

If the app was installed for all users, only the instances and command of the user who runs the uninstaller are removed.

**Portable version, macOS and Linux:** there is no uninstaller. Run what you need, then delete the app:

```sh
claude-instances rm --all --purge    # optional: every instance, with its login and history
claude-instances self uninstall      # optional: the command
```

## Instances list

The home page shows every instance, with your main `claude` first:

- **Status:** running or idle, with the number of Claude Code processes, or **Working** and **Needs you**: see [Running status](#running-status).
- **Account:** email, plan and organization.
- **Login state:** logged in, not logged in, expired, or rejected by the server.
- **Plan usage:** the session and weekly limits `/usage` shows, with reset times.
- **Last used** and **size on disk**.

Search with <kbd>Ctrl</kbd>+<kbd>K</kbd>, sort by any column, show only running instances, or select several rows to delete them together. The **Removed** page lists config folders kept by `rm`, with **Restore** and **Prune**.

<p align="center">
  <img src="assets/screenshots/create-dark.png" alt="Create instance dialog" width="80%">
</p>

The **Create** dialog has the same options as the CLI: an empty config, a copy of your main `~/.claude` setup, or a copy of another instance, plus the name badge. Like every dialog, it shows the **equivalent command**, so the app also teaches you the CLI.

## Instance page

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/screenshots/instance-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="assets/screenshots/instance-light.png">
  <img alt="Instance page" src="assets/screenshots/instance-light.png">
</picture>

| Tab | What's in it |
|---|---|
| **Overview** | Command, config folder, launchers, account, login, plan, organization, last use, size, [open sessions](#running-status), plan usage, and ready-to-copy commands to run it |
| **Actions** | [Claude Code actions](#claude-code-actions) run with this instance's config |
| **Sessions** | This instance's conversations, as on the [Sessions page](#sessions) |
| **Compare** | What differs from another instance, and [copying it](#compare-and-copy) |
| **Trusted folders** | The folders Claude Code starts in without asking, and [making it ask again](#trusted-folders) |
| **Skills & agents** | The instance's skills, agents and commands, and [what they add to every session](#skills-and-agents) |
| **settings.json** | Editor with JSON validation |
| **CLAUDE.md** | The instance's global memory |
| **Keybindings** | `keybindings.json` editor |
| **Shell** | The `env` lines for PowerShell, cmd and bash |
| **Inspect** | The raw `inspect --json` output |

**Open in terminal** starts the instance in Windows Terminal (or a Command Prompt window), Terminal.app on macOS, or your terminal on Linux. **Open with options…** lets you pick the project folder, with the ones you used recently, `-c` (continue) and extra `claude` arguments. Each instance can have a start folder of its own: see [Folder rules and start folders](#folder-rules-and-start-folders). To pick the project first and then the instance, use the [Projects](#projects) page.

**Open with options…** also has these, for that session only. What you leave **As configured** comes from the instance's settings:

| Option | Argument |
|---|---|
| **Model** | `--model` |
| **Effort** | `--effort`. The levels depend on the model |
| **Permissions** | `--permission-mode` |
| **Never ask for permission** | `--dangerously-skip-permissions`, the same as **Bypass permissions** in the list above. It runs commands and changes files without asking: keep it for isolated environments |
| **Work in a new Git worktree** | `--worktree`, with a name if you give one. The folder must be in a Git repository. Not together with continuing a conversation |
| **Let it use Chrome** | `--chrome` |
| **Allow Remote Control** | `--remote-control`, to go on from claude.ai or the Claude app. Needs a Claude subscription login |

They need a recent Claude Code: an older one says it doesn't know the option.

Your main Claude Code can be opened, cloned and have its files edited, but it is never renamed or deleted. The app writes to its files only when you save one in the editor for `main`, change its skills and agents, or stop trusting a folder.

**The editors don't overwrite a change made elsewhere.** If the file changed on disk after you opened it, for example because Claude Code saved a setting, **Save** asks whether to use the file on disk or keep yours. When you come back to the window, a changed file is loaded again, or a message says it changed if you have unsaved edits. **Open in editor** asks what to do with unsaved edits first. Unsaved edits are still there when you come back from another tab or page, but quitting the app drops them.

## Sessions

The **Sessions** page lists the conversations Claude Code kept for every instance, newest first: title, last prompt, the folder it ran in, last activity and size. Sessions open in a running Claude Code are marked **Open**, **Working** or **Needs you**.

- **Filter** by instance, or with <kbd>Ctrl</kbd>+<kbd>K</kbd> by title, prompt or folder.
- **Search inside conversations:** type in the search field and press <kbd>Enter</kbd>. It reads every transcript, so it takes a few seconds on a large history, and shows how often each session matched with the text around the first match.
- **Read** a session by clicking it. Your prompts, Claude's replies and slash commands are shown; switch on **Tools** and **Thinking** to see tool calls, their output and Claude's visible reasoning.
- **Continue** opens a terminal in the folder the session ran in, running the instance with `--resume <id>`. **Fork** continues in a new session and leaves this one as it is.
- **Delete** removes a session for good, after asking. Open sessions cannot be deleted.

It runs `claude-instances sessions`, so the same works in a terminal: see the [CLI reference](cli-reference.md#sessions).

## Compare and copy

The **Compare** tab lists the setup files of two instances, or of an instance and `main`, and each skill, agent and command on its own: **different**, **only in** one of them, or the **same**. Pick the direction, tick what you want, and **Copy**. It shows the list and the equivalent command first.

Each item replaces what the target had. The target keeps its login, history, name badge and whether it loads your `~/.claude/CLAUDE.md`. Items only the target has stay, and nothing is ever copied into `main`. It runs [`claude-instances sync`](cli-reference.md#sync).

## Skills and agents

**Skills & agents** in the sidebar lists the skills, agents and commands of `main` and of every instance. Filter by instance, or with <kbd>Ctrl</kbd>+<kbd>K</kbd> by name, description or instance. A new one goes to the instance you pick. The token total shows when you filter by one instance, since each has a context of its own.

The tab with the same name on the page of an instance shows only its own: what is in the `skills`, `agents` and `commands` folders of its config folder. In both, click one to edit its text, in the same editor as the config files. **New skill**, **New agent** and **New command** ask for a name and a description, and then open the editor for the rest.

**What they add to every session.** Claude Code puts the name and description of each in the context of every session, and loads the rest only when it is used. The app shows about how many tokens that is, for each one and in total for an instance. It is an estimate from the length of the text, and it does not count plugins, the skills of a project, or those built into Claude Code. With many skills the real number can be lower, because Claude Code shortens the list when it gets too long.

To make it smaller, shorten a description or change its state:

| State | In the context | You can type `/name` |
|---|---|---|
| **On** | Name and description | Yes |
| **Name only** | Name | Yes |
| **Only when you type it** | Nothing | Yes |
| **Off** | Nothing | No |

An agent is only **On** or **Off**. The state is kept in the instance's `settings.json`: `skillOverrides` for skills and commands, and an `Agent(name)` rule in `permissions.deny` for agents. The settings of a project can change it there. A skill marked **Only when you type it** next to its name has `disable-model-invocation: true` in its own file.

**Delete** moves a skill with its whole folder, or the file of an agent or command, to the trash of your computer. When one is a link to another place, only the link is deleted. When a whole folder is a link, for example `skills` shared with `main`, nothing in it can be created, saved or deleted from here, since that would change the other place too. You can still turn its skills off for this instance.

To copy skills and agents to another instance, use [Compare](#compare-and-copy).

## Trusted folders

The first time Claude Code starts in a folder, it asks whether you trust it, and remembers your answer for that instance. The **Trusted folders** tab lists the folders you said yes to. The settings of a project in them can run commands on your computer, so it is worth a look now and then. The labels help:

| Label | Meaning |
|---|---|
| **Private data** | It can hold logins, cookies or keys, such as a browser profile or `~/.ssh` |
| **Broad** | It holds several projects, or your whole home folder. On macOS only the home folder and those above it are marked |
| **Not found** | It was deleted or moved, or its disk is not connected |

Tick folders and choose **Stop trusting…**. Claude Code asks again the next time that instance starts there. The folders, their files and your sessions stay.

- **Close the instance first.** While it runs it writes the same file, so the app refuses until it is closed.
- **A folder above can still cover it.** Claude Code also trusts what is inside a trusted folder. The app tells you when that keeps one trusted.
- **The app never adds a folder**, nor copies the list to another instance: Claude Code asks for itself.

The list is under `projects` in the instance's `.claude.json` (`~/.claude.json` for `main`). Only the trust of those folders changes in it. The list is not sent anywhere, and the [assistant](#assistant) doesn't see it.

## Projects

The **Projects** page lists your project folders, with their Git branch, where `origin` is, what the open sessions in them are doing, and your tasks for each.

**Adding them:**

- **Scan…** looks for Git repositories in the folders your instances [trust](#trusted-folders): the folder itself, the repository it is in, or those up to three folders inside it. Tick the ones you want. **Scan another folder…** looks in a folder you pick. It only reads, and skips `node_modules`, hidden folders, links and folders that can hold logins. A Git worktree counts as its repository.
- **Add folder…** adds any folder, a Git repository or not.

**Opening one:** **Open in terminal** asks for the instance, the model, the effort, the other options of **Open with options…** and the task, then opens a new terminal in that folder. The app remembers the instance, model and effort for the next time, but not the permissions. The [folder rules](#folder-rules-and-start-folders) apply here as well.

**Tasks:** click a project to see its tasks and write new ones. <kbd>Enter</kbd> adds a task, <kbd>Shift</kbd>+<kbd>Enter</kbd> starts a new line. The ▶ button opens an instance with the task as its first message, so Claude starts working on it and uses its plan. The task then says when it was started and with which instance. Tick it when it is done: the app doesn't know when Claude finishes one.

On Windows, a task reaches Claude Code on one line and with single quotes instead of double ones, because the command line there cannot pass them. The command in the dialog shows the exact text.

### Scheduled prompts

A project can start an instance on its own, once, with a prompt you write. Click the project and then **Schedule a prompt…**, or the clock button of a task. Pick the instance and its options as when you open a project, and when it starts:

| When | It starts |
|---|---|
| **At a set time** | At the date and time you pick, up to a year ahead |
| **When the next 5-hour session starts** | A minute after the current session resets, or right away when none is running |
| **When the next week of the plan starts** | A minute after the weekly limit for all models resets, or right away when no week is running |

The last two need **Check plan usage**, so they aren't available on macOS. The app reads the reset time once, when you schedule the prompt, and shows it in the list. It doesn't notice if the plan's limits reset earlier than that.

At its time, the app opens a terminal with the prompt as the first message, and [notifies you](#tray-and-notifications). Good to know:

- **The app must be running**, [in the tray](#tray-and-notifications) is enough, and the computer awake and online. The app doesn't wake it up.
- **If it couldn't start in time**, a prompt for a set time still starts up to an hour late. After that it is marked as missed, and you can start it yourself. One for the next session or week starts as soon as it can, however late.
- **Claude may wait for you.** It asks for permissions as always, and whether you trust the folder if it never ran there. Pick a permission mode that fits what it has to do alone.
- To change a prompt, delete it and schedule it again. Editing the task it came from doesn't change it.

Removing a project from the list deletes its tasks and scheduled prompts, never its folder. The list stays on this computer, and the [assistant](#assistant) doesn't see it.

### Folder rules and start folders

**Settings** has three cards that remember which instance goes with which folder:

- **Folder rules** link a folder, or a pattern such as `~/work/*`, to an instance. A folder covers its subfolders, `*` is any one folder name and `**` any number of them. When several rules match, the most precise one counts. If you open an instance in a folder linked to *another* instance, the app asks which one you meant.
- **Start folder of each instance:** where **Open in terminal** starts it. Without one, it uses the folder of **Settings → Opening instances**. You can also set it on the instance's page.
- **Recent folders** are offered in **Open with options…**. They stay on this computer, and you can clear them.

Renaming an instance keeps its folder and rules. The rules apply to what you open from the app, not to commands you type in a terminal.

## Health

The **Health** page shows what [`claude-instances doctor`](cli-reference.md#doctor) finds: a missing `claude`, `PATH` problems, old launchers, two instances on one account, and instances that don't load your `CLAUDE.md`. The sidebar shows how many need attention. It checks when the list loads, and on **Check again**.

Where the app can fix something, there is a button: rewriting a launcher, loading your `CLAUDE.md`, or opening an instance to log in with another account. It shows the command and asks before changing anything.

## Claude Code actions

<p align="center">
  <img src="assets/screenshots/actions-dark.png" alt="Actions tab" width="80%">
</p>

Common Claude Code commands, each run with the instance's own config:

| Group | Actions |
|---|---|
| Account | Log in · Log out · Show login details · Create a long-lived token |
| Health | Run `doctor` |
| Configuration | List MCP servers · List plugins · Show auto mode config · Reset auto mode |

Log out and reset ask first. Log in and long-lived token open a terminal window, because they need you. The others show their output in the terminal panel.

The UI sends only an action's id. The arguments come from a fixed list in `src/shared/actions.ts`, so the app cannot be made to run any other `claude` command.

## Terminal panel

Press <kbd>Ctrl</kbd>+<kbd>`</kbd> to open it. It shows every `claude-instances` command the app runs, with its output, and you can type your own: `ls -a`, `inspect work`, `run work -c`…

## Assistant

**AI**, at the top right, opens an assistant in a sidebar (<kbd>Ctrl</kbd>+<kbd>I</kbd>). Ask it about the app, its settings and your instances: how to set up a second account, what a setting does, or why a command isn't found. It knows these guides and the current state of the app, and answers in your language.

It needs an instance, or your main `claude`, that is logged in. Pick which one answers under the message field: each question uses a little of its plan, with the Haiku model. Nothing is sent until you ask.

**It suggests, you decide.** A change comes as a card that says what it does, with a button. Nothing happens until you click it, and anything the app normally confirms, such as deleting or logging out, still asks. It can suggest changing the app's settings, opening a page, creating, renaming, opening or removing instances, sharing your `CLAUDE.md`, and running [Claude Code actions](#claude-code-actions).

**What keeps it to its job:**

- It runs Claude Code with **no tools**: it cannot read files, run commands or go online. If Claude Code starts with any tool or MCP server on, the app stops it.
- It loads none of the instance's instructions, hooks, plugins, skills or MCP servers.
- It is told to help with Claude Instances and the setup of Claude Code only, and to turn down anything else. Like any AI it can get things wrong, so this is guidance, not a guarantee. The limits on what it can *do* don't depend on it.
- The app checks every suggestion against a fixed list, and drops the rest. It can't suggest a custom path of `claude-instances`, because that is a program the app runs, nor set start folders and folder rules, nor edit config files.

**What is sent to Anthropic:** your messages, the app's settings and versions, and the name, login state, plan, last use, size and plan usage of each instance. Not your emails, organizations, logins, folder rules, projects, tasks, config files or sessions. The app doesn't save the conversation: **New conversation**, or closing the app, forgets it. Closing the sidebar keeps it.

## Login and plan usage

| Check | How | Network |
|---|---|---|
| Login | `claude auth status --json` with the instance's `CLAUDE_CONFIG_DIR` | None, it reads local files |
| Open sessions | `claude agents --json` with the instance's `CLAUDE_CONFIG_DIR` | None |
| Plan usage | The endpoint Claude Code's `/usage` reads, with the instance's OAuth token | `api.anthropic.com` only. Can be turned off |

No check sends a prompt, so **none uses tokens**. Only [starting a session](#starting-the-5-hour-session), [scheduled prompts](#scheduled-prompts) and the [assistant](#assistant) do. To keep the app offline unless you use those, turn off **Settings → Privacy → Check plan usage**. The app then never reads a token, and shows a dash instead of usage.

- **When the login is checked:** when the list loads or refreshes (including when the window regains focus), every minute for running instances, and right after a session ends, since that is where `/login` and `/logout` happen.
- **When usage is fetched:** for logged-in instances when it is missing or older than 5 minutes ([notifications or the tray](#tray-and-notifications) keep it fresh), after a session ends, and on **Recheck**. At most once every 15 seconds per instance.
- **When a weekly limit will run out early:** the page of the instance, and the hint of its usage in the list, say so as the Claude app does: *"Heads up. At this pace you’ll run out Monday night, before Thursday’s reset."* It assumes you go on as you have since the week of the limit began, and shows once 12 hours of it have passed and 10% is used.
- **"Rejected by the server":** a `401` from the usage endpoint means the login was revoked (for example after signing out of all devices on claude.ai), which the local check can't see.
- **"Access token expired":** the app never renews tokens itself. Claude Code rotates them, and renewing from outside could log out a running session. An instance unused for about 8 hours shows this until it runs again.
- An instance that was never started is reported as not logged in **without running anything**, because running `claude` would create its state file and make it look used. The checks also preserve the instance's "last used" time.

> [!NOTE]
> The usage endpoint is not a documented API and may change. If it does, the app shows "usage unavailable" and everything else keeps working.

## Starting the 5-hour session

The 5 hours of a Claude plan start with your first message. **Start 5-hour session**, under **Plan usage** on an instance's page, sends a tiny one so they start now. While a session is running the button is disabled, and says when it resets.

- **What it sends:** `hi`, or your own text from **Settings → Claude session**, with the Haiku model at low effort. No tools, instructions, plugins or MCP servers are loaded, and no conversation is added to your history. It uses a little of the plan, the weekly limit included. The command is shown in the terminal panel.
- **Only when needed:** the app reads the usage again first, and sends nothing when a session is running. If the access token expired, it runs `claude -p /usage` so that Claude Code can renew it; that sends no prompt. If it still can't tell, it asks you.
- **Only with the subscription login:** with an API key or a token variable set, it sends nothing.
- **Automatic:** off by default. **Settings → Claude session → Start sessions automatically** sends the message for every instance with a subscription login, and your main `claude`, about a minute after its session is over, or when you open the app. Offline, or after the computer wakes up, it waits for the network. It works while the app runs, [in the tray](#tray-and-notifications) too, and sends nothing when it can't tell whether a session is running. It needs **Check plan usage**, so it isn't available on macOS.

The same from a terminal, or from a scheduler with the app closed: [`claude-instances hi`](cli-reference.md#hi).

## Running status

| OS | How it's detected |
|---|---|
| Linux, macOS | The `CLAUDE_INSTANCE` variable launchers set, read from each process's environment |
| Windows | The process that started `claude`: `claude-<name>.cmd`, the Git Bash launcher, or `claude-instances run <name>` |

A Claude Code process that belongs to no instance counts as `main`. An instance started some other way (for example plain `claude` after `claude-instances env`) shows as idle. On Windows the app keeps one PowerShell process open for this, and lists processes every 8 seconds while the window is visible.

**What the sessions are doing.** Claude Code tells it, so the status says more than running or idle:

| Status | Meaning |
|---|---|
| **Needs you** | A session asks for your permission or an answer. This includes background sessions (`claude --bg`) that stopped to ask |
| **Working** | A session is working on an answer |
| **Running** | Sessions are open, waiting for your next message |

The **Open sessions** of an instance are on its page, with their folder. The app asks Claude Code every 10 seconds for instances with open sessions, and every minute for the others. With the window hidden it asks every 20 seconds, only for the [notifications](#tray-and-notifications). An older Claude Code that can't tell shows as running or idle.

## Tray and notifications

**Settings** has a switch for each:

- **Keep running in the tray** (the menu bar on macOS), off by default. Closing the window then only hides it, so [automatic sessions](#starting-the-5-hour-session), [scheduled prompts](#scheduled-prompts) and notifications go on. The icon's menu shows the plan usage of each instance, opens one in a terminal, shows the window, and quits the app. On a Linux desktop without a tray, start the app again to get the window back.
- **Show notifications**, on by default: when a session needs you, when an instance has used 80% of a plan limit, when that limit resets, when a login that worked expires or is rejected, and when a scheduled prompt starts or could not. Each comes once. Click one to open the instance's page. A session that needs you is told about after it has waited for 10 to 40 seconds, so questions you answer at once don't notify.

While either is on, the app checks logins every 10 minutes and plan usage every 5, also with the window hidden. Usage alerts need **Check plan usage**, so they aren't available on macOS. There, notifications also stop when you close the window, unless the app keeps running in the menu bar.

## Privacy

- **No telemetry**, no analytics, no update checks.
- The plan usage check is the only network request the app makes on its own. It reads the OAuth token from the instance's `.credentials.json`, sends it **only** to `api.anthropic.com`, and never logs it.
- The [assistant](#assistant) has Claude Code send your questions to Anthropic, with the login of the instance you pick. Only when you ask something.
- **Start sessions automatically**, off by default, has Claude Code send your message to Anthropic with the instance's own login. It needs **Check plan usage**.
- **Settings → Privacy → Check plan usage** turns it off. The setting is enforced in the app's main process, so with it off no token is read and nothing is sent.
- App preferences, recent folders, projects and tasks are stored in Electron's user data folder.

## Language

The app is in English, Arabic, Chinese (Simplified), Danish, Dutch, Finnish, French, German, Icelandic, Italian, Japanese, Norwegian, Polish, Portuguese (Brazil and Portugal), Romanian, Spanish and Swedish. **Settings → Language** picks one. **System**, the default, follows your computer, or uses English when the app doesn't have its language. What `claude-instances` and Claude Code print stays in English.

## Platform notes

<details>
<summary><b>🐧 Linux</b></summary>

- **Open in terminal** uses the first of `x-terminal-emulator`, `gnome-terminal`, `konsole`, `xfce4-terminal`, `kitty`, `alacritty`, `wezterm` or `xterm` it finds.
- On Ubuntu 24.04 and later, AppArmor blocks Electron's sandbox for AppImages (a general Electron issue). Start the AppImage with `--no-sandbox`, or add an AppArmor profile for it.
- On a minimal system (e.g. WSL), Electron needs `libnss3` and `libasound2`.

</details>

<details>
<summary><b>🍎 macOS</b></summary>

- macOS keeps the login in the Keychain, so the app shows the login state but **not** the plan usage.
- macOS builds have not been tested yet. Reports are welcome.

</details>

<details>
<summary><b>🪟 Windows</b></summary>

- **Open in terminal** prefers Windows Terminal and falls back to a Command Prompt window. You can choose in Settings.

</details>

---

Developer docs (project layout, debugging, icons): [`desktop-client/README.md`](../desktop-client/README.md)
