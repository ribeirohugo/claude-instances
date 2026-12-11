// Builds the claude-instances Go program (../core) into core-bin/, which
// electron-builder ships with the app (see electron-builder.yml).
//
// Usage: node scripts/build-core.mjs [--platform win32|darwin|linux] [--arch x64|arm64]
// Defaults to this machine. CLAUDE_INSTANCES_VERSION sets the version
// (default: the development version in core/internal/release).

import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const core = join(root, '..', 'core')
const outDir = join(root, 'core-bin')

function option(name, fallback) {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback
}

const platform = option('platform', process.platform)
const arch = option('arch', process.arch)
const goos = { win32: 'windows', darwin: 'darwin', linux: 'linux' }[platform]
const goarch = { x64: 'amd64', arm64: 'arm64' }[arch]
if (!goos || !goarch) {
  console.error(`build-core: unsupported platform ${platform}/${arch}`)
  process.exit(1)
}

const binary = goos === 'windows' ? 'claude-instances.exe' : 'claude-instances'
const ldflags = ['-s', '-w']
if (process.env.CLAUDE_INSTANCES_VERSION) {
  ldflags.push(`-X github.com/ribeirohugo/claude-instances/core/internal/release.Version=${process.env.CLAUDE_INSTANCES_VERSION.replace(/^v/, '')}`)
}

rmSync(outDir, { recursive: true, force: true })
mkdirSync(outDir, { recursive: true })
try {
  execFileSync('go', ['build', '-trimpath', `-ldflags=${ldflags.join(' ')}`, '-o', join(outDir, binary), './cmd/claude-instances'], {
    cwd: core,
    stdio: 'inherit',
    env: { ...process.env, GOOS: goos, GOARCH: goarch, CGO_ENABLED: '0' }
  })
} catch (err) {
  console.error(`build-core: go build failed (is Go 1.27+ installed?): ${err.message}`)
  process.exit(1)
}
console.log(`build-core: built ${join('core-bin', binary)} for ${goos}/${goarch}`)
