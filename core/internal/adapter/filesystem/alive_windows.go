//go:build windows

package filesystem

import (
	"strconv"
	"syscall"
)

// stillActive is the exit code Windows reports for a process that is running.
const stillActive = 259

// processAlive reports whether the process with this id is running. start is
// the process's creation time as Claude Code recorded it (a FILETIME, in
// decimal); when given, a different process that got the same id later does
// not count.
func processAlive(pid int, start string) bool {
	const queryLimitedInformation = 0x1000
	h, err := syscall.OpenProcess(queryLimitedInformation, false, uint32(pid)) //nolint:gosec // a process id from Claude Code.
	if err != nil {
		return false
	}
	defer func() { _ = syscall.CloseHandle(h) }()
	var code uint32
	if syscall.GetExitCodeProcess(h, &code) != nil || code != stillActive {
		return false
	}
	want, err := strconv.ParseUint(start, 10, 64)
	if err != nil {
		return true
	}
	var created, exited, kernel, user syscall.Filetime
	if syscall.GetProcessTimes(h, &created, &exited, &kernel, &user) != nil {
		return true
	}
	return uint64(created.HighDateTime)<<32|uint64(created.LowDateTime) == want
}
