<div align="center">

<img src="../desktop-client/build/icon.svg" width="72" alt="claude-instances logo">

# claude-instances documentation

Run several fully independent Claude Code instances side by side.

</div>

<br/>

| | Guide | Read it to… |
|---|---|---|
| 🚀 | **[Getting started](getting-started.md)** | Install, create your first instances, log in and switch between them |
| 📖 | **[CLI reference](cli-reference.md)** | Look up every command, flag, alias, JSON output and environment variable |
| 🖥️ | **[Desktop app](desktop-app.md)** | Use the GUI: status, accounts, plan usage, editors and Claude Code actions |
| 🧠 | **[How it works](how-it-works.md)** | Understand launchers, config folders, safety markers and the architecture |
| ❓ | **[FAQ & troubleshooting](faq.md)** | Fix a missing command, a wrong account, Keychain logins on macOS and more |
| 🧑‍💻 | **[Contributing](../CONTRIBUTING.md)** | Build, test, lint and release the CLI and the desktop app |
| 🔐 | **[Security](../SECURITY.md)** | See how logins and tokens are handled, and report a vulnerability |

## In one minute

```sh
claude-instances create work       # creates the command: claude-work
claude-instances create personal   # creates the command: claude-personal
claude-instances ls                # list them (and your main claude), with their accounts

claude-work                        # Claude Code, work login and settings
claude-personal                    # Claude Code, personal login and settings
claude                             # your original Claude Code, untouched
```

Each `claude-<name>` command is a tiny launcher. It sets `CLAUDE_CONFIG_DIR` to `~/.claude-instances/<name>` and runs the normal `claude`, so every instance has its own login, settings, MCP servers, plugins, memory and history, while all of them share one Claude Code install and its updates.

## Component docs

The two parts of the repository each have a README for developers:

- **[`core/`](../core/README.md)**: the Go CLI, its Clean Architecture layout, and the JSON contract the desktop app relies on.
- **[`desktop-client/`](../desktop-client/README.md)**: the Electron app, its project layout, packaging and Linux notes.
