# 🧑‍💻 Contributing

Thanks for helping improve claude-instances! This guide covers the repository layout, local setup, the checks every change must pass, and how releases work.

## Repository layout

```
claude-instances/
├── core/              The claude-instances CLI (Go 1.27)       → core/README.md
├── desktop-client/    The desktop app (Electron + React + MUI)  → desktop-client/README.md
├── install.sh         Installer for macOS / Linux
├── install.ps1        Installer for Windows
├── install.bat        Runs install.ps1 from cmd or a double-click
├── scripts/           audit.sh (security audit), lint-powershell.ps1
├── .githooks/         pre-commit hook
├── .github/workflows/ test-and-lint.yml, release-core.yml
└── docs/              User documentation and assets
```

## Setup

| You'll need | For |
|---|---|
| [Go 1.27](https://go.dev/dl/) | `core/`, and `npm run build:core` |
| [Node.js 22+](https://nodejs.org/) | `desktop-client/` |
| [golangci-lint v2](https://golangci-lint.run/) | Linting `core/` |
| [shellcheck](https://www.shellcheck.net/) | Linting `install.sh` and the hook |
| [PSScriptAnalyzer](https://github.com/PowerShell/PSScriptAnalyzer) | Linting `install.ps1` |

```sh
git clone https://github.com/ribeirohugo/claude-instances.git
cd claude-instances

# CLI
cd core
go test ./...
go run ./cmd/claude-instances ls

# Desktop app
cd ../desktop-client
npm install          # also turns on the pre-commit hook
npm run build:core   # builds ../core into core-bin/
npm run dev          # hot reload
```

> [!TIP]
> The core's end-to-end tests run the real program in a throwaway home folder with a fake `claude`, so they never touch your instances. Use them freely.

## Checks

Run these before opening a pull request. CI runs the same ones.

```sh
sh scripts/audit.sh                                  # security audit
cd core && go vet ./... && go test -race ./... && golangci-lint run ./...
pwsh -File scripts/lint-powershell.ps1               # install.ps1
cd desktop-client && npm run lint && npm run typecheck && npm test
```

### CI: [Test and Lint](.github/workflows/test-and-lint.yml)

Runs on every push to `main` and every pull request:

| Job | What it runs |
|---|---|
| **Lint and audit** | shellcheck, PSScriptAnalyzer, oxlint and `tsc` for the desktop app, then `scripts/audit.sh` |
| **Lint and audit core** | golangci-lint and govulncheck |
| **Test core** | `go vet`, `go test -race` and a cross-compile of every release target, on Ubuntu |
| **Test desktop app** | vitest, `npm run build` and `npm run build:core` |

### Pre-commit hook

`npm install` in `desktop-client` sets `core.hooksPath` to [`.githooks/`](.githooks/pre-commit). You can also run `git config core.hooksPath .githooks` yourself. On every commit, the hook runs the security audit, then the lint and tests for the parts you changed:

| Staged files | Checks |
|---|---|
| `*.sh` | shellcheck |
| `*.ps1`, `*.psd1` | PSScriptAnalyzer |
| `desktop-client/` | lint, typecheck, tests |
| `core/` | `go vet`, `go test`, golangci-lint (the version CI uses) and govulncheck |

A tool that isn't installed is skipped with a warning. golangci-lint and govulncheck run through `go run`, so they only need Go (and a network connection the first time).

### Security audit

[`scripts/audit.sh`](scripts/audit.sh) fails when:

1. git tracks a Claude Code login, state or config file (`.credentials.json`, `.claude.json`, `.claude-instance`, `.claude/`, `.claude-*/`), an `.env` file or a key file;
2. a tracked file contains an Anthropic API key, an OAuth token or a private key (it prints only `file:line`, never the secret);
3. a locked npm package of the desktop app has a high or critical advisory.

> [!CAUTION]
> This project handles Claude Code logins. Never commit real config folders, credentials or screenshots that show real accounts. Use demo data like `me@example.com`.

## Guidelines

- **Keep the safety rules.** Only touch files with the `claude-instance-managed` marker or the `.claude-instance` tag, never modify `main`, and never copy logins. Add an end-to-end test when you change any of this.
- **Keep the CLI the source of truth.** The desktop app runs `claude-instances` for every change. Don't reimplement CLI logic in the app.
- **Keep the JSON stable.** The app reads `ls --json`, `inspect --json` and `self status --json`. Add keys rather than renaming them.
- **Respect the layers.** In `core/`, dependencies point inwards: `domain` ← `usecase` ← `adapter` / `delivery`.
- **Update the docs** in `docs/` and the READMEs when behavior changes.

## Releases

Push a version tag to publish the CLI and the desktop app:

```sh
git tag v0.2.0
git push origin v0.2.0
```

The [Release](.github/workflows/release-core.yml) workflow runs the tests, then GoReleaser builds every platform and publishes the binaries and `checksums.txt` that the install scripts download. Then it builds the desktop app for Windows (installer and portable) and Linux (AppImage), stamped with the tag's version, and adds them to the same release. Every file gets a signed build provenance attestation (see [SECURITY.md](SECURITY.md#verifying-a-download)). To try a release build locally: `cd core && goreleaser release --snapshot --clean`.

The desktop app is packaged locally per platform with `npm run dist:win`, `dist:mac` or `dist:linux`. macOS builds aren't in the release yet: they need signing and notarizing to open without a warning. See [`desktop-client/README.md`](desktop-client/README.md#packaging).

## License

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
