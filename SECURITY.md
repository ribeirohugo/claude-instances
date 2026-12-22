# 🔐 Security

claude-instances manages folders that hold Claude Code logins, so security matters here. This page explains how credentials are handled and how to report a problem.

## Reporting a vulnerability

**Please don't open a public issue for security problems.** Report them privately through GitHub's [private vulnerability reporting](https://github.com/ribeirohugo/claude-instances/security/advisories/new) (**Security** tab → **Report a vulnerability**).

Please include:

- what you found and its impact,
- steps to reproduce,
- the output of `claude-instances version`, and your OS.

You'll get an acknowledgement as soon as possible, and a fix or mitigation will be coordinated with you before anything is disclosed publicly.

## How credentials are handled

| | |
|---|---|
| **Storage** | Logins stay where Claude Code puts them: `.credentials.json` in each instance's config folder, or the macOS Keychain. claude-instances never stores, moves or reads them, except in the desktop app's usage check below |
| **Copying** | `--copy-config`, `--from`, `clone` and `sync` copy an allowlist of setup files. Logins, `.claude.json`, history and sessions are never copied |
| **Deleting** | Only `rm --purge` deletes a config folder, and only after you type the name, and only if the folder has the `.claude-instance` tag |
| **Network (CLI)** | None of its own: the CLI works offline. `hi` runs `claude`, which checks the plan's usage and sends a short message with the instance's own login. It reads no token itself. The install scripts download a release from GitHub and verify its SHA-256 checksum before running it |
| **Network (desktop app)** | The plan usage check reads the instance's OAuth access token and sends it **only** to `api.anthropic.com`. It is never logged, and never renewed by the app. Turn it off in **Settings → Privacy** and the app reads no token and makes no request on its own. Starting Claude's 5-hour session runs `claude` with a short message, passed through stdin, which Claude Code sends with the instance's own login: only when you click it, or if you turn on doing it automatically (off by default, and it needs the usage check). The assistant runs `claude` the same way, only when you ask it something: it sends your messages, the app's settings, and the names and state of your instances, without emails, organizations, logins or config files. There is no telemetry |
| **Assistant (desktop app)** | It runs Claude Code without tools, MCP servers, or the instance's instructions, hooks and plugins, and the app stops it if any tool or MCP server is on. What it suggests is treated as untrusted: the app rebuilds it from a fixed list of changes (`desktop-client/src/main/assistantProposals.ts`), shows it in its own words, and does it only when you click. It can't suggest the path of the `claude-instances` program |
| **Command execution** | The desktop app's Claude Code actions come from a fixed allowlist (`desktop-client/src/shared/actions.ts`). The UI can't make it run arbitrary `claude` commands |

## Verifying a download

The install scripts check each archive against the release's `checksums.txt`. That catches a broken download, but both files come from the same place. To check where a file came from, use its **build provenance attestation**: the release workflow signs one for every file it publishes (CLI archives, `checksums.txt` and the desktop app), through GitHub's [artifact attestations](https://docs.github.com/en/actions/security-for-github-actions/using-artifact-attestations).

```sh
gh attestation verify claude-instances_linux_amd64.tar.gz --repo ribeirohugo/claude-instances
```

It succeeds only if the file was built by this repository's `.github/workflows/release-core.yml` from a tagged commit, and wasn't changed since.

## Guarding the repository

[`scripts/audit.sh`](scripts/audit.sh) runs in CI and in the pre-commit hook. It fails when a Claude Code login, state or config file is tracked, when a tracked file contains an Anthropic API key, an OAuth token or a private key, or when a locked npm dependency has a high or critical advisory. govulncheck checks the Go code on every push.

## Supported versions

Security fixes go into the latest release. Update by running the installer again:

```sh
curl -fsSL https://raw.githubusercontent.com/ribeirohugo/claude-instances/main/install.sh | sh
```

```powershell
irm https://raw.githubusercontent.com/ribeirohugo/claude-instances/main/install.ps1 | iex
```
