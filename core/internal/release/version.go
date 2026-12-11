// Package release holds the version of this build, set at release time with
// -ldflags "-X github.com/ribeirohugo/claude-instances/core/internal/release.Version=0.1.0".
package release

// Version of claude-instances. Core stays below 1.0 while it is being tested.
// Its version is not compared with the shell/PowerShell scripts' (1.x):
// 'self install' always counts a script install as older.
var Version = "0.1.0-dev"
